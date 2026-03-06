import { generateObject, streamText } from "ai";
import type {
  AIApprovalDecision,
  AIChatEvent,
  AIChatMessage,
  AIChatRespondToApprovalParams,
  AIChatSendMessageParams,
  AIChatSendMessageResult,
  AIConversation,
  AIConversationWithMessages,
} from "../shared/types";
import {
  createAIConversation,
  createAIMessage,
  deleteAIConversation,
  getAIConversation,
  getAIConversationBundle,
  getAIConversationMessages,
  getRecentAIConversationMessages,
  listAIConversations,
  renameAIConversation,
  updateAIMessage,
} from "./db";
import { buildConversationTitle, buildDecisionPrompt, buildResponsePrompt, buildToolCatalogPrompt } from "./ai-context";
import { getAIAuthInfo, resolveAIModel } from "./ai-auth";
import {
  aiToolIntentSchema,
  executeAITool,
  getAIToolCatalogDescriptions,
  getAIToolDefinition,
  summarizeAIToolArgs,
  type AIToolExecutionContext,
  type AIToolIntent,
  type AIToolName,
} from "./ai-tools";

type AIEventEmitter = (event: AIChatEvent) => void;

type ActiveTurn = {
  turnId: string;
  conversationId: string;
  assistantMessageId: string;
  userText: string;
  profileName: string | null;
  accountId: string | null;
  abortController: AbortController;
  pendingApprovalIds: Set<string>;
};

type PendingApproval = {
  approvalId: string;
  conversationId: string;
  turnId: string;
  messageId: string;
  toolName: AIToolName;
  args: unknown;
  resolve: (decision: AIApprovalDecision) => void;
  reject: (error: Error) => void;
};

const activeTurns = new Map<string, ActiveTurn>();
const pendingApprovals = new Map<string, PendingApproval>();
const TOOL_CATALOG = buildToolCatalogPrompt(getAIToolCatalogDescriptions());

const DECISION_SYSTEM_PROMPT = [
  "You choose the next action for Marketing Monitor's AI assistant.",
  "Use at most one tool.",
  "Choose a read tool when a single grounded fetch can answer the question.",
  "Choose a mutation tool only when the user explicitly wants a change and all required identifiers are available.",
  "If the request is ambiguous, under-specified, or would require multiple tools, choose respond and ask a concise follow-up question.",
  "Never invent ids, budgets, campaign state, or results.",
].join(" ");

const RESPONSE_SYSTEM_PROMPT = [
  "You are the built-in AI assistant for Marketing Monitor.",
  "Be concise, grounded, and explicit about uncertainty.",
  "If tool data is present, rely on it instead of guessing.",
  "If a tool failed, explain the failure plainly and suggest the smallest sensible next step.",
  "Do not claim a mutation succeeded unless the tool result confirms it.",
].join(" ");

let emitEvent: AIEventEmitter = () => {};

export function setAIChatEventEmitter(nextEmitter: AIEventEmitter): void {
  emitEvent = nextEmitter;
}

export function getAIChatConversations(): AIConversation[] {
  return listAIConversations();
}

export function getAIChatConversation(conversationId: string): AIConversationWithMessages | null {
  return getAIConversationBundle(conversationId);
}

export function createEmptyAIConversation(params: {
  title?: string;
  profileName?: string | null;
  accountId?: string | null;
}): AIConversation {
  const authInfo = getAIAuthInfo();
  return createAIConversation({
    title: params.title?.trim() || "New conversation",
    providerBaseUrl: authInfo.baseUrl,
    model: authInfo.model,
    profileName: params.profileName ?? null,
    accountId: params.accountId ?? null,
  });
}

export function renameAIChatConversation(conversationId: string, title: string): AIConversation | null {
  return renameAIConversation(conversationId, title);
}

export function deleteAIChatConversation(conversationId: string): boolean {
  const activeTurn = Array.from(activeTurns.values()).find((turn) => turn.conversationId === conversationId);
  if (activeTurn) {
    cancelAIChatTurn(activeTurn.turnId);
  }

  return deleteAIConversation(conversationId);
}

