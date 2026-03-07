export type AIAuthType = "api_key" | "oauth";

export type AIAuthInfo = {
  providerName: string;
  baseUrl: string;
  model: string;
  authType: AIAuthType;
  hasApiKey: boolean;
  updatedAt: string | null;
  oauthAccountId?: string;
  oauthExpiresAt?: string;
};

export type AISaveApiKeyParams = {
  providerName?: string;
  baseUrl: string;
  model: string;
  apiKey: string;
};

export type AIConversation = {
  id: string;
  title: string;
  providerName: string | null;
  providerBaseUrl: string;
  model: string;
  authType: AIAuthType | null;
  profileName: string | null;
  accountId: string | null;
  createdAt: string;
  updatedAt: string;
  lastMessageAt: string;
};

export type AIConversationWithMessages = {
  conversation: AIConversation;
  messages: AIChatMessage[];
};

export type AIMessageRole = "system" | "user" | "assistant" | "tool";

export type AIMessageKind =
  | "text"
  | "tool_call"
  | "tool_result"
  | "approval"
  | "status"
  | "error";

export type AIMessageStatus =
  | "pending"
  | "completed"
  | "cancelled"
  | "failed"
  | "approved"
  | "denied"
  | "expired";

export type AIChatMessage = {
  id: string;
  conversationId: string;
  turnId: string | null;
  sequence: number;
  role: AIMessageRole;
  kind: AIMessageKind;
  text: string | null;
  jsonPayload: unknown;
  status: AIMessageStatus;
  createdAt: string;
};

export type AIChatSendMessageParams = {
  conversationId?: string;
  text: string;
  profileName?: string | null;
  accountId?: string | null;
};

export type AIChatSendMessageResult = {
  conversation: AIConversation;
  userMessage: AIChatMessage;
  turnId: string;
};

export type AIChatCreateConversationParams = {
  title?: string;
  profileName?: string | null;
  accountId?: string | null;
};

export type AIChatRenameConversationParams = {
  conversationId: string;
  title: string;
};

export type AIChatDeleteConversationParams = {
  conversationId: string;
};

export type AIChatGetConversationParams = {
  conversationId: string;
};

export type AIChatRebindConversationParams = {
  conversationId: string;
  profileName: string | null;
  accountId: string | null;
};

export type AIChatCancelTurnParams = {
  turnId: string;
};

export type AIApprovalDecision = "approve" | "deny";

export type AIChatRespondToApprovalParams = {
  conversationId: string;
  approvalId: string;
  decision: AIApprovalDecision;
};

export type AIChatTurnStartedEvent = {
  type: "turnStarted";
  conversationId: string;
  turnId: string;
};

export type AIChatMessageDeltaEvent = {
  type: "messageDelta";
  conversationId: string;
  turnId: string;
  messageId: string;
  delta: string;
};

export type AIChatToolCallStartedEvent = {
  type: "toolCallStarted";
  conversationId: string;
  turnId: string;
  toolCallId: string;
  toolName: string;
  args: unknown;
};

export type AIChatToolCallCompletedEvent = {
  type: "toolCallCompleted";
  conversationId: string;
  turnId: string;
  toolCallId: string;
  resultSummary: string;
  resultPayload?: unknown;
};

export type AIChatApprovalRequestedEvent = {
  type: "approvalRequested";
  conversationId: string;
  turnId: string;
  approvalId: string;
  toolName: string;
  summary: string;
  args: unknown;
};

export type AIChatTurnCompletedEvent = {
  type: "turnCompleted";
  conversationId: string;
  turnId: string;
  messageId: string;
};

export type AIChatTurnFailedEvent = {
  type: "turnFailed";
  conversationId: string;
  turnId: string;
  message: string;
  retryable: boolean;
};

export type AIChatTurnCancelledEvent = {
  type: "turnCancelled";
  conversationId: string;
  turnId: string;
};

export type AIChatStepStartedEvent = {
  type: "stepStarted";
  conversationId: string;
  turnId: string;
  stepIndex: number;
};

export type AIChatStepCompletedEvent = {
  type: "stepCompleted";
  conversationId: string;
  turnId: string;
  stepIndex: number;
};

export type AIChatEvent =
  | AIChatTurnStartedEvent
  | AIChatMessageDeltaEvent
  | AIChatToolCallStartedEvent
  | AIChatToolCallCompletedEvent
  | AIChatApprovalRequestedEvent
  | AIChatTurnCompletedEvent
  | AIChatTurnFailedEvent
  | AIChatTurnCancelledEvent
  | AIChatStepStartedEvent
  | AIChatStepCompletedEvent;

export type AIConversationAuthCompatibility = {
  compatible: boolean;
  blockingReason: string | null;
};

export function normalizeAIBaseUrl(baseUrl: string | null | undefined): string {
  const trimmed = baseUrl?.trim() ?? "";
  if (!trimmed) return "https://api.openai.com/v1";
  return trimmed.endsWith("/") ? trimmed.slice(0, -1) : trimmed;
}

export function getAIConversationAuthCompatibility(
  conversation: Pick<AIConversation, "authType" | "providerBaseUrl">,
  authInfo: Pick<AIAuthInfo, "authType" | "baseUrl" | "hasApiKey"> | null
): AIConversationAuthCompatibility {
  if (!authInfo?.hasApiKey) {
    return {
      compatible: false,
      blockingReason: "Save AI provider settings before continuing this conversation.",
    };
  }

  if (!conversation.authType) {
    return {
      compatible: false,
      blockingReason: "This conversation predates pinned AI auth context. Rebind it to current settings before sending.",
    };
  }

  if (conversation.authType === "oauth") {
    return authInfo.authType === "oauth"
      ? { compatible: true, blockingReason: null }
      : {
          compatible: false,
          blockingReason: "This conversation is pinned to OpenAI login. Rebind it to current AI settings before sending.",
        };
  }

  if (authInfo.authType !== "api_key") {
    return {
      compatible: false,
      blockingReason: "This conversation is pinned to an API-key provider. Rebind it to current AI settings before sending.",
    };
  }

  const conversationBaseUrl = normalizeAIBaseUrl(conversation.providerBaseUrl);
  const currentBaseUrl = normalizeAIBaseUrl(authInfo.baseUrl);
  if (conversationBaseUrl !== currentBaseUrl) {
    return {
      compatible: false,
      blockingReason: `This conversation is pinned to ${conversationBaseUrl}. Rebind it to current AI settings before sending.`,
    };
  }

  return { compatible: true, blockingReason: null };
}
