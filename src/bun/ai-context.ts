import type { AIChatMessage, AIConversation } from "../shared/types";

const MAX_TOOL_PAYLOAD_CHARS = 8000;

function truncateText(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value;
  return `${value.slice(0, maxChars)}\n...[truncated]`;
}

function stringifyPayload(payload: unknown): string {
  if (payload == null) return "null";
  if (typeof payload === "string") return payload;

  try {
    return JSON.stringify(payload, null, 2);
  } catch {
    return String(payload);
  }
}

function formatMessage(message: AIChatMessage): string {
  const label = `${message.role}/${message.kind}/${message.status}`;

  if (message.kind === "tool_call" || message.kind === "tool_result" || message.kind === "approval") {
    const payload = truncateText(stringifyPayload(message.jsonPayload), MAX_TOOL_PAYLOAD_CHARS);
    const prefix = message.text ? `${message.text}\n` : "";
    return `[${label}] ${prefix}${payload}`;
  }

  if (!message.text) {
    return `[${label}]`;
  }

  return `[${label}] ${message.text}`;
}

export function buildToolCatalogPrompt(toolDescriptions: string[]): string {
  return toolDescriptions.map((entry) => `- ${entry}`).join("\n");
}

export function buildDecisionPrompt(params: {
  conversation: AIConversation;
  recentMessages: AIChatMessage[];
  userText: string;
  profileName: string | null;
  accountId: string | null;
  toolCatalog: string;
}): string {
  const history = params.recentMessages.length > 0
    ? params.recentMessages.map(formatMessage).join("\n")
    : "(no prior messages)";

  return [
    "Context:",
    `Conversation title: ${params.conversation.title}`,
    `Profile: ${params.profileName || "(none selected)"}`,
    `Ad account: ${params.accountId || "(none selected)"}`,
    "",
    "Recent conversation:",
    history,
    "",
    "Current user message:",
    params.userText,
    "",
    "Available tools:",
    params.toolCatalog,
  ].join("\n");
}

export function buildResponsePrompt(params: {
  conversation: AIConversation;
  recentMessages: AIChatMessage[];
  userText: string;
  profileName: string | null;
  accountId: string | null;
  toolName?: string;
  toolSummary?: string;
  toolPayload?: unknown;
  toolError?: string | null;
}): string {
  const history = params.recentMessages.length > 0
    ? params.recentMessages.map(formatMessage).join("\n")
    : "(no prior messages)";

  const sections = [
    "Context:",
    `Conversation title: ${params.conversation.title}`,
    `Profile: ${params.profileName || "(none selected)"}`,
    `Ad account: ${params.accountId || "(none selected)"}`,
    "",
    "Recent conversation:",
    history,
    "",
    "Current user message:",
    params.userText,
  ];

  if (params.toolName) {
    sections.push("");
    sections.push(`Tool used: ${params.toolName}`);
    if (params.toolSummary) {
      sections.push(`Tool summary: ${params.toolSummary}`);
    }
    if (params.toolError) {
      sections.push(`Tool error: ${params.toolError}`);
    }
    if (params.toolPayload !== undefined) {
      sections.push("Tool payload:");
      sections.push(truncateText(stringifyPayload(params.toolPayload), MAX_TOOL_PAYLOAD_CHARS));
    }
  }

  return sections.join("\n");
}

export function buildConversationTitle(sourceText: string): string {
  const sanitized = sourceText.replace(/\s+/g, " ").trim();
  if (!sanitized) return "New conversation";

  const words = sanitized.split(" ").slice(0, 7).join(" ");
  return words.length > 60 ? `${words.slice(0, 57)}...` : words;
}