export function sendAIChatMessage(params: AIChatSendMessageParams): AIChatSendMessageResult {
  const authInfo = getAIAuthInfo();
  if (!authInfo.hasApiKey) {
    throw new Error("Save an API key in the AI drawer before sending messages.");
  }

  const existingConversation = params.conversationId ? getAIConversation(params.conversationId) : null;
  if (params.conversationId && !existingConversation) {
    throw new Error("Conversation not found.");
  }

  const conversation = existingConversation ?? createAIConversation({
    title: buildConversationTitle(params.text),
    providerBaseUrl: authInfo.baseUrl,
    model: authInfo.model,
    profileName: params.profileName ?? null,
    accountId: params.accountId ?? null,
  });

  const existingTurn = Array.from(activeTurns.values()).find((turn) => turn.conversationId === conversation.id);
  if (existingTurn) {
    throw new Error("Wait for the current AI turn to finish before sending another message in this conversation.");
  }

  const turnId = crypto.randomUUID();
  const userMessage = createAIMessage({
    conversationId: conversation.id,
    turnId,
    role: "user",
    kind: "text",
    text: params.text,
    status: "completed",
  });

  const assistantMessage = createAIMessage({
    conversationId: conversation.id,
    turnId,
    role: "assistant",
    kind: "text",
    status: "pending",
    touchConversation: false,
  });

  const turn: ActiveTurn = {
    turnId,
    conversationId: conversation.id,
    assistantMessageId: assistantMessage.id,
    userText: params.text,
    profileName: conversation.profileName ?? params.profileName ?? null,
    accountId: conversation.accountId ?? params.accountId ?? null,
    abortController: new AbortController(),
    pendingApprovalIds: new Set(),
  };

  activeTurns.set(turnId, turn);

  queueMicrotask(() => {
    void runTurn(turn).finally(() => {
      activeTurns.delete(turn.turnId);
    });
  });

  return {
    conversation,
    userMessage,
    turnId,
  };
}

export function cancelAIChatTurn(turnId: string): { success: boolean } {
  const turn = activeTurns.get(turnId);
  if (!turn) {
    return { success: false };
  }

  turn.abortController.abort();

  for (const approvalId of turn.pendingApprovalIds) {
    const pending = pendingApprovals.get(approvalId);
    if (!pending) continue;

    pendingApprovals.delete(approvalId);
    updateAIMessage({
      id: pending.messageId,
      status: "expired",
      jsonPayload: {
        approvalId: pending.approvalId,
        toolName: pending.toolName,
        args: pending.args,
        decision: "expired",
      },
    });
    pending.reject(new Error("Turn was cancelled."));
  }

  return { success: true };
}

export function respondToAIApproval(params: AIChatRespondToApprovalParams): { success: boolean } {
  const pending = pendingApprovals.get(params.approvalId);
  if (!pending || pending.conversationId !== params.conversationId) {
    return { success: false };
  }

  pendingApprovals.delete(params.approvalId);
  pending.resolve(params.decision);
  return { success: true };
}

async function runTurn(turn: ActiveTurn): Promise<void> {
  emitEvent({
    type: "turnStarted",
    conversationId: turn.conversationId,
    turnId: turn.turnId,
  });

  try {
    const conversation = requireConversation(turn.conversationId);
    const recentMessages = getRecentAIConversationMessages(turn.conversationId, 12).filter(
      (message) => message.id !== turn.assistantMessageId
    );
    const intent = await decideIntent(conversation, recentMessages, turn);

    if (intent.toolName === "respond") {
      await streamAssistantResponse({
        conversation,
        recentMessages,
        turn,
      });
      return;
    }

    const toolDefinition = getAIToolDefinition(intent.toolName);
    if (toolDefinition.classification === "mutation") {
      await handleMutationIntent(conversation, recentMessages, turn, intent);
      return;
    }

    await handleReadIntent(conversation, recentMessages, turn, intent);
  } catch (error) {
    if (isAbortError(error)) {
      await finalizeTurnCancelled(turn);
      return;
    }

    await finalizeTurnFailed(turn, getErrorMessage(error));
  }
}

async function decideIntent(
  conversation: AIConversation,
  recentMessages: AIChatMessage[],
  turn: ActiveTurn
): Promise<AIToolIntent> {
  const { model } = resolveAIModel(conversation);
  const result = await generateObject({
    model,
    schema: aiToolIntentSchema,
    system: DECISION_SYSTEM_PROMPT,
    prompt: buildDecisionPrompt({
      conversation,
      recentMessages,
      userText: turn.userText,
      profileName: turn.profileName,
      accountId: turn.accountId,
      toolCatalog: TOOL_CATALOG,
    }),
    abortSignal: turn.abortController.signal,
    temperature: 0,
  });

  return result.object;
}

