import type { CommandRequest, CommandResult } from "../../shared/types";
import { renderResult } from "../components/result-panel";
import { renderDataTable } from "../components/data-table";
import { getData, isSuccess, getErrorMessage } from "../components/result-normalizers";
import { isStandardEnvelope } from "../components/result-normalizers";
import { getSelectedIgUserId, isPowerUserMode } from "../state/account-context";

export type PanelExecuteFn = (request: CommandRequest) => Promise<CommandResult>;

// ── Tab definitions ──────────────────────────────────────

const TABS = [
  { id: "ig", label: "IG Conversations" },
  { id: "messenger", label: "Messenger" },
  { id: "auto-reply", label: "Auto-Reply" },
] as const;

type TabId = (typeof TABS)[number]["id"];

// ── Main render ──────────────────────────────────────────

export function renderInboxPanel(
  container: HTMLElement,
  executeFn: PanelExecuteFn
): void {
  const powerUser = isPowerUserMode();
  const visibleTabs = powerUser ? TABS : TABS.filter((tab) => tab.id !== "auto-reply");
  let activeTab: TabId = "ig";

  // Root structure
  const panel = document.createElement("div");
  panel.className = "panel";

  const title = document.createElement("h2");
  title.className = "panel-title";
  title.textContent = "Inbox";
  panel.appendChild(title);

  const tabBar = document.createElement("div");
  tabBar.className = "subcmd-tabs";
  panel.appendChild(tabBar);

  const contentArea = document.createElement("div");
  panel.appendChild(contentArea);

  const resultArea = document.createElement("div");
  resultArea.className = "result-section";
  panel.appendChild(resultArea);

  container.innerHTML = "";
  container.appendChild(panel);

  // ── Tab rendering ────────────────────────────────────

  function renderTabs(): void {
    tabBar.innerHTML = "";
    for (const tab of visibleTabs) {
      const btn = document.createElement("button");
      btn.className = `subcmd-tab${activeTab === tab.id ? " active" : ""}`;
      btn.textContent = tab.label;
      btn.addEventListener("click", () => {
        if (activeTab === tab.id) return;
        activeTab = tab.id;
        renderTabs();
        renderContent();
      });
      tabBar.appendChild(btn);
    }
  }

  function renderContent(): void {
    contentArea.innerHTML = "";
    resultArea.innerHTML = "";

    switch (activeTab) {
      case "ig":
        renderIgTab();
        break;
      case "messenger":
        renderMessengerTab();
        break;
      case "auto-reply":
        renderAutoReplyTab();
        break;
    }
  }

  // ── IG Conversations tab ───────────────────────────────

  function renderIgTab(): void {
    const igUserId = getSelectedIgUserId();

    if (!igUserId) {
      const msg = document.createElement("div");
      msg.className = "text-muted mt-md";
      msg.innerHTML = `No Instagram account selected. Select one in the sidebar account picker.`;
      contentArea.appendChild(msg);
      return;
    }

    const loadingEl = document.createElement("div");
    loadingEl.className = "flex items-center gap-sm mt-sm";
    loadingEl.innerHTML = `<div class="spinner"></div><span class="text-muted">Loading conversations...</span>`;
    contentArea.appendChild(loadingEl);

    executeFn({
      commandPath: ["ig", "conversations", "list"],
      flags: { "ig-user-id": igUserId },
      globalFlags: { output: "json" },
    }).then((result) => {
      loadingEl.remove();

      if (!isSuccess(result)) {
        renderInlineError(contentArea, result);
        return;
      }

      const rows = getData(result);

      if (!Array.isArray(rows) || rows.length === 0) {
        renderResult(resultArea, result);
        return;
      }

      const listEl = document.createElement("div");
      listEl.className = "mt-md";
      contentArea.appendChild(listEl);

      for (const conv of rows) {
        const card = createConversationCard(conv, (recipientId) => {
          showIgReplyForm(listEl, igUserId, recipientId);
        });
        listEl.appendChild(card);
      }
    });
  }

  function showIgReplyForm(parent: HTMLElement, igUserId: string, recipientId: string): void {
    // Remove any existing reply forms
    parent.querySelectorAll(".inbox-reply-form").forEach((el) => el.remove());

    const form = document.createElement("div");
    form.className = "inbox-reply-form mt-sm";
    form.style.cssText = "padding: 12px; border: 1px solid var(--border); border-radius: 8px; margin-bottom: 12px;";

    const label = document.createElement("div");
    label.className = "text-muted text-sm mb-xs";
    label.textContent = `Reply to ${recipientId}`;
    form.appendChild(label);

    const textarea = document.createElement("textarea");
    textarea.className = "form-input";
    textarea.placeholder = "Type your message...";
    textarea.rows = 3;
    textarea.style.cssText = "width: 100%; resize: vertical;";
    form.appendChild(textarea);

    const actions = document.createElement("div");
    actions.className = "flex gap-sm mt-sm";

    const sendBtn = document.createElement("button");
    sendBtn.className = "btn btn-primary";
    sendBtn.textContent = "Send";
    sendBtn.addEventListener("click", async () => {
      const message = textarea.value.trim();
      if (!message) return;
      sendBtn.disabled = true;
      sendBtn.textContent = "Sending...";
      const result = await executeFn({
        commandPath: ["ig", "conversations", "reply"],
        flags: { "ig-user-id": igUserId, "recipient-id": recipientId, message },
        globalFlags: { output: "json" },
      });
      resultArea.innerHTML = "";
      if (!isSuccess(result)) {
        renderInlineError(resultArea, result);
      } else {
        renderResult(resultArea, result);
      }
      form.remove();
    });

    const cancelBtn = document.createElement("button");
    cancelBtn.className = "btn btn-secondary";
    cancelBtn.textContent = "Cancel";
    cancelBtn.addEventListener("click", () => form.remove());

    actions.appendChild(sendBtn);
    actions.appendChild(cancelBtn);
    form.appendChild(actions);
    parent.appendChild(form);
    textarea.focus();
  }

  // ── Messenger tab ──────────────────────────────────────

  function renderMessengerTab(): void {
    const wrapper = document.createElement("div");
    wrapper.className = "mt-md";
    contentArea.appendChild(wrapper);

    const pageIdRow = document.createElement("div");
    pageIdRow.className = "flex gap-sm items-end";

    const pageIdInput = document.createElement("input");
    pageIdInput.className = "form-input";
    pageIdInput.placeholder = "Facebook Page ID";
    pageIdInput.style.cssText = "flex: 1;";
    pageIdRow.appendChild(pageIdInput);

    const loadBtn = document.createElement("button");
    loadBtn.className = "btn btn-primary";
    loadBtn.textContent = "Load";
    loadBtn.addEventListener("click", () => {
      const pageId = pageIdInput.value.trim();
      if (!pageId) return;
      loadMessengerConversations(wrapper, pageId);
    });
    pageIdRow.appendChild(loadBtn);

    wrapper.appendChild(pageIdRow);
  }

  function loadMessengerConversations(parent: HTMLElement, pageId: string): void {
    // Remove previous results
    parent.querySelectorAll(".inbox-conversations-list, .inbox-reply-form").forEach((el) => el.remove());
    resultArea.innerHTML = "";

    const loadingEl = document.createElement("div");
    loadingEl.className = "flex items-center gap-sm mt-sm";
    loadingEl.innerHTML = `<div class="spinner"></div><span class="text-muted">Loading conversations...</span>`;
    parent.appendChild(loadingEl);

    executeFn({
      commandPath: ["msgr", "conversations", "list"],
      flags: { "page-id": pageId },
      globalFlags: { output: "json" },
    }).then((result) => {
      loadingEl.remove();

      if (!isSuccess(result)) {
        renderInlineError(parent, result);
        return;
      }

      const rows = getData(result);

      if (!Array.isArray(rows) || rows.length === 0) {
        renderResult(resultArea, result);
        return;
      }

      const listEl = document.createElement("div");
      listEl.className = "inbox-conversations-list mt-md";
      parent.appendChild(listEl);

      for (const conv of rows) {
        const card = createConversationCard(conv, (recipientId) => {
          showMessengerReplyForm(listEl, recipientId);
        });
        listEl.appendChild(card);
      }
    });
  }

  function showMessengerReplyForm(parent: HTMLElement, recipientId: string): void {
    parent.querySelectorAll(".inbox-reply-form").forEach((el) => el.remove());

    const form = document.createElement("div");
    form.className = "inbox-reply-form mt-sm";
    form.style.cssText = "padding: 12px; border: 1px solid var(--border); border-radius: 8px; margin-bottom: 12px;";

    const label = document.createElement("div");
    label.className = "text-muted text-sm mb-xs";
    label.textContent = `Reply to ${recipientId}`;
    form.appendChild(label);

    const textarea = document.createElement("textarea");
    textarea.className = "form-input";
    textarea.placeholder = "Type your message...";
    textarea.rows = 3;
    textarea.style.cssText = "width: 100%; resize: vertical;";
    form.appendChild(textarea);

    const actions = document.createElement("div");
    actions.className = "flex gap-sm mt-sm";

    const sendBtn = document.createElement("button");
    sendBtn.className = "btn btn-primary";
    sendBtn.textContent = "Send";
    sendBtn.addEventListener("click", async () => {
      const message = textarea.value.trim();
      if (!message) return;
      sendBtn.disabled = true;
      sendBtn.textContent = "Sending...";
      const result = await executeFn({
        commandPath: ["msgr", "conversations", "reply"],
        flags: { "recipient-id": recipientId, message },
        globalFlags: { output: "json" },
      });
      resultArea.innerHTML = "";
      if (!isSuccess(result)) {
        renderInlineError(resultArea, result);
      } else {
        renderResult(resultArea, result);
      }
      form.remove();
    });

    const cancelBtn = document.createElement("button");
    cancelBtn.className = "btn btn-secondary";
    cancelBtn.textContent = "Cancel";
    cancelBtn.addEventListener("click", () => form.remove());

    actions.appendChild(sendBtn);
    actions.appendChild(cancelBtn);
    form.appendChild(actions);
    parent.appendChild(form);
    textarea.focus();
  }

  // ── Auto-Reply tab (power-user only) ───────────────────

  function renderAutoReplyTab(): void {
    const form = document.createElement("div");
    form.className = "mt-md";
    form.style.cssText = "display: flex; flex-direction: column; gap: 12px; max-width: 480px;";

    const pageIdInput = document.createElement("input");
    pageIdInput.className = "form-input";
    pageIdInput.placeholder = "Facebook Page ID";
    form.appendChild(labeled("Page ID", pageIdInput, true));

    const messageArea = document.createElement("textarea");
    messageArea.className = "form-input";
    messageArea.placeholder = "Greeting message text...";
    messageArea.rows = 4;
    messageArea.style.cssText = "resize: vertical;";
    form.appendChild(labeled("Message", messageArea, true));

    const localeInput = document.createElement("input");
    localeInput.className = "form-input";
    localeInput.placeholder = "e.g. en_US (optional)";
    form.appendChild(labeled("Locale", localeInput));

    const submitBtn = document.createElement("button");
    submitBtn.className = "btn btn-primary";
    submitBtn.textContent = "Set Auto-Reply";
    submitBtn.addEventListener("click", async () => {
      const pageId = pageIdInput.value.trim();
      const message = messageArea.value.trim();
      if (!pageId || !message) return;
      submitBtn.disabled = true;
      submitBtn.textContent = "Setting...";
      const locale = localeInput.value.trim();
      const result = await executeFn({
        commandPath: ["msgr", "auto-reply", "set"],
        flags: {
          "page-id": pageId,
          message,
          ...(locale ? { locale } : {}),
        },
        globalFlags: { output: "json" },
      });
      submitBtn.disabled = false;
      submitBtn.textContent = "Set Auto-Reply";
      resultArea.innerHTML = "";
      if (!isSuccess(result)) {
        renderInlineError(resultArea, result);
      } else {
        renderResult(resultArea, result);
      }
    });
    form.appendChild(submitBtn);

    contentArea.appendChild(form);
  }

  // ── Helpers ────────────────────────────────────────────

  function createConversationCard(
    conv: Record<string, unknown>,
    onReply: (recipientId: string) => void
  ): HTMLElement {
    const card = document.createElement("div");
    card.className = "inbox-conversation-card";
    card.style.cssText = "padding: 12px; border: 1px solid var(--border); border-radius: 8px; margin-bottom: 8px; cursor: pointer; transition: background 0.15s;";
    card.addEventListener("mouseenter", () => { card.style.background = "var(--bg-hover, rgba(0,0,0,0.03))"; });
    card.addEventListener("mouseleave", () => { card.style.background = ""; });

    const participant = (conv.participants as string) || (conv.name as string) || (conv.id as string) || "Unknown";
    const snippet = (conv.snippet as string) || (conv.message as string) || "";
    const timestamp = (conv.updated_time as string) || (conv.timestamp as string) || "";
    const recipientId = (conv.recipient_id as string) || (conv.id as string) || "";

    const nameEl = document.createElement("div");
    nameEl.style.cssText = "font-weight: 600; margin-bottom: 4px;";
    nameEl.textContent = String(participant);
    card.appendChild(nameEl);

    if (snippet) {
      const snippetEl = document.createElement("div");
      snippetEl.className = "text-muted text-sm";
      snippetEl.textContent = snippet.length > 120 ? snippet.slice(0, 117) + "..." : snippet;
      card.appendChild(snippetEl);
    }

    if (timestamp) {
      const timeEl = document.createElement("div");
      timeEl.className = "text-muted text-xs";
      timeEl.style.marginTop = "4px";
      timeEl.textContent = timestamp;
      card.appendChild(timeEl);
    }

    card.addEventListener("click", () => {
      if (recipientId) onReply(recipientId);
    });

    return card;
  }

  function renderInlineError(target: HTMLElement, result: CommandResult): void {
    target.innerHTML = "";

    // Extract structured error info
    const env = result.mode === "envelope" ? result.envelope : null;
    const stdErr = env && isStandardEnvelope(env) && env.error ? env.error : null;
    const errMsg = getErrorMessage(result) || "Command failed";

    const card = document.createElement("div");
    card.style.cssText = "border: 1px solid var(--error-border, #f5c6cb); background: var(--error-bg, #fff5f5); border-radius: 10px; padding: 16px 20px; max-width: 560px;";

    // Icon + title row
    const header = document.createElement("div");
    header.style.cssText = "display: flex; align-items: center; gap: 8px; margin-bottom: 8px;";
    const icon = document.createElement("span");
    icon.style.cssText = "font-size: 18px;";
    icon.textContent = "\u26A0\uFE0F";
    header.appendChild(icon);
    const titleEl = document.createElement("span");
    titleEl.style.cssText = "font-weight: 600; color: var(--error-title, #c0392b);";
    titleEl.textContent = stdErr?.type || "Error";
    header.appendChild(titleEl);
    if (stdErr?.code) {
      const codeEl = document.createElement("span");
      codeEl.style.cssText = "font-size: 12px; color: var(--text-muted); margin-left: auto;";
      codeEl.textContent = `Code ${stdErr.code}${stdErr.error_subcode ? ` / ${stdErr.error_subcode}` : ""}`;
      header.appendChild(codeEl);
    }
    card.appendChild(header);

    // Message
    const msgEl = document.createElement("div");
    msgEl.style.cssText = "color: var(--text-primary); line-height: 1.5; margin-bottom: 12px;";
    msgEl.textContent = errMsg;
    card.appendChild(msgEl);

    // Permission error? Show re-auth hint
    const isPermissionError = stdErr?.code === 3 || stdErr?.code === 10 || stdErr?.code === 190 ||
      errMsg.toLowerCase().includes("capability") || errMsg.toLowerCase().includes("permission");

    if (isPermissionError) {
      const hint = document.createElement("div");
      hint.style.cssText = "background: var(--bg-subtle, #f8f9fa); border-radius: 8px; padding: 12px; margin-bottom: 12px;";
      hint.innerHTML = `<div style="font-weight: 600; margin-bottom: 4px;">Missing Permissions</div>
        <div style="color: var(--text-muted); font-size: 13px; line-height: 1.5;">
          This API requires messaging scopes. Re-authenticate with the <strong>IG Messaging</strong> scope pack:<br>
          <code style="display: inline-block; margin-top: 6px; padding: 4px 8px; background: var(--bg-code, #eee); border-radius: 4px; font-size: 12px;">Auth &gt; Setup &gt; Scope Pack: IG Messaging</code><br>
          <span style="margin-top: 4px; display: inline-block;">Or use custom scopes: <code style="padding: 2px 6px; background: var(--bg-code, #eee); border-radius: 4px; font-size: 12px;">instagram_manage_messages,pages_messaging,pages_manage_metadata</code></span>
        </div>`;
      card.appendChild(hint);
    }

    // Remediation actions
    if (stdErr?.remediation?.actions?.length) {
      const actList = document.createElement("ul");
      actList.style.cssText = "margin: 0 0 12px 16px; padding: 0; color: var(--text-muted); font-size: 13px; line-height: 1.6;";
      for (const action of stdErr.remediation.actions) {
        const li = document.createElement("li");
        li.textContent = action;
        actList.appendChild(li);
      }
      card.appendChild(actList);
    }

    // Trace footer
    const meta: string[] = [];
    if (stdErr?.fbtrace_id) meta.push(`trace: ${stdErr.fbtrace_id}`);
    if (stdErr?.status_code) meta.push(`HTTP ${stdErr.status_code}`);
    if (meta.length) {
      const footer = document.createElement("div");
      footer.style.cssText = "font-size: 11px; color: var(--text-muted); opacity: 0.7; font-family: monospace;";
      footer.textContent = meta.join(" \u00B7 ");
      card.appendChild(footer);
    }

    target.appendChild(card);
  }

  function labeled(text: string, control: HTMLElement, required?: boolean): HTMLElement {
    const wrapper = document.createElement("div");
    const lbl = document.createElement("label");
    lbl.className = "form-label";
    lbl.textContent = text + (required ? " *" : "");
    wrapper.appendChild(lbl);
    wrapper.appendChild(control);
    return wrapper;
  }

  // ── Init ───────────────────────────────────────────────
  renderTabs();
  renderContent();
}
