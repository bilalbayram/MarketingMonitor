import {
  DEFAULT_OPENAI_BASE_URL,
  DEFAULT_OPENAI_PROVIDER_NAME,
  getAIAuthPresetLabel,
  getDefaultAIAuthApiKeyMode,
  getAIConversationAuthCompatibility,
  inferAIAuthProviderPreset,
  mergeAIAuthDiscoveredModels,
  requiresAIAuthApiKeyInput,
  resolveAIAuthModelEntryMode,
  resolveAIAuthProviderDefaults,
  validateAIAuthSetup,
  AIAuthInfo,
  AIAuthFieldErrors,
  AIAuthApiKeyMode,
  AIAuthModelEntryMode,
  AIAuthProviderPresetId,
  AIChatEvent,
  AIChatMessage,
  AIConversation,
  AIConversationWithMessages,
  AIModelInfo,
  AIVerifyApiKeyConfigResult,
} from "../../shared/types";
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
import type { AIChatState } from "../state/ai-chat-state";
import {
  iconSettings,
  iconClose,
  iconPlus,
  iconEdit,
  iconDelete,
  iconSend,
} from "../lib/icons";
import { Dropdown } from "../components/dropdown";
import type { DropdownOption } from "../components/dropdown";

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
    aiVerifyApiKeyConfig: (params: {
      providerName?: string;
      baseUrl: string;
      apiKey?: string;
    }) => Promise<AIVerifyApiKeyConfigResult>;
    aiClearAuth: (params: {}) => Promise<{ success: boolean }>;
    aiStartOAuth: (params: {}) => Promise<{ success: boolean; error?: string }>;
    aiListModels: (params: {
      authType: "api_key" | "oauth";
      providerName?: string;
      baseUrl?: string;
      apiKey?: string;
    }) => Promise<AIModelInfo[]>;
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
  presetId: AIAuthProviderPresetId;
  providerName: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  apiKeyMode: AIAuthApiKeyMode;
};

const EMPTY_AUTH_DRAFT: AuthDraft = {
  presetId: "openai",
  providerName: DEFAULT_OPENAI_PROVIDER_NAME,
  baseUrl: DEFAULT_OPENAI_BASE_URL,
  model: "",
  apiKey: "",
  apiKeyMode: "replace",
};

const SUGGESTION_CHIPS = [
  "Show active campaigns",
  "What's my spend this week?",
  "List top-performing ads",
];

type OAuthModelOptionsStatus = "idle" | "loading" | "loaded" | "failed";
type AuthFeedbackMode = "none" | "verify" | "save";
type ApiKeyVerificationState = {
  status: "idle" | "verifying" | "success" | "error";
  message: string;
  models: AIModelInfo[];
};

let oauthModelOptions: AIModelInfo[] = [];
let oauthModelOptionsStatus: OAuthModelOptionsStatus = "idle";

/** Cached DOM references — populated once in mount() */
type DOMRefs = {
  shell: HTMLDivElement;
  titleEl: HTMLElement;
  subtitleEl: HTMLElement;
  settingsBtn: HTMLButtonElement;
  closeBtn: HTMLButtonElement;
  conversationSelectAnchor: HTMLDivElement;
  newBtn: HTMLButtonElement;
  renameBtn: HTMLButtonElement;
  deleteBtn: HTMLButtonElement;
  configPanel: HTMLDivElement;
  configContent: HTMLDivElement;
  messagesEl: HTMLDivElement;
  textareaEl: HTMLTextAreaElement;
  hintEl: HTMLElement;
  buttonsEl: HTMLDivElement;
};

function createEmptyApiKeyVerificationState(): ApiKeyVerificationState {
  return {
    status: "idle",
    message: "",
    models: [],
  };
}

