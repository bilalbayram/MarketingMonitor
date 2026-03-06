import type { AIAuthInfo, AIChatMessage, AIConversation } from "../../shared/types";

export type AIConversationTurnState = {
  turnId: string;
  status: "streaming" | "awaiting-approval" | "failed" | "cancelled";
  errorMessage?: string;
};

export type AIChatState = {
  isOpen: boolean;
  isLoading: boolean;
  loadingConversationId: string | null;
  authInfo: AIAuthInfo | null;
  conversations: AIConversation[];
  activeConversationId: string | null;
  messagesByConversation: Record<string, AIChatMessage[]>;
  draftText: string;
  configOpen: boolean;
  turnStateByConversation: Record<string, AIConversationTurnState | undefined>;
};

type Listener = () => void;

const listeners = new Set<Listener>();

let state: AIChatState = {
  isOpen: false,
  isLoading: false,
  loadingConversationId: null,
  authInfo: null,
  conversations: [],
  activeConversationId: null,
  messagesByConversation: {},
  draftText: "",
  configOpen: false,
  turnStateByConversation: {},
};

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

function sortConversations(conversations: AIConversation[]): AIConversation[] {
  return [...conversations].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

function updateConversationTimestamp(conversation: AIConversation): AIConversation {
  const now = new Date().toISOString();
  return {
    ...conversation,
    updatedAt: now,
    lastMessageAt: now,
  };
}

export function subscribeAIChatState(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getAIChatState(): AIChatState {
  return state;
}

export function setAIChatDrawerOpen(isOpen: boolean): void {
  state = {
    ...state,
    isOpen,
  };
  notify();
}

export function setAIChatLoading(isLoading: boolean): void {
  state = {
    ...state,
    isLoading,
  };
  notify();
}

export function setAIChatLoadingConversation(conversationId: string | null): void {
  state = {
    ...state,
    loadingConversationId: conversationId,
  };
  notify();
}

export function setAIChatAuthInfo(authInfo: AIAuthInfo): void {
  state = {
    ...state,
    authInfo,
    configOpen: !authInfo.hasApiKey || state.configOpen,
  };
  notify();
}

export function setAIChatConversations(conversations: AIConversation[]): void {
  const nextConversations = sortConversations(conversations);
  const activeConversationId = nextConversations.some(
    (conversation) => conversation.id === state.activeConversationId
  )
    ? state.activeConversationId
    : nextConversations[0]?.id ?? null;

  state = {
    ...state,
    conversations: nextConversations,
    activeConversationId,
  };
  notify();
}

export function upsertAIChatConversation(conversation: AIConversation): void {
  const byId = new Map(state.conversations.map((item) => [item.id, item]));
  byId.set(conversation.id, conversation);

  state = {
    ...state,
    conversations: sortConversations(Array.from(byId.values())),
    activeConversationId: state.activeConversationId ?? conversation.id,
  };
  notify();
}

export function removeAIChatConversation(conversationId: string): void {
  const conversations = state.conversations.filter((conversation) => conversation.id !== conversationId);
  const messagesByConversation = { ...state.messagesByConversation };
  delete messagesByConversation[conversationId];

  const turnStateByConversation = { ...state.turnStateByConversation };
  delete turnStateByConversation[conversationId];

  state = {
    ...state,
    conversations,
    messagesByConversation,
    turnStateByConversation,
    activeConversationId:
      state.activeConversationId === conversationId
        ? conversations[0]?.id ?? null
        : state.activeConversationId,
  };
  notify();
}

export function setAIChatActiveConversation(conversationId: string | null): void {
  state = {
    ...state,
    activeConversationId: conversationId,
  };
  notify();
}

export function setAIChatMessages(conversationId: string, messages: AIChatMessage[]): void {
  state = {
    ...state,
    messagesByConversation: {
      ...state.messagesByConversation,
      [conversationId]: [...messages].sort((left, right) => left.sequence - right.sequence),
    },
  };
  notify();
}

export function appendAIChatMessage(conversationId: string, message: AIChatMessage): void {
  const existing = state.messagesByConversation[conversationId] ?? [];
  const nextMessages = [...existing.filter((item) => item.id !== message.id), message].sort(
    (left, right) => left.sequence - right.sequence
  );

  const conversations = state.conversations.map((conversation) =>
    conversation.id === conversationId ? updateConversationTimestamp(conversation) : conversation
  );

  state = {
    ...state,
    messagesByConversation: {
      ...state.messagesByConversation,
      [conversationId]: nextMessages,
    },
    conversations: sortConversations(conversations),
  };
  notify();
}

export function updateAIChatMessage(
  conversationId: string,
  messageId: string,
  updater: (message: AIChatMessage) => AIChatMessage
): void {
  const existing = state.messagesByConversation[conversationId] ?? [];
  const nextMessages = existing.map((message) => (message.id === messageId ? updater(message) : message));

  state = {
    ...state,
    messagesByConversation: {
      ...state.messagesByConversation,
      [conversationId]: nextMessages,
    },
  };
  notify();
}

export function appendAIChatAssistantDelta(
  conversationId: string,
  messageId: string,
  turnId: string,
  delta: string
): void {
  const existing = state.messagesByConversation[conversationId] ?? [];
  const targetMessage = existing.find((message) => message.id === messageId);
  const nextMessages = targetMessage
    ? existing.map((message) =>
        message.id === messageId
          ? {
              ...message,
              text: `${message.text || ""}${delta}`,
            }
          : message
      )
    : [
        ...existing,
        {
          id: messageId,
          conversationId,
          turnId,
          sequence: existing.length > 0 ? Math.max(...existing.map((message) => message.sequence)) + 1 : 1,
          role: "assistant" as const,
          kind: "text" as const,
          text: delta,
          jsonPayload: null,
          status: "pending" as const,
          createdAt: new Date().toISOString(),
        },
      ];

  const conversations = state.conversations.map((conversation) =>
    conversation.id === conversationId ? updateConversationTimestamp(conversation) : conversation
  );

  state = {
    ...state,
    messagesByConversation: {
      ...state.messagesByConversation,
      [conversationId]: nextMessages,
    },
    conversations: sortConversations(conversations),
  };
  notify();
}

export function setAIChatDraftText(text: string): void {
  state = {
    ...state,
    draftText: text,
  };
  notify();
}

export function setAIChatConfigOpen(configOpen: boolean): void {
  state = {
    ...state,
    configOpen,
  };
  notify();
}

export function setAIChatTurnState(
  conversationId: string,
  turnState: AIConversationTurnState | undefined
): void {
  state = {
    ...state,
    turnStateByConversation: {
      ...state.turnStateByConversation,
      [conversationId]: turnState,
    },
  };
  notify();
}
