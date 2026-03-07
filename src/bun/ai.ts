import { streamText, stepCountIs, type ToolSet } from "ai";
import type {
  AIApprovalDecision,
  AIChatEvent,
  AIChatMessage,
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
  getRecentAIConversationMessages,
  listAIConversations,
  renameAIConversation,
  updateAIMessage,
  getConversationSnapshot,
  setConversationSnapshot,
} from "./db";
import { buildConversationTitle, buildSystemPrompt, buildAccountSnapshot, isSnapshotStale, type AccountSnapshot } from "./ai-context";
import { getAIAuthInfo, resolveAIModel } from "./ai-auth";
import {
  buildAITools,
  isMutationTool,
  summarizeAIToolArgs,
  type AIToolExecutionContext,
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
  toolName: string;
  args: unknown;
  resolve: (decision: AIApprovalDecision) => void;
  reject: (error: Error) => void;
};

const activeTurns = new Map<string, ActiveTurn>();
const pendingApprovals = new Map<string, PendingApproval>();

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
  if (!authInfo.hasApiKey && authInfo.authType !== "oauth") {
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

export function respondToAIApproval(params: {
  conversationId: string;
  approvalId: string;
  decision: AIApprovalDecision;
}): { success: boolean } {
  const pending = pendingApprovals.get(params.approvalId);
  if (!pending || pending.conversationId !== params.conversationId) {
    return { success: false };
  }

  pendingApprovals.delete(params.approvalId);
  pending.resolve(params.decision);
  return { success: true };
}

// ── Core turn orchestrator ───────────────────────────────

async function runTurn(turn: ActiveTurn): Promise<void> {
  emitEvent({
    type: "turnStarted",
    conversationId: turn.conversationId,
    turnId: turn.turnId,
  });

  try {
    const conversation = requireConversation(turn.conversationId);
    const { model, isCodex } = resolveAIModel(conversation);

    const toolContext: AIToolExecutionContext = {
      profileName: turn.profileName,
      accountId: turn.accountId,
    };

    // Build account snapshot if needed
    const snapshotText = await resolveAccountSnapshot(turn.conversationId, toolContext);

    // Build tools with mutation approval wrappers
    const rawTools = buildAITools(toolContext);
    const tools = wrapToolsWithApproval(rawTools, turn);

    // Build conversation history for the model
    const recentMessages = getRecentAIConversationMessages(turn.conversationId, 20).filter(
      (message) => message.id !== turn.assistantMessageId
    );

    const systemPrompt = buildSystemPrompt({
      conversation,
      profileName: turn.profileName,
      accountId: turn.accountId,
      accountSnapshot: snapshotText,
    });

    // Convert recent messages to AI SDK message format
    const messages = buildModelMessages(recentMessages, turn.userText);

    let stepIndex = 0;
    let finalText = "";

    const stream = streamText({
      model,
      system: systemPrompt,
      messages,
      tools,
      stopWhen: stepCountIs(8),
      abortSignal: turn.abortController.signal,
      // Codex models (reasoning) don't support temperature
      ...(isCodex ? {} : { temperature: 0.2 }),
      // Codex Responses API requires instructions via providerOptions
      ...(isCodex && {
        providerOptions: {
          openai: {
            instructions: systemPrompt,
            store: false,
          },
        },
      }),
      experimental_onStepStart: () => {
        emitEvent({
          type: "stepStarted",
          conversationId: turn.conversationId,
          turnId: turn.turnId,
          stepIndex,
        });
      },
      onStepFinish: (event) => {
        // Persist tool call/result messages for each step
        if (event.staticToolCalls && event.staticToolCalls.length > 0) {
          for (const toolCall of event.staticToolCalls) {
            const toolSummary = summarizeAIToolArgs(toolCall.toolName, toolCall.input, toolContext);

            createAIMessage({
              conversationId: turn.conversationId,
              turnId: turn.turnId,
              role: "tool",
              kind: "tool_call",
              text: toolSummary,
              jsonPayload: {
                toolCallId: toolCall.toolCallId,
                toolName: toolCall.toolName,
                args: toolCall.input,
              },
              status: "completed",
            });
          }
        }

        if (event.staticToolResults && event.staticToolResults.length > 0) {
          for (const toolResult of event.staticToolResults) {
            const output = toolResult.output as { summary?: string; payload?: unknown; errorMessage?: string | null; denied?: boolean } | undefined;
            const summary = output?.denied ? "Action was denied by user." : (output?.summary ?? "Tool completed.");

            createAIMessage({
              conversationId: turn.conversationId,
              turnId: turn.turnId,
              role: "tool",
              kind: "tool_result",
              text: summary,
              jsonPayload: {
                toolCallId: toolResult.toolCallId,
                toolName: toolResult.toolName,
                payload: output?.payload,
                errorMessage: output?.errorMessage,
              },
              status: output?.errorMessage ? "failed" : "completed",
            });
          }
        }

        emitEvent({
          type: "stepCompleted",
          conversationId: turn.conversationId,
          turnId: turn.turnId,
          stepIndex,
        });

        stepIndex++;
      },
    });

    // Stream text deltas to the frontend
    for await (const delta of stream.textStream) {
      finalText += delta;
      emitEvent({
        type: "messageDelta",
        conversationId: turn.conversationId,
        turnId: turn.turnId,
        messageId: turn.assistantMessageId,
        delta,
      });
    }

    const text = finalText.trim() || "I completed the requested actions.";
    await finalizeTurnCompleted(turn, text);
  } catch (error) {
    if (isAbortError(error)) {
      await finalizeTurnCancelled(turn);
      return;
    }

    await finalizeTurnFailed(turn, getErrorMessage(error));
  }
}

// ── Tool approval wrapping ───────────────────────────────

function wrapToolsWithApproval(
  rawTools: Record<string, any>,
  turn: ActiveTurn
): ToolSet {
  const wrapped: Record<string, any> = {};

  for (const [name, toolDef] of Object.entries(rawTools)) {
    if (!isMutationTool(name)) {
      // Read tools: emit events but execute directly
      wrapped[name] = {
        ...toolDef,
        execute: async (args: unknown, options: unknown) => {
          const toolCallId = crypto.randomUUID();
          const toolContext: AIToolExecutionContext = {
            profileName: turn.profileName,
            accountId: turn.accountId,
          };

          emitEvent({
            type: "toolCallStarted",
            conversationId: turn.conversationId,
            turnId: turn.turnId,
            toolCallId,
            toolName: name,
            args,
          });

          const result = await toolDef.execute(args, options);

          emitEvent({
            type: "toolCallCompleted",
            conversationId: turn.conversationId,
            turnId: turn.turnId,
            toolCallId,
            resultSummary: result.summary ?? "Done",
            resultPayload: result.payload,
          });

          return result;
        },
      };
    } else {
      // Mutation tools: require approval before executing
      wrapped[name] = {
        ...toolDef,
        execute: async (args: unknown, options: unknown) => {
          const toolContext: AIToolExecutionContext = {
            profileName: turn.profileName,
            accountId: turn.accountId,
          };
          const approvalId = crypto.randomUUID();
          const toolCallId = crypto.randomUUID();
          const toolSummary = summarizeAIToolArgs(name, args, toolContext);

          // Create approval message
          const approvalMessage = createAIMessage({
            conversationId: turn.conversationId,
            turnId: turn.turnId,
            role: "tool",
            kind: "approval",
            text: toolSummary,
            jsonPayload: {
              approvalId,
              toolName: name,
              args,
              decision: null,
            },
            status: "pending",
          });

          emitEvent({
            type: "approvalRequested",
            conversationId: turn.conversationId,
            turnId: turn.turnId,
            approvalId,
            toolName: name,
            summary: toolSummary,
            args,
          });

          // Wait for user approval
          const decision = await waitForApproval({
            approvalId,
            conversationId: turn.conversationId,
            turnId: turn.turnId,
            messageId: approvalMessage.id,
            toolName: name,
            args,
            abortSignal: turn.abortController.signal,
            turn,
          });

          if (decision === "deny") {
            updateAIMessage({
              id: approvalMessage.id,
              status: "denied",
              jsonPayload: {
                approvalId,
                toolName: name,
                args,
                decision: "deny",
              },
            });

            return { denied: true, summary: `User denied ${name.replaceAll("_", " ")}.` };
          }

          // Approved: update message and execute
          updateAIMessage({
            id: approvalMessage.id,
            status: "approved",
            jsonPayload: {
              approvalId,
              toolName: name,
              args,
              decision: "approve",
            },
          });

          emitEvent({
            type: "toolCallStarted",
            conversationId: turn.conversationId,
            turnId: turn.turnId,
            toolCallId,
            toolName: name,
            args,
          });

          const result = await toolDef.execute(args, options);

          emitEvent({
            type: "toolCallCompleted",
            conversationId: turn.conversationId,
            turnId: turn.turnId,
            toolCallId,
            resultSummary: result.summary ?? "Done",
            resultPayload: result.payload,
          });

          return result;
        },
      };
    }
  }

  return wrapped as ToolSet;
}

// ── Approval waiting ─────────────────────────────────────

async function waitForApproval(params: {
  approvalId: string;
  conversationId: string;
  turnId: string;
  messageId: string;
  toolName: string;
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

// ── Account snapshot resolution ──────────────────────────

async function resolveAccountSnapshot(
  conversationId: string,
  context: AIToolExecutionContext
): Promise<string | null> {
  if (!context.accountId) return null;

  // Check cached snapshot
  const cached = getConversationSnapshot(conversationId);
  if (cached) {
    try {
      const parsed = JSON.parse(cached) as AccountSnapshot;
      if (!isSnapshotStale(parsed.fetchedAt)) {
        // Rebuild text from cached data
        const result = await buildAccountSnapshot(context);
        if (result) return result.text;
      }
    } catch {
      // Invalid cache, rebuild
    }
  }

  // Build fresh snapshot
  const result = await buildAccountSnapshot(context);
  if (!result) return null;

  // Cache it
  setConversationSnapshot(conversationId, JSON.stringify(result.snapshot));
  return result.text;
}

// ── Model message building ───────────────────────────────

function buildModelMessages(
  recentMessages: AIChatMessage[],
  currentUserText: string
): Array<{ role: "user" | "assistant"; content: string }> {
  const messages: Array<{ role: "user" | "assistant"; content: string }> = [];

  for (const msg of recentMessages) {
    if (msg.role === "user" && msg.kind === "text" && msg.text) {
      messages.push({ role: "user", content: msg.text });
    } else if (msg.role === "assistant" && msg.kind === "text" && msg.text) {
      messages.push({ role: "assistant", content: msg.text });
    } else if (msg.role === "tool" && (msg.kind === "tool_result" || msg.kind === "tool_call")) {
      // Include tool interactions as assistant context
      const payload = msg.jsonPayload as Record<string, unknown> | null;
      const toolName = payload?.toolName ?? "tool";
      const text = msg.text || "";
      messages.push({
        role: "assistant",
        content: `[${msg.kind}: ${toolName}] ${text}`,
      });
    }
  }

  messages.push({ role: "user", content: currentUserText });
  return messages;
}

// ── Finalization helpers ─────────────────────────────────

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