export function initAIChatDrawer(options: AIChatDrawerOptions): AIChatDrawerHandle {
  const drawer = document.getElementById("ai-chat-drawer")!;
  if (!drawer) {
    throw new Error("AI chat drawer container is missing.");
  }

  let didBoot = false;
  let didMount = false;
  let authDraft: AuthDraft = { ...EMPTY_AUTH_DRAFT };
  let composerDraft = "";
  let prevState: AIChatState | null = null;
  let refs: DOMRefs | null = null;
  let conversationDropdown: Dropdown | null = null;
  let modelDropdown: Dropdown | null = null;
  let latestModelFetchRequestId = 0;
  let apiKeyVerification = createEmptyApiKeyVerificationState();
  let authFeedbackMode: AuthFeedbackMode = "none";
  /** Track rendered message IDs to know what to append vs update */
  let renderedMessageIds = new Set<string>();
  let shouldAutoScroll = true;

  const syncAuthDraft = (authInfo: AIAuthInfo | null) => {
    const presetId = inferAIAuthProviderPreset(authInfo);
    const defaults = resolveAIAuthProviderDefaults(presetId, authInfo ?? {});

    authDraft = authInfo
      ? {
          presetId,
          providerName: defaults.providerName,
          baseUrl: defaults.baseUrl,
          model: authInfo.model,
          apiKey: "",
          apiKeyMode: getDefaultAIAuthApiKeyMode(Boolean(authInfo.hasApiKey)),
        }
      : { ...EMPTY_AUTH_DRAFT };

    apiKeyVerification = createEmptyApiKeyVerificationState();
    authFeedbackMode = "none";
  };

  // ── Mount: build DOM once ──────────────────────────────

  function mount(): void {
    if (didMount) return;
    didMount = true;

    drawer.innerHTML = `
      <div class="ai-chat-shell">
        <div class="ai-chat-header">
          <div class="ai-chat-header-left">
            <div class="ai-chat-title" data-ref="title">Assistant</div>
            <div class="ai-chat-subtitle" data-ref="subtitle"></div>
          </div>
          <div class="ai-chat-header-actions">
            <button class="ai-chat-icon-btn" data-action="toggle-config" type="button" title="Settings" data-ref="settings-btn">${iconSettings(14)}</button>
            <button class="ai-chat-icon-btn" data-action="close-drawer" type="button" title="Close" data-ref="close-btn">${iconClose(14)}</button>
          </div>
        </div>
        <div class="ai-chat-conversation-bar">
          <div data-ref="conversation-select-anchor" style="flex:1;min-width:0"></div>
          <div class="ai-chat-conversation-actions">
            <button class="ai-chat-icon-btn" data-action="new-conversation" type="button" title="New conversation" data-ref="new-btn">${iconPlus(13)}</button>
            <button class="ai-chat-icon-btn" data-action="rename-conversation" type="button" title="Rename" data-ref="rename-btn">${iconEdit(13)}</button>
            <button class="ai-chat-icon-btn" data-action="delete-conversation" type="button" title="Delete" data-ref="delete-btn">${iconDelete(13)}</button>
          </div>
        </div>
        <div class="ai-chat-config" data-ref="config-panel">
          <div data-ref="config-content"></div>
        </div>
        <div class="ai-chat-messages" data-ref="messages"></div>
        <div class="ai-chat-composer">
          <textarea
            class="ai-chat-textarea"
            id="ai-chat-textarea"
            data-ref="textarea"
            placeholder="Ask about the selected ad account..."
          ></textarea>
          <div class="ai-chat-composer-actions">
            <div class="ai-chat-shortcut-hint" data-ref="hint">Shift+Enter for newline</div>
            <div class="ai-chat-composer-buttons" data-ref="buttons"></div>
          </div>
        </div>
      </div>
    `;

    refs = {
      shell: drawer.querySelector('.ai-chat-shell')!,
      titleEl: drawer.querySelector('[data-ref="title"]')!,
      subtitleEl: drawer.querySelector('[data-ref="subtitle"]')!,
      settingsBtn: drawer.querySelector('[data-ref="settings-btn"]')!,
      closeBtn: drawer.querySelector('[data-ref="close-btn"]')!,
      conversationSelectAnchor: drawer.querySelector('[data-ref="conversation-select-anchor"]')!,
      newBtn: drawer.querySelector('[data-ref="new-btn"]')!,
      renameBtn: drawer.querySelector('[data-ref="rename-btn"]')!,
      deleteBtn: drawer.querySelector('[data-ref="delete-btn"]')!,
      configPanel: drawer.querySelector('[data-ref="config-panel"]')!,
      configContent: drawer.querySelector('[data-ref="config-content"]')!,
      messagesEl: drawer.querySelector('[data-ref="messages"]')!,
      textareaEl: drawer.querySelector('[data-ref="textarea"]')!,
      hintEl: drawer.querySelector('[data-ref="hint"]')!,
      buttonsEl: drawer.querySelector('[data-ref="buttons"]')!,
    };

    // Wire conversation dropdown (same Dropdown component as sidebar)
    conversationDropdown = new Dropdown(refs.conversationSelectAnchor, {
      placeholder: "No conversations",
      searchable: false,
      onSelect: (value) => {
        if (value) void selectConversation(value);
      },
    });

    // Wire textarea input
    refs.textareaEl.addEventListener("input", () => {
      composerDraft = refs!.textareaEl.value;
    });

    // Wire textarea Enter
    refs.textareaEl.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        void sendMessage();
      }
    });

    // Track scroll position to decide auto-scroll behavior
    refs.messagesEl.addEventListener("scroll", () => {
      const el = refs!.messagesEl;
      shouldAutoScroll = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    });
  }

  function renderConfigPanel(): void {
    if (!refs || !getAIChatState().configOpen) return;
    refs.configContent.innerHTML = renderAuthForm(
      getAIChatState().authInfo,
      authDraft,
      apiKeyVerification,
      authFeedbackMode
    );
    mountModelDropdown();
  }

  // ── Reconcile: patch only changed DOM ──────────────────

  function reconcile(): void {
    const state = getAIChatState();
    if (!refs) return;

    const prev = prevState;
    prevState = state;

    // Drawer open/close — toggle class + adjust toast offset
    if (!prev || prev.isOpen !== state.isOpen) {
      drawer.classList.toggle("open", state.isOpen);
      document.documentElement.style.setProperty(
        "--toast-right-offset",
        state.isOpen ? "calc(min(460px, 42vw) + 16px)" : "16px"
      );
    }

    const activeConversationId = state.activeConversationId;
    const activeConversation =
      state.conversations.find((c) => c.id === activeConversationId) ?? null;
    const messages = activeConversationId ? state.messagesByConversation[activeConversationId] ?? [] : [];
    const turnState = activeConversationId ? state.turnStateByConversation[activeConversationId] : undefined;
    const canSend = Boolean(state.authInfo?.hasApiKey) && (!turnState || turnState.status === "failed" || turnState.status === "cancelled");

    // Title
    const nextTitle = activeConversation?.title || "Assistant";
    if (!prev || refs.titleEl.textContent !== nextTitle) {
      refs.titleEl.textContent = nextTitle;
    }

    // Subtitle
    const nextSubtitle = renderHeaderStatusLine(activeConversation, turnState);
    if (!prev || refs.subtitleEl.textContent !== nextSubtitle) {
      refs.subtitleEl.textContent = nextSubtitle;
    }

    // Conversation dropdown — rebuild options when conversations change
    if (!prev || prev.conversations !== state.conversations || prev.activeConversationId !== state.activeConversationId) {
      reconcileConversationSelect(state.conversations, activeConversationId);
    }

    // Rename/delete button visibility
    const hasActive = Boolean(activeConversationId);
    refs.renameBtn.style.display = hasActive ? "" : "none";
    refs.deleteBtn.style.display = hasActive ? "" : "none";

    // Config panel
    if (!prev || prev.configOpen !== state.configOpen) {
      refs.configPanel.classList.toggle("open", state.configOpen);
    }
    if (!prev || prev.configOpen !== state.configOpen || prev.authInfo !== state.authInfo) {
      if (state.configOpen) {
        renderConfigPanel();
      }
    }

    // Textarea placeholder and disabled state
    const nextPlaceholder = state.authInfo?.hasApiKey
      ? "Ask about the selected ad account..."
      : "Save an API key to begin";
    if (refs.textareaEl.placeholder !== nextPlaceholder) {
      refs.textareaEl.placeholder = nextPlaceholder;
    }
    refs.textareaEl.disabled = !canSend;

    // Composer buttons
    const prevTurnState = prev && prev.activeConversationId
      ? prev.turnStateByConversation[prev.activeConversationId]
      : undefined;
    if (!prev || turnState !== prevTurnState || canSend !== (Boolean(prev?.authInfo?.hasApiKey) && (!prevTurnState || prevTurnState.status === "failed" || prevTurnState.status === "cancelled"))) {
      reconcileComposerButtons(turnState, canSend);
    }

    // Messages viewport
    reconcileMessages(state, prev, activeConversationId, messages, turnState);
  }

  function reconcileConversationSelect(conversations: AIConversation[], activeId: string | null): void {
    if (!conversationDropdown) return;

    conversationDropdown.setOptions(
      conversations.map((c) => ({
        value: c.id,
        label: c.title,
        sublabel: formatRelativeTime(c.updatedAt),
      }))
    );
    conversationDropdown.setValue(activeId);
  }

  function reconcileComposerButtons(turnState: { status: string } | undefined, canSend: boolean): void {
    if (!refs) return;
    const isActive = turnState && (turnState.status === "streaming" || turnState.status === "awaiting-approval");

    let html = "";
    if (isActive) {
      html += `<button class="header-btn" data-action="cancel-turn" type="button">Cancel</button>`;
    }
    html += `<button class="ai-chat-send-btn" data-action="send-message" type="button" title="Send message" ${canSend ? "" : "disabled"}>${iconSend(15)}</button>`;
    refs.buttonsEl.innerHTML = html;
  }

  function reconcileMessages(
    state: AIChatState,
    prev: AIChatState | null,
    activeConversationId: string | null,
    messages: AIChatMessage[],
    turnState: { status: string; errorMessage?: string } | undefined
  ): void {
    if (!refs) return;
    const el = refs.messagesEl;

    // Switched conversation or no conversation — full viewport swap
    if (!prev || prev.activeConversationId !== state.activeConversationId || prev.loadingConversationId !== state.loadingConversationId) {
      renderedMessageIds.clear();
      shouldAutoScroll = true;

      if (!activeConversationId) {
        el.innerHTML = renderEmptyNoConversation();
        return;
      }
      if (state.loadingConversationId === activeConversationId) {
        el.innerHTML = `<div class="ai-chat-empty-state"><div class="ai-chat-empty-copy">Loading conversation...</div></div>`;
        return;
      }
      if (messages.length === 0) {
        el.innerHTML = renderEmptyConversation();
        return;
      }

      // Render all messages fresh
      el.innerHTML = "";
      for (const msg of messages) {
        appendMessageElement(el, msg);
        renderedMessageIds.add(msg.id);
      }
      appendErrorBanner(el, turnState);
      el.scrollTop = el.scrollHeight;
      return;
    }

    // Same conversation — incremental update
    const prevMessages = prev.activeConversationId
      ? prev.messagesByConversation[prev.activeConversationId] ?? []
      : [];

    // Clear empty state if first message arrived
    if (prevMessages.length === 0 && messages.length > 0) {
      el.innerHTML = "";
      renderedMessageIds.clear();
    }

    // Show empty state if messages went to 0 (conversation cleared/loaded empty)
    if (messages.length === 0 && prevMessages.length > 0) {
      el.innerHTML = renderEmptyConversation();
      renderedMessageIds.clear();
      return;
    }

    // Append new messages, update existing streaming ones
    for (const msg of messages) {
      if (!renderedMessageIds.has(msg.id)) {
        // Remove error banner before appending
        const existingBanner = el.querySelector(".ai-chat-error-banner");
        if (existingBanner) existingBanner.remove();

        appendMessageElement(el, msg);
        renderedMessageIds.add(msg.id);
      } else {
        // Update in-place for streaming text messages
        updateMessageElement(el, msg);
      }
    }

    // Update or add error banner
    const existingBanner = el.querySelector(".ai-chat-error-banner");
    if (turnState?.status === "failed" && turnState.errorMessage) {
      if (existingBanner) {
        existingBanner.textContent = turnState.errorMessage;
      } else {
        const bannerDiv = document.createElement("div");
        bannerDiv.className = "ai-chat-error-banner";
        bannerDiv.textContent = turnState.errorMessage;
        el.appendChild(bannerDiv);
      }
    } else if (existingBanner) {
      existingBanner.remove();
    }

    // Auto-scroll during streaming
    if (shouldAutoScroll && turnState?.status === "streaming") {
      el.scrollTop = el.scrollHeight;
    }
  }

  function appendMessageElement(container: HTMLElement, msg: AIChatMessage): void {
    if (msg.kind === "text" && (msg.role === "user" || msg.role === "assistant")) {
      const row = document.createElement("div");
      row.className = `ai-chat-message-row ${msg.role}`;
      row.dataset.messageId = msg.id;
      const bubble = document.createElement("div");
      bubble.className = `ai-chat-message-bubble ${msg.role}`;
      bubble.innerHTML = renderMultilineText(msg.text || "");
      row.appendChild(bubble);
      container.appendChild(row);
      return;
    }

    // Tool card
    const details = document.createElement("details");
    details.className = `ai-chat-tool-card ${msg.kind} ${msg.status}`;
    details.dataset.messageId = msg.id;
    if (msg.kind === "approval") {
      details.open = true;
    }

    const payload = serializePayload(msg.jsonPayload);
    const approvalId =
      msg.kind === "approval" && payload && typeof payload === "object" && "approvalId" in payload
        ? String((payload as Record<string, unknown>).approvalId)
        : "";

    const title = toolCardTitle(msg);
    const hasBody = msg.text || payload || (msg.kind === "approval" && msg.status === "pending");

    details.innerHTML = `
      <summary>
        <span>${escapeHtml(title)}</span>
        <span class="ai-chat-tool-status">${escapeHtml(msg.status)}</span>
      </summary>
      ${hasBody ? `<div class="ai-chat-tool-body">
        ${msg.text ? `<div class="ai-chat-tool-copy">${renderMultilineText(msg.text)}</div>` : ""}
        ${payload ? `<pre class="ai-chat-tool-payload">${escapeHtml(truncatePayload(JSON.stringify(payload, null, 2)))}</pre>` : ""}
        ${msg.kind === "approval" && msg.status === "pending" ? `
          <div class="ai-chat-approval-actions">
            <button class="header-btn" data-action="approve" data-conversation-id="${escapeHtml(msg.conversationId)}" data-approval-id="${escapeHtml(approvalId)}" type="button">Approve</button>
            <button class="header-btn" data-action="deny" data-conversation-id="${escapeHtml(msg.conversationId)}" data-approval-id="${escapeHtml(approvalId)}" type="button">Deny</button>
          </div>
        ` : ""}
      </div>` : ""}
    `;
    container.appendChild(details);
  }

  function updateMessageElement(container: HTMLElement, msg: AIChatMessage): void {
    const el = container.querySelector(`[data-message-id="${CSS.escape(msg.id)}"]`);
    if (!el) return;

    if (msg.kind === "text" && msg.role === "assistant") {
      const bubble = el.querySelector(".ai-chat-message-bubble");
      if (bubble) {
        bubble.innerHTML = renderMultilineText(msg.text || "");
      }
    }
  }

  function appendErrorBanner(container: HTMLElement, turnState: { status: string; errorMessage?: string } | undefined): void {
    if (turnState?.status === "failed" && turnState.errorMessage) {
      const div = document.createElement("div");
      div.className = "ai-chat-error-banner";
      div.textContent = turnState.errorMessage;
      container.appendChild(div);
    }
  }

  function renderEmptyNoConversation(): string {
    return `
      <div class="ai-chat-empty-state">
        <div class="ai-chat-empty-title">No active conversation</div>
        <div class="ai-chat-empty-copy">Create a conversation or send a message to start.</div>
      </div>
    `;
  }

  function renderEmptyConversation(): string {
    return `
      <div class="ai-chat-empty-state">
        <div class="ai-chat-empty-title">Start with a grounded question</div>
        <div class="ai-chat-empty-copy">Ask about campaigns, insights, audiences, creatives, or request an approved change.</div>
        <div class="ai-chat-suggestion-chips">
          ${SUGGESTION_CHIPS.map((chip) => `<button class="ai-chat-chip" data-action="use-chip" type="button">${escapeHtml(chip)}</button>`).join("")}
        </div>
      </div>
    `;
  }

  /** (Re-)create the model Dropdown after config innerHTML is set */
  function mountModelDropdown(): void {
    if (modelDropdown) {
      modelDropdown.destroy();
      modelDropdown = null;
    }

    if (!refs) return;
    const anchor = refs.configContent.querySelector<HTMLDivElement>('[data-ref="model-selector-anchor"]');
    if (!anchor) return;

    const authInfo = getAIChatState().authInfo;
    const isOAuth = authInfo?.authType === "oauth";
    const availableModels = isOAuth
      ? oauthModelOptions
      : mergeAIAuthDiscoveredModels(apiKeyVerification.models, authDraft.model);
    const opts = buildModelDropdownOptions(availableModels);

    modelDropdown = new Dropdown(anchor, {
      placeholder: getModelDropdownPlaceholder({
        authInfo,
        verificationState: apiKeyVerification,
        currentModel: authDraft.model,
      }),
      searchable: opts.length > 5,
      onSelect: (value) => {
        if (value !== null) {
          authDraft.model = value;
        }
      },
    });
    modelDropdown.setOptions(opts);
    modelDropdown.setValue(authDraft.model || null);
  }

  function resetApiKeyVerification(): void {
    apiKeyVerification = createEmptyApiKeyVerificationState();
  }

  function applyAuthPreset(presetId: AIAuthProviderPresetId): void {
    authDraft.presetId = presetId;
    const defaults = resolveAIAuthProviderDefaults(presetId, authDraft);
    authDraft.providerName = defaults.providerName;
    authDraft.baseUrl = defaults.baseUrl;
    resetApiKeyVerification();
    authFeedbackMode = "none";
    renderConfigPanel();
  }

  function setAuthApiKeyMode(nextMode: AIAuthApiKeyMode): void {
    authDraft.apiKeyMode = nextMode;
    if (nextMode === "keep") {
      authDraft.apiKey = "";
    }
    resetApiKeyVerification();
    authFeedbackMode = "none";
    renderConfigPanel();
  }

  // ── Event delegation ───────────────────────────────────

  drawer.addEventListener("click", (event) => {
    const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-action]");
    if (!target) return;

    const action = target.dataset.action;
    if (action === "use-chip") {
      composerDraft = target.textContent?.trim() || "";
      if (refs) refs.textareaEl.value = composerDraft;
      refs?.textareaEl.focus();
      return;
    }

    void handleAction(action || "", target);
  });

  drawer.addEventListener("input", (event) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;

    // Skip textarea — handled directly
    if (target.id === "ai-chat-textarea") return;

    if (!(target instanceof HTMLInputElement)) return;
    if (target.name === "providerName") authDraft.providerName = target.value;
    if (target.name === "baseUrl") authDraft.baseUrl = target.value;
    if (target.name === "model") authDraft.model = target.value;
    if (target.name === "apiKey") authDraft.apiKey = target.value;

    if (
      getAIChatState().configOpen &&
      (target.name === "providerName" || target.name === "baseUrl" || target.name === "apiKey")
    ) {
      resetApiKeyVerification();
    }
  });

  drawer.addEventListener("change", (event) => {
    const target = event.target as HTMLElement | null;
    if (!target || !(target instanceof HTMLInputElement)) return;
    if (!getAIChatState().configOpen || authFeedbackMode === "none") return;
    if (!["providerName", "baseUrl", "model", "apiKey"].includes(target.name)) return;
    renderConfigPanel();
  });

  drawer.addEventListener("keydown", (event) => {
    const target = event.target as HTMLElement | null;
    if (
      event.key === "Enter" &&
      target instanceof HTMLInputElement &&
      target.name === "model" &&
      getAIChatState().configOpen &&
      getAIChatState().authInfo?.authType !== "oauth"
    ) {
      event.preventDefault();
      void saveAuth();
    }
  });

  // ── Subscribe ──────────────────────────────────────────

  const unsubscribe = subscribeAIChatState(() => {
    if (!didMount) {
      mount();
    }
    reconcile();
  });
  void unsubscribe;

  options.rpc.addMessageListener("aiChatEvent", (event) => {
    void applyEvent(event);
  });

  // ── Action handlers (business logic — unchanged) ──────

  async function handleAction(action: string, target: HTMLElement): Promise<void> {
    switch (action) {
      case "close-drawer":
        close();
        return;
      case "toggle-config": {
        const willOpen = !getAIChatState().configOpen;
        setAIChatConfigOpen(willOpen);
        if (willOpen && getAIChatState().authInfo?.authType === "oauth") {
          void fetchOAuthModels();
        }
        return;
      }
      case "select-preset":
        applyAuthPreset((target.dataset.preset as AIAuthProviderPresetId) || "openai");
        return;
      case "select-api-key-mode":
        setAuthApiKeyMode((target.dataset.mode as AIAuthApiKeyMode) || "keep");
        return;
      case "new-conversation":
        await createConversation();
        return;
      case "rename-conversation":
        renameConversation(getAIChatState().activeConversationId || "");
        return;
      case "delete-conversation":
        deleteConversation(getAIChatState().activeConversationId || "");
        return;
      case "rebind-conversation":
        rebindConversation();
        return;
      case "save-auth":
        await saveAuth();
        return;
      case "verify-auth":
        await verifyAuth();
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
    }
  }

  function open(): void {
    setAIChatDrawerOpen(true);
  }

  function close(): void {
    setAIChatDrawerOpen(false);
  }

  function toggle(): void {
    if (!didBoot) {
      void boot();
    }
    setAIChatDrawerOpen(!getAIChatState().isOpen);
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
    const authInfo = getAIChatState().authInfo;
    const resolvedProvider = resolveAIAuthProviderDefaults(authDraft.presetId, authDraft);
    const validation = validateAIAuthSetup({
      providerName: resolvedProvider.providerName,
      baseUrl: resolvedProvider.baseUrl,
      model: authDraft.model,
      apiKey: authDraft.apiKey,
      allowStoredApiKeyFallback: canReuseStoredApiKey(authInfo, authDraft),
      requireModel: true,
    });

    if (!validation.valid) {
      authFeedbackMode = "save";
      renderConfigPanel();
      return;
    }

    try {
      const nextAuthInfo = await options.rpc.request.aiSaveApiKey({
        providerName: validation.resolvedProviderName,
        baseUrl: validation.normalizedBaseUrl,
        model: authDraft.model.trim(),
        apiKey: authDraft.apiKey.trim(),
      });
      setAIChatAuthInfo(nextAuthInfo);
      syncAuthDraft(nextAuthInfo);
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
        void fetchOAuthModels();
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

  async function verifyAuth(): Promise<void> {
    const authInfo = getAIChatState().authInfo;
    const resolvedProvider = resolveAIAuthProviderDefaults(authDraft.presetId, authDraft);
    const validation = validateAIAuthSetup({
      providerName: resolvedProvider.providerName,
      baseUrl: resolvedProvider.baseUrl,
      apiKey: authDraft.apiKey,
      model: authDraft.model,
      allowStoredApiKeyFallback: canReuseStoredApiKey(authInfo, authDraft),
      requireModel: false,
    });

    if (!validation.valid) {
      authFeedbackMode = "verify";
      resetApiKeyVerification();
      renderConfigPanel();
      return;
    }

    authFeedbackMode = "none";
    apiKeyVerification = {
      status: "verifying",
      message: "Verifying connection...",
      models: [],
    };
    renderConfigPanel();

    try {
      const result = await options.rpc.request.aiVerifyApiKeyConfig({
        providerName: validation.resolvedProviderName,
        baseUrl: validation.normalizedBaseUrl,
        apiKey: authDraft.apiKey.trim() || undefined,
      });

      authDraft.providerName = result.providerName;
      authDraft.baseUrl = result.baseUrl;
      apiKeyVerification = {
        status: result.success ? "success" : "error",
        message: result.message,
        models: result.models,
      };
    } catch (error) {
      apiKeyVerification = {
        status: "error",
        message: getErrorMessage(error),
        models: [],
      };
    }

    renderConfigPanel();
  }

  async function fetchOAuthModels(): Promise<void> {
    const requestId = ++latestModelFetchRequestId;
    const authInfo = getAIChatState().authInfo;
    if (authInfo?.authType !== "oauth") {
      return;
    }

    oauthModelOptionsStatus = "loading";
    renderConfigPanel();

    try {
      const models = await options.rpc.request.aiListModels({
        authType: "oauth",
      });
      if (requestId !== latestModelFetchRequestId) return;
      oauthModelOptions = models;
      oauthModelOptionsStatus = "loaded";
    } catch {
      if (requestId !== latestModelFetchRequestId) return;
      oauthModelOptions = [];
      oauthModelOptionsStatus = "failed";
    }

    renderConfigPanel();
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
      if (refs) refs.textareaEl.value = "";
      shouldAutoScroll = true;
      upsertAIChatConversation(result.conversation);
      setAIChatActiveConversation(result.conversation.id);
      appendAIChatMessage(result.conversation.id, result.userMessage);
      setAIChatTurnState(result.conversation.id, {
        turnId: result.turnId,
        status: "streaming",
      });
      open();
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

  // Initial mount + render
  mount();
  reconcile();

  return {
    boot,
    toggle,
    open,
    close,
  };
}

// ── Rendering helpers (pure functions) ───────────────────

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

/** Returns a placeholder div that will be hydrated into a Dropdown after innerHTML */
function renderModelSelectorAnchor(): string {
  return `<div data-ref="model-selector-anchor"></div>`;
}

function buildModelDropdownOptions(models: AIModelInfo[]): DropdownOption[] {
  return models.map((model) => ({
    value: model.id,
    label: model.name,
    sublabel: model.provider,
  }));
}

function getModelDropdownPlaceholder(params: {
  authInfo: AIAuthInfo | null;
  verificationState: ApiKeyVerificationState;
  currentModel: string;
}): string {
  if (params.authInfo?.authType === "oauth") {
    if (oauthModelOptionsStatus === "loading" && !params.currentModel) {
      return "Loading models...";
    }

    if (oauthModelOptionsStatus === "failed" && !params.currentModel) {
      return "Unable to load models";
    }

    if (oauthModelOptionsStatus === "loaded" && oauthModelOptions.length === 0 && !params.currentModel) {
      return "No models available";
    }

    return "Select model";
  }

  if (params.verificationState.status === "verifying" && !params.currentModel) {
    return "Loading models...";
  }

  return "Select model";
}

function canReuseStoredApiKey(authInfo: AIAuthInfo | null, authDraft: AuthDraft): boolean {
  const hasStoredApiKey = Boolean(authInfo?.hasApiKey);
  return hasStoredApiKey && !requiresAIAuthApiKeyInput(hasStoredApiKey, authDraft.apiKeyMode);
}

function getAuthFormErrors(
  authInfo: AIAuthInfo | null,
  authDraft: AuthDraft,
  authFeedbackMode: AuthFeedbackMode
): AIAuthFieldErrors {
  if (authFeedbackMode === "none") {
    return {};
  }

  const resolvedProvider = resolveAIAuthProviderDefaults(authDraft.presetId, authDraft);
  return validateAIAuthSetup({
    providerName: resolvedProvider.providerName,
    baseUrl: resolvedProvider.baseUrl,
    model: authDraft.model,
    apiKey: authDraft.apiKey,
    allowStoredApiKeyFallback: canReuseStoredApiKey(authInfo, authDraft),
    requireModel: authFeedbackMode === "save",
  }).errors;
}

function renderFieldError(error: string | undefined): string {
  return error ? `<div class="ai-chat-field-message error">${escapeHtml(error)}</div>` : "";
}

function renderFieldHint(message: string, tone: "default" | "success" | "warning" = "default"): string {
  return `<div class="ai-chat-field-message ${tone}">${escapeHtml(message)}</div>`;
}

function renderPresetButtons(currentPreset: AIAuthProviderPresetId): string {
  return `
    <div class="ai-chat-choice-row">
      ${(["openai", "custom"] as const).map((presetId) => `
        <button
          class="ai-chat-choice-btn ${currentPreset === presetId ? "selected" : ""}"
          data-action="select-preset"
          data-preset="${presetId}"
          type="button"
        >${getAIAuthPresetLabel(presetId)}</button>
      `).join("")}
    </div>
  `;
}

function renderApiKeyModeButtons(currentMode: AIAuthApiKeyMode): string {
  return `
    <div class="ai-chat-choice-row">
      <button
        class="ai-chat-choice-btn ${currentMode === "keep" ? "selected" : ""}"
        data-action="select-api-key-mode"
        data-mode="keep"
        type="button"
      >Keep current key</button>
      <button
        class="ai-chat-choice-btn ${currentMode === "replace" ? "selected" : ""}"
        data-action="select-api-key-mode"
        data-mode="replace"
        type="button"
      >Replace key</button>
    </div>
  `;
}

function renderVerificationMessage(verificationState: ApiKeyVerificationState): string {
  if (!verificationState.message) return "";

  const toneClass =
    verificationState.status === "success"
      ? "success"
      : verificationState.status === "error"
        ? "error"
        : "warning";

  return `<div class="ai-chat-config-note ${toneClass}">${escapeHtml(verificationState.message)}</div>`;
}

function renderAuthForm(
  authInfo: AIAuthInfo | null,
  authDraft: AuthDraft,
  verificationState: ApiKeyVerificationState,
  authFeedbackMode: AuthFeedbackMode
): string {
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
          ${renderModelSelectorAnchor()}
          ${
            oauthModelOptionsStatus === "failed"
              ? renderFieldHint("Model discovery failed. Retry or keep the current model.", "warning")
              : ""
          }
        </label>
        <div class="ai-chat-config-actions">
          <button class="header-btn" data-action="save-oauth-model" type="button">Save Model</button>
          <button class="header-btn" data-action="start-oauth" type="button">Re-login</button>
          <button class="header-btn" data-action="clear-auth" type="button">Logout</button>
        </div>
      </div>
    `;
  }

  const hasStoredApiKey = Boolean(authInfo?.hasApiKey);
  const errors = getAuthFormErrors(authInfo, authDraft, authFeedbackMode);
  const requiresApiKeyInput = requiresAIAuthApiKeyInput(hasStoredApiKey, authDraft.apiKeyMode);
  const modelEntryMode = resolveAIAuthModelEntryMode(verificationState.models);
  const modelHint = (() => {
    if (verificationState.status === "success" && verificationState.models.length > 0) {
      return renderFieldHint("Verified models returned for this provider.", "success");
    }
    if (verificationState.status === "success") {
      return renderFieldHint("Connection verified. Enter the model ID manually.", "warning");
    }
    if (verificationState.status === "error") {
      return renderFieldHint("Model discovery failed. You can still enter a model ID manually.", "warning");
    }
    return renderFieldHint("Verify to load models, or enter a model ID manually.");
  })();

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
      <label class="ai-chat-field">
        <span>Provider</span>
        ${renderPresetButtons(authDraft.presetId)}
        ${renderFieldHint("OpenAI uses the built-in defaults. Switch to Custom to edit provider metadata.")}
      </label>
      ${
        authDraft.presetId === "custom"
          ? `
            <div class="ai-chat-config-grid">
              <label class="ai-chat-field">
                <span>Provider Name</span>
                <input class="form-input" name="providerName" value="${escapeHtml(authDraft.providerName)}" placeholder="OpenAI-compatible" />
                ${renderFieldError(errors.providerName)}
              </label>
              <label class="ai-chat-field">
                <span>Base URL</span>
                <input class="form-input" name="baseUrl" value="${escapeHtml(authDraft.baseUrl)}" placeholder="https://api.example.com/v1" />
                ${renderFieldError(errors.baseUrl)}
              </label>
            </div>
          `
          : `
            <div class="ai-chat-config-readonly-grid">
              <div class="ai-chat-config-readonly-cell">
                <span>Provider Name</span>
                <strong>${escapeHtml(DEFAULT_OPENAI_PROVIDER_NAME)}</strong>
              </div>
              <div class="ai-chat-config-readonly-cell">
                <span>Base URL</span>
                <strong>${escapeHtml(DEFAULT_OPENAI_BASE_URL)}</strong>
              </div>
            </div>
          `
      }
      <label class="ai-chat-field">
        <span>API Key</span>
        ${
          hasStoredApiKey
            ? `
              ${renderApiKeyModeButtons(authDraft.apiKeyMode)}
              ${
                requiresApiKeyInput
                  ? renderFieldHint("Enter a new key to replace the saved one.")
                  : renderFieldHint("The saved key will be reused for Verify and Save.", "success")
              }
            `
            : ""
        }
        ${
          requiresApiKeyInput
            ? `
              <input class="form-input" type="password" name="apiKey" value="${escapeHtml(authDraft.apiKey)}" placeholder="sk-..." />
              ${renderFieldError(errors.apiKey)}
            `
            : ""
        }
      </label>
      ${renderVerificationMessage(verificationState)}
      <label class="ai-chat-field">
        <span>Model</span>
        ${
          modelEntryMode === "dropdown"
            ? renderModelSelectorAnchor()
            : `<input class="form-input" name="model" value="${escapeHtml(authDraft.model)}" placeholder="gpt-4o-mini" />`
        }
        ${renderFieldError(errors.model)}
        ${modelHint}
      </label>
      <div class="ai-chat-config-actions">
        <button class="header-btn" data-action="verify-auth" type="button" ${verificationState.status === "verifying" ? "disabled" : ""}>
          ${verificationState.status === "verifying" ? "Verifying..." : "Verify"}
        </button>
        <button class="header-btn" data-action="save-auth" type="button">Save</button>
        ${authInfo?.hasApiKey ? `<button class="header-btn" data-action="clear-auth" type="button">Clear</button>` : ""}
      </div>
    </div>
  `;
}

function toolCardTitle(message: AIChatMessage): string {
  const payload = message.jsonPayload as Record<string, unknown> | null;
  const toolName = payload?.toolName
    ? String(payload.toolName).replaceAll("_", " ")
    : null;

  if (message.kind === "tool_call") return toolName ?? "Tool Call";
  if (message.kind === "tool_result") return toolName ? `${toolName} result` : "Tool Result";
  if (message.kind === "approval") return toolName ? `Approve: ${toolName}` : "Approval Required";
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
