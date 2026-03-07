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
  providerBaseUrl: string;
  model: string;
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