async function handleReadIntent(
  conversation: AIConversation,
  recentMessages: AIChatMessage[],
  turn: ActiveTurn,
  intent: Extract<AIToolIntent, { toolName: AIToolName }>
): Promise<void> {
  const toolCallId = crypto.randomUUID();
  const toolContext = buildToolContext(turn);
  const toolSummary = summarizeAIToolArgs(intent.toolName, intent.args, toolContext);

  createAIMessage({
    conversationId: turn.conversationId,
    turnId: turn.turnId,
    role: "tool",
    kind: "tool_call",
    text: toolSummary,
    jsonPayload: {
      toolCallId,
      toolName: intent.toolName,
      args: intent.args,
    },
    status: "completed",
  });

  emitEvent({
    type: "toolCallStarted",
    conversationId: turn.conversationId,
    turnId: turn.turnId,
    toolCallId,
    toolName: intent.toolName,
    args: intent.args,
  });

  const result = await executeAITool(intent.toolName, intent.args, toolContext);

  createAIMessage({
    conversationId: turn.conversationId,
    turnId: turn.turnId,
    role: "tool",
    kind: "tool_result",
    text: result.summary,
    jsonPayload: {
      toolCallId,
      toolName: intent.toolName,
      payload: result.payload,
      errorMessage: result.errorMessage,
    },
    status: result.errorMessage ? "failed" : "completed",
  });

  emitEvent({
    type: "toolCallCompleted",
    conversationId: turn.conversationId,
    turnId: turn.turnId,
    toolCallId,
    resultSummary: result.summary,
    resultPayload: result.payload,
  });

  await streamAssistantResponse({
    conversation,
    recentMessages: getRecentAIConversationMessages(turn.conversationId, 12).filter(
      (message) => message.id !== turn.assistantMessageId
    ),
    turn,
    toolName: intent.toolName,
    toolSummary: result.summary,
    toolPayload: result.payload,
    toolError: result.errorMessage,
  });
}

async function handleMutationIntent(
  conversation: AIConversation,
  recentMessages: AIChatMessage[],
  turn: ActiveTurn,
  intent: Extract<AIToolIntent, { toolName: AIToolName }>
): Promise<void> {
  const toolContext = buildToolContext(turn);
  const approvalId = crypto.randomUUID();
  const toolCallId = crypto.randomUUID();
  const toolSummary = summarizeAIToolArgs(intent.toolName, intent.args, toolContext);

  const approvalMessage = createAIMessage({
    conversationId: turn.conversationId,
    turnId: turn.turnId,
    role: "tool",
    kind: "approval",
    text: toolSummary,
    jsonPayload: {
      approvalId,
      toolName: intent.toolName,
      args: intent.args,
      decision: null,
    },
    status: "pending",
  });

  emitEvent({
    type: "approvalRequested",
    conversationId: turn.conversationId,
    turnId: turn.turnId,
    approvalId,
    toolName: intent.toolName,
    summary: toolSummary,
    args: intent.args,
  });

  const decision = await waitForApproval({
    approvalId,
    conversationId: turn.conversationId,
    turnId: turn.turnId,
    messageId: approvalMessage.id,
    toolName: intent.toolName,
    args: intent.args,
    abortSignal: turn.abortController.signal,
    turn,
  });

  if (decision === "deny") {
    updateAIMessage({
      id: approvalMessage.id,
      status: "denied",
      jsonPayload: {
        approvalId,
        toolName: intent.toolName,
        args: intent.args,
        decision: "deny",
      },
    });

    await writeStaticAssistantText(
      turn,
      `I did not run ${intent.toolName.replaceAll("_", " ")}.`
    );
    return;
  }

  updateAIMessage({
    id: approvalMessage.id,
    status: "approved",
    jsonPayload: {
      approvalId,
      toolName: intent.toolName,
      args: intent.args,
      decision: "approve",
    },
  });

  createAIMessage({
    conversationId: turn.conversationId,
    turnId: turn.turnId,
    role: "tool",
    kind: "tool_call",
    text: toolSummary,
    jsonPayload: {
      toolCallId,
      toolName: intent.toolName,
      args: intent.args,
    },
    status: "completed",
  });

  emitEvent({
    type: "toolCallStarted",
    conversationId: turn.conversationId,
    turnId: turn.turnId,
    toolCallId,
    toolName: intent.toolName,
    args: intent.args,
  });

  const result = await executeAITool(intent.toolName, intent.args, toolContext);

  createAIMessage({
    conversationId: turn.conversationId,
    turnId: turn.turnId,
    role: "tool",
    kind: "tool_result",
    text: result.summary,
    jsonPayload: {
      toolCallId,
      toolName: intent.toolName,
      payload: result.payload,
      errorMessage: result.errorMessage,
    },
    status: result.errorMessage ? "failed" : "completed",
  });

  emitEvent({
    type: "toolCallCompleted",
    conversationId: turn.conversationId,
    turnId: turn.turnId,
    toolCallId,
    resultSummary: result.summary,
    resultPayload: result.payload,
  });

  await streamAssistantResponse({
    conversation,
    recentMessages: getRecentAIConversationMessages(turn.conversationId, 12).filter(
      (message) => message.id !== turn.assistantMessageId
    ),
    turn,
    toolName: intent.toolName,
    toolSummary: result.summary,
    toolPayload: result.payload,
    toolError: result.errorMessage,
  });
}

