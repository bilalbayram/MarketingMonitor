import type {
  AIAuthInfo,
  AIChatEvent,
  AIChatMessage,
  AIConversation,
  AIConversationWithMessages,
} from "../../shared/types";
import { getAIConversationAuthCompatibility } from "../../shared/types";
import {
  appendAIChatAssistantDelta,
  appendAIChatMessage,
  getAIChatState,
  setAIChatActiveConversation,
  setAIChatAuthInfo,
  setAIChatConfigOpen,
  setAIChatConversations,
  setAIChatDrawerOpen,
  setAIChatLoading,
  setAIChatLoadingConversation,
  setAIChatMessages,
  setAIChatTurnState,
  subscribeAIChatState,
  updateAIChatMessage,
  upsertAIChatConversation,
  removeAIChatConversation,
} from "../state/ai-chat-state";

type ToastTone = "success" | "error" | "warning" | "info";

type AIChatRPC = {
  request: {
    aiGetAuthInfo: (params: {}) => Promise<AIAuthInfo>;
    aiSaveApiKey: (params: {
      providerName?: string;
      baseUrl: string;
      model: string;
      apiKey: string;
    }) => Promise<AIAuthInfo>;
    aiClearAuth: (params: {}) => Promise<{ success: boolean }>;
    aiStartOAuth: (params: {}) => Promise<{ success: boolean; error?: string }>;
    aiListModels: (params: { authType: "api_key" | "oauth" }) => Promise<Array<{ id: string; name: string; provider: string }>>;
    aiSaveOAuthModel: (params: { model: string }) => Promise<AIAuthInfo>;
    aiChatListConversations: (params: {}) => Promise<AIConversation[]>;
    aiChatGetConversation: (params: { conversationId: string }) => Promise<AIConversationWithMessages | null>;
    aiChatCreateConversation: (params: {
      title?: string;
      profileName?: string | null;
      accountId?: string | null;
    }) => Promise<AIConversation>;
    aiChatRenameConversation: (params: {
      conversationId: string;
      title: string;
    }) => Promise<AIConversation | null>;
    aiChatDeleteConversation: (params: { conversationId: string }) => Promise<{ success: boolean }>;
    aiChatRebindConversation: (params: {
      conversationId: string;
      profileName: string | null;
      accountId: string | null;
    }) => Promise<AIConversation>;
    aiChatSendMessage: (params: {
      conversationId?: string;
      text: string;
      profileName?: string | null;
      accountId?: string | null;
    }) => Promise<{
      conversation: AIConversation;
      userMessage: AIChatMessage;
      turnId: string;
    }>;
    aiChatCancelTurn: (params: { turnId: string }) => Promise<{ success: boolean }>;
    aiChatRespondToApproval: (params: {
      conversationId: string;
      approvalId: string;
      decision: "approve" | "deny";
    }) => Promise<{ success: boolean }>;
  };
  addMessageListener: (message: "aiChatEvent", listener: (event: AIChatEvent) => void) => void;
};

type AIChatDrawerOptions = {
  rpc: AIChatRPC;
  showToast: (message: string, tone?: ToastTone) => void;
  showInputModal: (opts: {
    title: string;
    label: string;
    placeholder?: string;
    confirmLabel?: string;
    onConfirm: (value: string) => void;
  }) => void;
  showConfirmModal: (opts: {
    title: string;
    body: string;
    confirmLabel?: string;
    cancelLabel?: string;
    danger?: boolean;
    onConfirm: () => void;
    onCancel?: () => void;
  }) => void;
  getProfileName: () => string | null;
  getAccountId: () => string | null;
};

type AIChatDrawerHandle = {
  boot: () => Promise<void>;
  toggle: () => void;
  open: () => void;
  close: () => void;
};

type AuthDraft = {
  providerName: string;
  baseUrl: string;
  model: string;
  apiKey: string;
};

const EMPTY_AUTH_DRAFT: AuthDraft = {
  providerName: "OpenAI-compatible",
  baseUrl: "https://api.openai.com/v1",
  model: "",
  apiKey: "",
};

type ModelOption = { id: string; name: string; provider: string };
let cachedModelOptions: ModelOption[] = [];

export function initAIChatDrawer(options: AIChatDrawerOptions): AIChatDrawerHandle {
  const drawer = document.getElementById("ai-chat-drawer");
  if (!drawer) {
    throw new Error("AI chat drawer container is missing.");
  }

  let didBoot = false;
  let authDraft: AuthDraft = { ...EMPTY_AUTH_DRAFT };
  let composerDraft = "";
  let lastScrollConversationId: string | null = null;

  const syncAuthDraft = (authInfo: AIAuthInfo | null) => {
    authDraft = authInfo
      ? {
          providerName: authInfo.providerName,
          baseUrl: authInfo.baseUrl,
          model: authInfo.model,
          apiKey: "",
        }
      : { ...EMPTY_AUTH_DRAFT };
  };

  const render = () => {
    const state = getAIChatState();
    const activeConversationId = state.activeConversationId;
    const activeConversation =
      state.conversations.find((conversation) => conversation.id === activeConversationId) ?? null;
    const messages = activeConversationId ? state.messagesByConversation[activeConversationId] ?? [] : [];
    const turnState = activeConversationId ? state.turnStateByConversation[activeConversationId] : undefined;
    const authCompatibility = activeConversation
      ? getAIConversationAuthCompatibility(activeConversation, state.authInfo)
      : {
          compatible: Boolean(state.authInfo?.hasApiKey),
          blockingReason: state.authInfo?.hasApiKey ? null : "Save AI provider settings before starting a conversation.",
        };
    const selectionMismatchNotice = activeConversation
      ? getSelectionMismatchNotice(activeConversation, options.getProfileName(), options.getAccountId())
      : null;
    const sendBlockedReason = getSendBlockedReason({
      activeConversation,
      authInfo: state.authInfo,
      authCompatibility,
      turnState,
    });
    const canSend = !sendBlockedReason;
    const rebindDisabled =
      !activeConversation ||
      !state.authInfo?.hasApiKey ||
      Boolean(turnState && (turnState.status === "streaming" || turnState.status === "awaiting-approval"));

    drawer.classList.toggle("open", state.isOpen);
    drawer.innerHTML = `
      <div class="ai-chat-shell">
        <div class="ai-chat-rail">
          <div class="ai-chat-rail-header">
            <div class="ai-chat-kicker">AI Assistant</div>
            <button class="ai-chat-new-btn" data-action="new-conversation" type="button">New</button>
          </div>
          <div class="ai-chat-rail-context">
            <div class="ai-chat-context-label">Current Selection</div>
            <span>${escapeHtml(renderSelectionLine("Profile", options.getProfileName()))}</span>
            <span>${escapeHtml(renderSelectionLine("Account", options.getAccountId()))}</span>
          </div>
          <div class="ai-chat-conversation-list">
            ${
              state.conversations.length === 0
                ? `<div class="ai-chat-empty-rail">No conversations yet</div>`
                : state.conversations
                    .map((conversation) => renderConversationListItem(conversation, conversation.id === activeConversationId))
                    .join("")
            }
          </div>
        </div>
        <div class="ai-chat-main">
          <div class="ai-chat-header">
            <div>
              <div class="ai-chat-title">${escapeHtml(activeConversation?.title || "Assistant")}</div>
              <div class="ai-chat-subtitle">${escapeHtml(renderPinnedContextLine(activeConversation))}</div>
              <div class="ai-chat-subtitle ai-chat-subtitle-secondary">${escapeHtml(renderHeaderStatusLine(activeConversation, turnState))}</div>
            </div>
            <div class="ai-chat-header-actions">
              ${
                activeConversation
                  ? `<button class="ai-chat-icon-btn" data-action="rebind-conversation" type="button" ${rebindDisabled ? "disabled" : ""}>Rebind to Current</button>`
                  : ""
              }
              <button class="ai-chat-icon-btn" data-action="toggle-config" type="button">
                ${state.configOpen ? "Hide Settings" : "Settings"}
              </button>
              <button class="ai-chat-icon-btn" data-action="close-drawer" type="button">Close</button>
            </div>
          </div>
          <div class="ai-chat-notices">
            ${
              !authCompatibility.compatible && activeConversation
                ? `<div class="ai-chat-blocking-banner">${escapeHtml(authCompatibility.blockingReason || "This conversation is blocked.")}</div>`
                : ""
            }
            ${
              selectionMismatchNotice
                ? `<div class="ai-chat-context-banner">${escapeHtml(selectionMismatchNotice)}</div>`
                : ""
            }
          </div>
          <div class="ai-chat-config ${state.configOpen ? "open" : ""}">
            ${renderAuthForm(state.authInfo, authDraft)}
          </div>
          <div class="ai-chat-messages" data-role="messages">
            ${renderMessageViewport(activeConversationId, messages, state.loadingConversationId, turnState)}
          </div>
          <div class="ai-chat-composer">
            <textarea
              class="ai-chat-textarea"
              id="ai-chat-textarea"
              placeholder="${escapeHtml(getComposerPlaceholder(activeConversation, state.authInfo, sendBlockedReason))}"
              ${canSend ? "" : "disabled"}
            >${escapeHtml(composerDraft)}</textarea>
            <div class="ai-chat-composer-actions">
              <div class="ai-chat-shortcut-hint">${escapeHtml(sendBlockedReason || "Shift+Enter for newline")}</div>
              <div class="ai-chat-composer-buttons">
                ${
                  turnState && (turnState.status === "streaming" || turnState.status === "awaiting-approval")
                    ? `<button class="header-btn" data-action="cancel-turn" type="button">Cancel</button>`
                    : ""
                }
                <button class="header-btn ai-chat-send-btn" data-action="send-message" type="button" ${
                  canSend ? "" : "disabled"
                }>Send</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    const viewport = drawer.querySelector('[data-role="messages"]');
    if (viewport && (lastScrollConversationId !== activeConversationId || turnState?.status === "streaming")) {
      viewport.scrollTop = viewport.scrollHeight;
      lastScrollConversationId = activeConversationId;
    }
  };

  const unsubscribe = subscribeAIChatState(render);
  void unsubscribe;

  options.rpc.addMessageListener("aiChatEvent", (event) => {
    void applyEvent(event);
  });

  drawer.addEventListener("click", (event) => {
    const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-action]");
    if (!target) return;

    const action = target.dataset.action;
    void handleAction(action || "", target);
  });

  drawer.addEventListener("input", (event) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;

    if (target.id === "ai-chat-textarea") {
      composerDraft = (target as HTMLTextAreaElement).value;
      return;
    }

    if (target instanceof HTMLSelectElement && target.name === "model") {
      authDraft.model = target.value;
      return;
    }
    if (!(target instanceof HTMLInputElement)) return;
    if (target.name === "providerName") authDraft.providerName = target.value;
    if (target.name === "baseUrl") authDraft.baseUrl = target.value;
    if (target.name === "apiKey") authDraft.apiKey = target.value;
  });

  drawer.addEventListener("keydown", (event) => {
    if (!(event.target instanceof HTMLTextAreaElement) || event.target.id !== "ai-chat-textarea") {
      return;
    }

    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendMessage();
    }
  });

  async function boot(): Promise<void> {
    if (didBoot) return;
    didBoot = true;
    setAIChatLoading(true);

    try {
      const [authInfo, conversations] = await Promise.all([
        options.rpc.request.aiGetAuthInfo({}),
        options.rpc.request.aiChatListConversations({}),
      ]);

      setAIChatAuthInfo(authInfo);
      syncAuthDraft(authInfo);
      setAIChatConversations(conversations);

      const firstConversationId = getAIChatState().activeConversationId;
      if (firstConversationId) {
        await loadConversation(firstConversationId);
      }
    } catch (error) {
      options.showToast(getErrorMessage(error), "error");
    } finally {
      setAIChatLoading(false);
      render();
    }
  }

  function open(): void {
    setAIChatDrawerOpen(true);
  }

  function close(): void {
    setAIChatDrawerOpen(false);
  }

  function toggle(): void {
    const state = getAIChatState();
    if (!didBoot) {
      void boot();
    }
    setAIChatDrawerOpen(!state.isOpen);
  }

  async function handleAction(action: string, target: HTMLElement): Promise<void> {
    switch (action) {
      case "close-drawer":
        close();
        return;
      case "toggle-config": {
        const willOpen = !getAIChatState().configOpen;
        setAIChatConfigOpen(willOpen);
        if (willOpen) void fetchModels();
        return;
      }
      case "new-conversation":
        await createConversation();
        return;
      case "select-conversation":
        await selectConversation(target.dataset.conversationId || "");
        return;
      case "rename-conversation":
        renameConversation(target.dataset.conversationId || "");
        return;
      case "delete-conversation":
        deleteConversation(target.dataset.conversationId || "");
        return;
      case "rebind-conversation":
        rebindConversation();
        return;
      case "save-auth":
        await saveAuth();
        return;
      case "save-oauth-model":
        await saveOAuthModel();
        return;
      case "clear-auth":
        await clearAuth();
        return;
      case "start-oauth":
        await startOAuth();
        return;
      case "send-message":
        await sendMessage();
        return;
      case "cancel-turn":
        await cancelActiveTurn();
        return;
      case "approve":
      case "deny":
        await respondToApproval(
          target.dataset.conversationId || "",
          target.dataset.approvalId || "",
          action === "approve" ? "approve" : "deny"
        );
        return;
      default:
        return;
    }
  }

  async function createConversation(): Promise<void> {
    try {
      const conversation = await options.rpc.request.aiChatCreateConversation({
        profileName: options.getProfileName(),
        accountId: options.getAccountId(),
      });
      upsertAIChatConversation(conversation);
      setAIChatMessages(conversation.id, []);
      setAIChatActiveConversation(conversation.id);
      open();
    } catch (error) {
      options.showToast(getErrorMessage(error), "error");
    }
  }

  async function selectConversation(conversationId: string): Promise<void> {
    if (!conversationId) return;

    const state = getAIChatState();
    const currentConversationId = state.activeConversationId;
    const currentTurn = currentConversationId ? state.turnStateByConversation[currentConversationId] : undefined;

    if (
      currentConversationId &&
      currentConversationId !== conversationId &&
      currentTurn?.status === "awaiting-approval"
    ) {
      await options.rpc.request.aiChatCancelTurn({ turnId: currentTurn.turnId });
    }

    setAIChatActiveConversation(conversationId);
    if (!state.messagesByConversation[conversationId]) {
      await loadConversation(conversationId);
    } else {
      render();
    }
  }

  function renameConversation(conversationId: string): void {
    const conversation = getAIChatState().conversations.find((item) => item.id === conversationId);
    if (!conversation) return;

    options.showInputModal({
      title: "Rename Conversation",
      label: "Title",
      placeholder: conversation.title,
      confirmLabel: "Rename",
      onConfirm: async (title) => {
        try {
          const nextConversation = await options.rpc.request.aiChatRenameConversation({
            conversationId,
            title,
          });
          if (nextConversation) {
            upsertAIChatConversation(nextConversation);
          }
        } catch (error) {
          options.showToast(getErrorMessage(error), "error");
        }
      },
    });
  }

  function deleteConversation(conversationId: string): void {
    const conversation = getAIChatState().conversations.find((item) => item.id === conversationId);
    if (!conversation) return;

    options.showConfirmModal({
      title: "Delete Conversation",
      body: `Delete "${conversation.title}"?`,
      confirmLabel: "Delete",
      cancelLabel: "Cancel",
      danger: true,
      onConfirm: async () => {
        try {
          const result = await options.rpc.request.aiChatDeleteConversation({ conversationId });
          if (result.success) {
            removeAIChatConversation(conversationId);
          }
        } catch (error) {
          options.showToast(getErrorMessage(error), "error");
        }
      },
    });
  }

  function rebindConversation(): void {
    const state = getAIChatState();
    const activeConversationId = state.activeConversationId;
    const conversation = state.conversations.find((item) => item.id === activeConversationId);
    if (!conversation) return;

    const turnState = activeConversationId ? state.turnStateByConversation[activeConversationId] : undefined;
    if (turnState && (turnState.status === "streaming" || turnState.status === "awaiting-approval")) {
      options.showToast("Wait for the current AI turn to finish before rebinding this conversation.", "warning");
      return;
    }

    const nextProfile = options.getProfileName();
    const nextAccountId = options.getAccountId();
    const authInfo = state.authInfo;
    const authSummary = authInfo?.hasApiKey
      ? `${authInfo.providerName} • ${authInfo.model}`
      : "No AI provider configured";

    options.showConfirmModal({
      title: "Rebind Conversation",
      body: `
        <div class="ai-chat-confirm-body">
          <div><strong>Pinned now:</strong> ${escapeHtml(formatConversationContext(conversation))}</div>
          <div><strong>Rebind to:</strong> ${escapeHtml(formatPendingRebindContext(nextProfile, nextAccountId, authSummary))}</div>
        </div>
      `,
      confirmLabel: "Rebind",
      cancelLabel: "Cancel",
      onConfirm: async () => {
        try {
          const nextConversation = await options.rpc.request.aiChatRebindConversation({
            conversationId: conversation.id,
            profileName: nextProfile,
            accountId: nextAccountId,
          });
          upsertAIChatConversation(nextConversation);
          options.showToast("Conversation rebound to current app context.", "success");
        } catch (error) {
          options.showToast(getErrorMessage(error), "error");
        }
      },
    });
  }

  async function saveAuth(): Promise<void> {
    try {
      const authInfo = await options.rpc.request.aiSaveApiKey({
        providerName: authDraft.providerName.trim() || undefined,
        baseUrl: authDraft.baseUrl.trim(),
        model: authDraft.model.trim(),
        apiKey: authDraft.apiKey.trim(),
      });
      setAIChatAuthInfo(authInfo);
      syncAuthDraft(authInfo);
      await refreshConversationList();
      setAIChatConfigOpen(false);
      options.showToast("AI provider settings saved.", "success");
    } catch (error) {
      options.showToast(getErrorMessage(error), "error");
    }
  }

  async function clearAuth(): Promise<void> {
    try {
      await options.rpc.request.aiClearAuth({});
      const authInfo = await options.rpc.request.aiGetAuthInfo({});
      setAIChatAuthInfo(authInfo);
      syncAuthDraft(authInfo);
      setAIChatConfigOpen(true);
      options.showToast("AI provider settings cleared.", "success");
    } catch (error) {
      options.showToast(getErrorMessage(error), "error");
    }
  }

  async function startOAuth(): Promise<void> {
    try {
      options.showToast("Opening browser for OpenAI login...", "info");
      const result = await options.rpc.request.aiStartOAuth({});
      if (result.success) {
        const authInfo = await options.rpc.request.aiGetAuthInfo({});
        setAIChatAuthInfo(authInfo);
        syncAuthDraft(authInfo);
        await refreshConversationList();
        setAIChatConfigOpen(false);
        void fetchModels();
        options.showToast("Logged in with OpenAI.", "success");
      } else {
        options.showToast(result.error || "OAuth login failed.", "error");
      }
    } catch (error) {
      options.showToast(getErrorMessage(error), "error");
    }
  }

  async function saveOAuthModel(): Promise<void> {
    try {
      const model = authDraft.model.trim();
      if (!model) {
        options.showToast("Please select a model.", "warning");
        return;
      }
      const authInfo = await options.rpc.request.aiSaveOAuthModel({ model });
      setAIChatAuthInfo(authInfo);
      syncAuthDraft(authInfo);
      setAIChatConfigOpen(false);
      options.showToast(`Model set to ${model}.`, "success");
    } catch (error) {
      options.showToast(getErrorMessage(error), "error");
    }
  }

  async function fetchModels(): Promise<void> {
    try {
      const authInfo = getAIChatState().authInfo;
      const authType = authInfo?.authType === "oauth" ? "oauth" : "api_key";
      cachedModelOptions = await options.rpc.request.aiListModels({ authType });
      render();
    } catch {
      // Silently fall back to empty list — user can still type a model ID
    }
  }

  async function sendMessage(): Promise<void> {
    const text = composerDraft.trim();
    if (!text) return;

    const state = getAIChatState();
    const activeConversationId = state.activeConversationId || undefined;

    try {
      const result = await options.rpc.request.aiChatSendMessage({
        conversationId: activeConversationId,
        text,
        profileName: options.getProfileName(),
        accountId: options.getAccountId(),
      });

      composerDraft = "";
      upsertAIChatConversation(result.conversation);
      setAIChatActiveConversation(result.conversation.id);
      appendAIChatMessage(result.conversation.id, result.userMessage);
      setAIChatTurnState(result.conversation.id, {
        turnId: result.turnId,
        status: "streaming",
      });
      open();
      render();
    } catch (error) {
      options.showToast(getErrorMessage(error), "error");
    }
  }

  async function cancelActiveTurn(): Promise<void> {
    const state = getAIChatState();
    if (!state.activeConversationId) return;

    const turnState = state.turnStateByConversation[state.activeConversationId];
    if (!turnState) return;

    await options.rpc.request.aiChatCancelTurn({ turnId: turnState.turnId });
  }

  async function respondToApproval(
    conversationId: string,
    approvalId: string,
    decision: "approve" | "deny"
  ): Promise<void> {
    if (!conversationId || !approvalId) return;

    try {
      await options.rpc.request.aiChatRespondToApproval({
        conversationId,
        approvalId,
        decision,
      });
    } catch (error) {
      options.showToast(getErrorMessage(error), "error");
    }
  }

  async function loadConversation(conversationId: string): Promise<void> {
    if (!conversationId) return;

    setAIChatLoadingConversation(conversationId);

    try {
      const response = await options.rpc.request.aiChatGetConversation({ conversationId });
      if (!response) return;
      upsertAIChatConversation(response.conversation);
      setAIChatMessages(conversationId, response.messages);
    } catch (error) {
      options.showToast(getErrorMessage(error), "error");
    } finally {
      setAIChatLoadingConversation(null);
    }
  }

  async function refreshConversationList(): Promise<void> {
    const conversations = await options.rpc.request.aiChatListConversations({});
    setAIChatConversations(conversations);
  }

  async function applyEvent(event: AIChatEvent): Promise<void> {
    switch (event.type) {
      case "turnStarted":
        setAIChatTurnState(event.conversationId, {
          turnId: event.turnId,
          status: "streaming",
        });
        return;
      case "messageDelta":
        appendAIChatAssistantDelta(
          event.conversationId,
          event.messageId,
          event.turnId,
          event.delta
        );
        setAIChatTurnState(event.conversationId, {
          turnId: event.turnId,
          status: "streaming",
        });
        return;
      case "toolCallStarted":
        appendAIChatMessage(event.conversationId, buildEphemeralMessage(event.conversationId, {
          id: `tool-call-${event.toolCallId}`,
          turnId: event.turnId,
          role: "tool",
          kind: "tool_call",
          text: `${event.toolName.replaceAll("_", " ")} started`,
          jsonPayload: {
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            args: event.args,
          },
          status: "completed",
        }));
        return;
      case "toolCallCompleted":
        appendAIChatMessage(event.conversationId, buildEphemeralMessage(event.conversationId, {
          id: `tool-result-${event.toolCallId}`,
          turnId: event.turnId,
          role: "tool",
          kind: "tool_result",
          text: event.resultSummary,
          jsonPayload: {
            toolCallId: event.toolCallId,
            resultPayload: event.resultPayload,
          },
          status: "completed",
        }));
        return;
      case "approvalRequested":
        appendAIChatMessage(event.conversationId, buildEphemeralMessage(event.conversationId, {
          id: `approval-${event.approvalId}`,
          turnId: event.turnId,
          role: "tool",
          kind: "approval",
          text: event.summary,
          jsonPayload: {
            approvalId: event.approvalId,
            toolName: event.toolName,
            args: event.args,
            decision: null,
          },
          status: "pending",
        }));
        setAIChatTurnState(event.conversationId, {
          turnId: event.turnId,
          status: "awaiting-approval",
        });
        return;
      case "turnCompleted":
        markAssistantMessage(event.conversationId, event.turnId, (message) => ({
          ...message,
          status: "completed",
        }));
        setAIChatTurnState(event.conversationId, undefined);
        await loadConversation(event.conversationId);
        return;
      case "turnFailed":
        markAssistantMessage(event.conversationId, event.turnId, (message) => ({
          ...message,
          text: message.text || event.message,
          status: "failed",
        }));
        setAIChatTurnState(event.conversationId, {
          turnId: event.turnId,
          status: "failed",
          errorMessage: event.message,
        });
        return;
      case "turnCancelled":
        markAssistantMessage(event.conversationId, event.turnId, (message) => ({
          ...message,
          status: "cancelled",
        }));
        setAIChatTurnState(event.conversationId, {
          turnId: event.turnId,
          status: "cancelled",
        });
        await loadConversation(event.conversationId);
        return;
      case "stepStarted":
        appendAIChatMessage(event.conversationId, buildEphemeralMessage(event.conversationId, {
          id: `step-start-${event.turnId}-${event.stepIndex}`,
          turnId: event.turnId,
          role: "tool",
          kind: "status",
          text: `Step ${event.stepIndex + 1} started`,
          jsonPayload: { stepIndex: event.stepIndex },
          status: "completed",
        }));
        return;
      case "stepCompleted":
        return;
    }
  }

  render();

  return {
    boot,
    toggle,
    open,
    close,
  };
}

function renderConversationListItem(conversation: AIConversation, isActive: boolean): string {
  return `
    <div class="ai-chat-conversation-item ${isActive ? "active" : ""}">
      <button class="ai-chat-conversation-select" data-action="select-conversation" data-conversation-id="${escapeHtml(
        conversation.id
      )}" type="button">
        <span class="ai-chat-conversation-title">${escapeHtml(conversation.title)}</span>
        <span class="ai-chat-conversation-time">${escapeHtml(formatRelativeTime(conversation.updatedAt))}</span>
      </button>
      <div class="ai-chat-conversation-tools">
        <button class="ai-chat-mini-btn" data-action="rename-conversation" data-conversation-id="${escapeHtml(
          conversation.id
        )}" type="button">Rename</button>
        <button class="ai-chat-mini-btn danger" data-action="delete-conversation" data-conversation-id="${escapeHtml(
          conversation.id
        )}" type="button">Delete</button>
      </div>
    </div>
  `;
}

function renderSelectionLine(label: string, value: string | null): string {
  return `${label}: ${value || `No ${label.toLowerCase()}`}`;
}

function renderPinnedContextLine(conversation: AIConversation | null): string {
  if (!conversation) return "No pinned conversation selected";
  return `Pinned: ${conversation.profileName || "No profile"} • ${conversation.accountId || "No account"}`;
}

function renderHeaderStatusLine(
  conversation: AIConversation | null,
  turnState: { status: string } | undefined
): string {
  if (!conversation) return "Send a message to start a pinned conversation";
  if (turnState?.status === "streaming") return `Running with ${conversation.providerName || "Unknown provider"} • ${conversation.model}`;
  if (turnState?.status === "awaiting-approval") return "Waiting for approval";
  if (turnState?.status === "failed") return `Pinned provider: ${conversation.providerName || "Unknown provider"} • ${conversation.model} • last turn failed`;
  if (turnState?.status === "cancelled") return `Pinned provider: ${conversation.providerName || "Unknown provider"} • ${conversation.model} • turn cancelled`;
  return `Pinned provider: ${conversation.providerName || "Unknown provider"} • ${conversation.model}`;
}

function getSelectionMismatchNotice(
  conversation: AIConversation,
  currentProfile: string | null,
  currentAccountId: string | null
): string | null {
  const profileChanged = (conversation.profileName || "") !== (currentProfile || "");
  const accountChanged = (conversation.accountId || "") !== (currentAccountId || "");
  if (!profileChanged && !accountChanged) return null;

  return `This conversation stays pinned to ${conversation.profileName || "No profile"} / ${conversation.accountId || "No account"} while the app is on ${currentProfile || "No profile"} / ${currentAccountId || "No account"}.`;
}

function getSendBlockedReason(params: {
  activeConversation: AIConversation | null;
  authInfo: AIAuthInfo | null;
  authCompatibility: { compatible: boolean; blockingReason: string | null };
  turnState: { status: string } | undefined;
}): string | null {
  if (params.turnState && params.turnState.status !== "failed" && params.turnState.status !== "cancelled") {
    return params.turnState.status === "awaiting-approval"
      ? "Approve, deny, or cancel the current turn before sending again."
      : "Wait for the current AI turn to finish before sending again.";
  }

  if (params.activeConversation) {
    return params.authCompatibility.compatible ? null : params.authCompatibility.blockingReason;
  }

  if (!params.authInfo?.hasApiKey) {
    return "Save AI provider settings before starting a conversation.";
  }

  return null;
}

function getComposerPlaceholder(
  activeConversation: AIConversation | null,
  authInfo: AIAuthInfo | null,
  sendBlockedReason: string | null
): string {
  if (sendBlockedReason) return sendBlockedReason;
  if (activeConversation) {
    return `Ask about ${activeConversation.accountId || "the pinned account"}...`;
  }
  if (authInfo?.hasApiKey) {
    return "Ask about the current app selection...";
  }
  return "Save AI provider settings to begin";
}

function formatConversationContext(conversation: AIConversation): string {
  return `${conversation.profileName || "No profile"} / ${conversation.accountId || "No account"} / ${conversation.providerName || "Unknown provider"} / ${conversation.model || "No model"}`;
}

function formatPendingRebindContext(
  profileName: string | null,
  accountId: string | null,
  authSummary: string
): string {
  return `${profileName || "No profile"} / ${accountId || "No account"} / ${authSummary}`;
}

function renderModelSelector(currentModel: string, isOAuth: boolean): string {
  if (cachedModelOptions.length === 0) {
    // Fallback to text input if models haven't loaded yet
    return `<input class="form-input" name="model" value="${escapeHtml(currentModel)}" placeholder="e.g. gpt-4o" />`;
  }

  const grouped = new Map<string, ModelOption[]>();
  for (const m of cachedModelOptions) {
    const list = grouped.get(m.provider) || [];
    list.push(m);
    grouped.set(m.provider, list);
  }

  const optionHtml = isOAuth || grouped.size <= 1
    ? cachedModelOptions.map((m) =>
        `<option value="${escapeHtml(m.id)}" ${m.id === currentModel ? "selected" : ""}>${escapeHtml(m.name)}</option>`
      ).join("")
    : Array.from(grouped.entries()).map(([provider, models]) =>
        `<optgroup label="${escapeHtml(provider)}">${models.map((m) =>
          `<option value="${escapeHtml(m.id)}" ${m.id === currentModel ? "selected" : ""}>${escapeHtml(m.name)}</option>`
        ).join("")}</optgroup>`
      ).join("");

  return `<select class="form-input" name="model">${optionHtml}</select>`;
}

function renderAuthForm(authInfo: AIAuthInfo | null, authDraft: AuthDraft): string {
  const isOAuth = authInfo?.authType === "oauth";

  if (isOAuth) {
    const oauthStatus = `Logged in via Codex${authInfo?.oauthAccountId ? ` (${authInfo.oauthAccountId.slice(0, 12)}...)` : ""}${
      authInfo?.oauthExpiresAt ? ` \u2022 expires ${formatRelativeTime(authInfo.oauthExpiresAt)}` : ""
    }`;

    return `
      <div class="ai-chat-config-card">
        <div class="ai-chat-config-status ready">${oauthStatus}</div>
        <label class="ai-chat-field">
          <span>Model</span>
          ${renderModelSelector(authDraft.model, true)}
        </label>
        <div class="ai-chat-config-actions">
          <button class="header-btn" data-action="save-oauth-model" type="button">Save Model</button>
          <button class="header-btn" data-action="start-oauth" type="button">Re-login</button>
          <button class="header-btn" data-action="clear-auth" type="button">Logout</button>
        </div>
      </div>
    `;
  }

  return `
    <div class="ai-chat-config-card">
      <div class="ai-chat-config-status ${authInfo?.hasApiKey ? "ready" : "missing"}">
        ${authInfo?.hasApiKey ? "API key saved" : "API key missing"}
      </div>
      <div class="ai-chat-oauth-section">
        <button class="header-btn ai-chat-oauth-btn" data-action="start-oauth" type="button">
          Login with OpenAI
        </button>
        <span class="ai-chat-oauth-hint">Use your ChatGPT Pro/Plus subscription</span>
      </div>
      <div class="ai-chat-config-divider">or use an API key</div>
      <div class="ai-chat-config-grid">
        <label class="ai-chat-field">
          <span>Provider</span>
          <input class="form-input" name="providerName" value="${escapeHtml(authDraft.providerName)}" />
        </label>
        <label class="ai-chat-field">
          <span>Model</span>
          ${renderModelSelector(authDraft.model, false)}
        </label>
      </div>
      <label class="ai-chat-field">
        <span>Base URL</span>
        <input class="form-input" name="baseUrl" value="${escapeHtml(authDraft.baseUrl)}" />
      </label>
      <label class="ai-chat-field">
        <span>API Key</span>
        <input class="form-input" type="password" name="apiKey" value="${escapeHtml(authDraft.apiKey)}" placeholder="${
          authInfo?.hasApiKey ? "Saved. Enter a new key to replace it." : "sk-..."
        }" />
      </label>
      <div class="ai-chat-config-actions">
        <button class="header-btn" data-action="save-auth" type="button">Save</button>
        ${authInfo?.hasApiKey ? `<button class="header-btn" data-action="clear-auth" type="button">Clear</button>` : ""}
      </div>
    </div>
  `;
}

function renderMessageViewport(
  activeConversationId: string | null,
  messages: AIChatMessage[],
  loadingConversationId: string | null,
  turnState: { status: string; errorMessage?: string } | undefined
): string {
  if (!activeConversationId) {
    return `
      <div class="ai-chat-empty-state">
        <div class="ai-chat-empty-title">No active conversation</div>
        <div class="ai-chat-empty-copy">Create a conversation or send a message to start.</div>
      </div>
    `;
  }

  if (loadingConversationId === activeConversationId) {
    return `<div class="ai-chat-empty-state"><div class="ai-chat-empty-copy">Loading conversation...</div></div>`;
  }

  if (messages.length === 0) {
    return `
      <div class="ai-chat-empty-state">
        <div class="ai-chat-empty-title">Start with a grounded question</div>
        <div class="ai-chat-empty-copy">Ask about campaigns, insights, audiences, creatives, or request an approved change.</div>
      </div>
    `;
  }

  return `
    ${messages.map((message) => renderMessage(message)).join("")}
    ${
      turnState?.status === "failed" && turnState.errorMessage
        ? `<div class="ai-chat-error-banner">${escapeHtml(turnState.errorMessage)}</div>`
        : ""
    }
  `;
}

function renderMessage(message: AIChatMessage): string {
  if (message.kind === "text" && (message.role === "user" || message.role === "assistant")) {
    return `
      <div class="ai-chat-message-row ${message.role === "user" ? "user" : "assistant"}">
        <div class="ai-chat-message-bubble ${message.role === "user" ? "user" : "assistant"}">
          ${renderMultilineText(message.text || "")}
        </div>
      </div>
    `;
  }

  const payload = serializePayload(message.jsonPayload);
  const approvalId =
    message.kind === "approval" && payload && typeof payload === "object" && "approvalId" in payload
      ? String((payload as Record<string, unknown>).approvalId)
      : "";

  return `
    <details class="ai-chat-tool-card ${message.kind} ${message.status === "pending" ? "pending" : ""}" ${
      message.kind === "approval" || message.kind === "tool_result" ? "open" : ""
    }>
      <summary>
        <span>${escapeHtml(toolCardTitle(message))}</span>
        <span class="ai-chat-tool-status">${escapeHtml(message.status)}</span>
      </summary>
      <div class="ai-chat-tool-body">
        ${message.text ? `<div class="ai-chat-tool-copy">${renderMultilineText(message.text)}</div>` : ""}
        ${
          payload
            ? `<pre class="ai-chat-tool-payload">${escapeHtml(truncatePayload(JSON.stringify(payload, null, 2)))}</pre>`
            : ""
        }
        ${
          message.kind === "approval" && message.status === "pending"
            ? `
              <div class="ai-chat-approval-actions">
                <button class="header-btn" data-action="approve" data-conversation-id="${escapeHtml(
                  message.conversationId
                )}" data-approval-id="${escapeHtml(approvalId)}" type="button">Approve</button>
                <button class="header-btn" data-action="deny" data-conversation-id="${escapeHtml(
                  message.conversationId
                )}" data-approval-id="${escapeHtml(approvalId)}" type="button">Deny</button>
              </div>
            `
            : ""
        }
      </div>
    </details>
  `;
}

function toolCardTitle(message: AIChatMessage): string {
  if (message.kind === "tool_call") return "Tool Call";
  if (message.kind === "tool_result") return "Tool Result";
  if (message.kind === "approval") return "Approval Required";
  if (message.kind === "error") return "Error";
  return "Status";
}

function serializePayload(payload: unknown): Record<string, unknown> | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return payload === null || payload === undefined ? null : { value: payload };
  }

  return payload as Record<string, unknown>;
}

function truncatePayload(value: string): string {
  return value.length > 3000 ? `${value.slice(0, 3000)}\n...[truncated]` : value;
}

function renderMultilineText(value: string): string {
  return escapeHtml(value).replace(/\n/g, "<br />");
}

function buildEphemeralMessage(
  conversationId: string,
  input: Pick<
    AIChatMessage,
    "id" | "turnId" | "role" | "kind" | "text" | "jsonPayload" | "status"
  >
): AIChatMessage {
  const existing = getAIChatState().messagesByConversation[conversationId] ?? [];
  const highestSequence = existing.length > 0 ? Math.max(...existing.map((message) => message.sequence)) : 0;

  return {
    id: input.id,
    conversationId,
    turnId: input.turnId,
    sequence: highestSequence + 1,
    role: input.role,
    kind: input.kind,
    text: input.text,
    jsonPayload: input.jsonPayload,
    status: input.status,
    createdAt: new Date().toISOString(),
  };
}

function markAssistantMessage(
  conversationId: string,
  turnId: string,
  updater: (message: AIChatMessage) => AIChatMessage
): void {
  const messages = getAIChatState().messagesByConversation[conversationId] ?? [];
  const assistantMessage = [...messages]
    .reverse()
    .find((message) => message.role === "assistant" && message.turnId === turnId);

  if (!assistantMessage) return;
  updateAIChatMessage(conversationId, assistantMessage.id, updater);
}

function formatRelativeTime(value: string): string {
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) return "";

  const deltaMs = Date.now() - timestamp;
  const deltaMinutes = Math.round(deltaMs / 60_000);
  if (deltaMinutes < 1) return "now";
  if (deltaMinutes < 60) return `${deltaMinutes}m`;

  const deltaHours = Math.round(deltaMinutes / 60);
  if (deltaHours < 24) return `${deltaHours}h`;

  const deltaDays = Math.round(deltaHours / 24);
  return `${deltaDays}d`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return "Something went wrong.";
}