async function waitForApproval(params: {
  approvalId: string;
  conversationId: string;
  turnId: string;
  messageId: string;
  toolName: AIToolName;
  args: unknown;
  abortSignal: AbortSignal;
  turn: ActiveTurn;
}): Promise<AIApprovalDecision> {
  return new Promise<AIApprovalDecision>((resolve, reject) => {
    const abortListener = () => {
      cleanup();
      reject(new Error("Turn was cancelled."));
    };

    const cleanup = () => {
      params.turn.pendingApprovalIds.delete(params.approvalId);
      params.abortSignal.removeEventListener("abort", abortListener);
    };

    pendingApprovals.set(params.approvalId, {
      approvalId: params.approvalId,
      conversationId: params.conversationId,
      turnId: params.turnId,
      messageId: params.messageId,
      toolName: params.toolName,
      args: params.args,
      resolve: (decision) => {
        cleanup();
        resolve(decision);
      },
      reject: (error) => {
        cleanup();
        reject(error);
      },
    });

    params.turn.pendingApprovalIds.add(params.approvalId);
    params.abortSignal.addEventListener("abort", abortListener, { once: true });
  });
}

async function streamAssistantResponse(params: {
  conversation: AIConversation;
  recentMessages: AIChatMessage[];
  turn: ActiveTurn;
  toolName?: string;
  toolSummary?: string;
  toolPayload?: unknown;
  toolError?: string | null;
}): Promise<void> {
  const { model } = resolveAIModel(params.conversation);
  const stream = streamText({
    model,
    system: RESPONSE_SYSTEM_PROMPT,
    prompt: buildResponsePrompt({
      conversation: params.conversation,
      recentMessages: params.recentMessages,
      userText: params.turn.userText,
      profileName: params.turn.profileName,
      accountId: params.turn.accountId,
      toolName: params.toolName,
      toolSummary: params.toolSummary,
      toolPayload: params.toolPayload,
      toolError: params.toolError,
    }),
    abortSignal: params.turn.abortController.signal,
    temperature: 0.2,
  });

  let finalText = "";

  for await (const delta of stream.textStream) {
    finalText += delta;
    emitEvent({
      type: "messageDelta",
      conversationId: params.turn.conversationId,
      turnId: params.turn.turnId,
      messageId: params.turn.assistantMessageId,
      delta,
    });
  }

  const nextText = finalText.trim() || fallbackAssistantText(params.toolError);
  await finalizeTurnCompleted(params.turn, nextText);
}

async function writeStaticAssistantText(turn: ActiveTurn, text: string): Promise<void> {
  emitEvent({
    type: "messageDelta",
    conversationId: turn.conversationId,
    turnId: turn.turnId,
    messageId: turn.assistantMessageId,
    delta: text,
  });

  await finalizeTurnCompleted(turn, text);
}

async function finalizeTurnCompleted(turn: ActiveTurn, text: string): Promise<void> {
  updateAIMessage({
    id: turn.assistantMessageId,
    text,
    status: "completed",
  });

  emitEvent({
    type: "turnCompleted",
    conversationId: turn.conversationId,
    turnId: turn.turnId,
    messageId: turn.assistantMessageId,
  });
}

async function finalizeTurnFailed(turn: ActiveTurn, message: string): Promise<void> {
  updateAIMessage({
    id: turn.assistantMessageId,
    text: message,
    status: "failed",
  });

  emitEvent({
    type: "turnFailed",
    conversationId: turn.conversationId,
    turnId: turn.turnId,
    message,
    retryable: false,
  });
}

async function finalizeTurnCancelled(turn: ActiveTurn): Promise<void> {
  updateAIMessage({
    id: turn.assistantMessageId,
    status: "cancelled",
    touchConversation: false,
  });

  emitEvent({
    type: "turnCancelled",
    conversationId: turn.conversationId,
    turnId: turn.turnId,
  });
}

function buildToolContext(turn: ActiveTurn): AIToolExecutionContext {
  return {
    profileName: turn.profileName,
    accountId: turn.accountId,
  };
}

function requireConversation(conversationId: string): AIConversation {
  const conversation = getAIConversation(conversationId);
  if (!conversation) {
    throw new Error("Conversation not found.");
  }

  return conversation;
}

function isAbortError(error: unknown): boolean {
  if (error instanceof Error) {
    return error.name === "AbortError" || error.message.toLowerCase().includes("cancel");
  }

  return false;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return "The assistant run failed.";
}

function fallbackAssistantText(toolError?: string | null): string {
  if (toolError) {
    return `I couldn't complete that because the tool failed: ${toolError}`;
  }

  return "I couldn't generate a response for that request.";
}
