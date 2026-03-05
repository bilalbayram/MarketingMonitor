import type { CommandRequest, CommandResult } from "../../shared/types";
import { renderResult } from "../components/result-panel";
import { isSuccess } from "../components/result-normalizers";

export type PanelExecuteFn = (request: CommandRequest) => Promise<CommandResult>;

// ── Platform definitions ─────────────────────────────────

interface Platform {
  key: string;
  label: string;
  prefix: string;
}

const PLATFORMS: Platform[] = [
  { key: "wa", label: "WhatsApp", prefix: "wa" },
  { key: "msgr", label: "Messenger", prefix: "msgr" },
  { key: "threads", label: "Threads", prefix: "threads" },
  { key: "capi", label: "CAPI", prefix: "capi" },
];

type SubAction = "health" | "capabilities";

const SUB_ACTIONS: { key: SubAction; label: string; btnLabel: string }[] = [
  { key: "health", label: "Health Check", btnLabel: "Check Health" },
  { key: "capabilities", label: "Capabilities", btnLabel: "Check Capabilities" },
];

// ── Badge styles ─────────────────────────────────────────

const BADGE_BASE = `
  display: inline-block;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
`;

const SUMMARY_CARD_STYLE = `
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 12px 16px;
`;

// ── Main entry point ─────────────────────────────────────

export function renderPluginsPanel(
  container: HTMLElement,
  executeFn: PanelExecuteFn
): void {
  let activePlatform = PLATFORMS[0].key;
  let activeSubAction: SubAction = "health";

  // Build shell
  container.innerHTML = "";

  const panel = document.createElement("div");
  panel.className = "panel";

  const title = document.createElement("h2");
  title.className = "panel-title";
  title.textContent = "Plugins";
  panel.appendChild(title);

  // ── "Check All" button ───────────────────────────────

  const checkAllRow = document.createElement("div");
  checkAllRow.className = "form-actions";

  const checkAllBtn = document.createElement("button");
  checkAllBtn.className = "btn btn-primary";
  checkAllBtn.textContent = "Check All";
  checkAllBtn.addEventListener("click", () => runCheckAll(checkAllBtn));
  checkAllRow.appendChild(checkAllBtn);
  panel.appendChild(checkAllRow);

  // ── Platform tabs ────────────────────────────────────

  const platformTabBar = document.createElement("div");
  platformTabBar.className = "subcmd-tabs";
  panel.appendChild(platformTabBar);

  // ── Sub-action tabs ──────────────────────────────────

  const subTabBar = document.createElement("div");
  subTabBar.className = "subcmd-tabs";
  subTabBar.style.marginTop = "0";
  panel.appendChild(subTabBar);

  // Content area (form)
  const contentArea = document.createElement("div");
  panel.appendChild(contentArea);

  // Result area
  const resultArea = document.createElement("div");
  panel.appendChild(resultArea);

  container.appendChild(panel);

  // ── Platform tab rendering ─────────────────────────

  function renderPlatformTabs(): void {
    platformTabBar.innerHTML = "";
    for (const plat of PLATFORMS) {
      const tab = document.createElement("button");
      tab.className = "subcmd-tab" + (activePlatform === plat.key ? " active" : "");
      tab.textContent = plat.label;
      tab.addEventListener("click", () => {
        activePlatform = plat.key;
        renderPlatformTabs();
        renderSubTabs();
        renderContent();
      });
      platformTabBar.appendChild(tab);
    }
  }

  // ── Sub-action tab rendering ───────────────────────

  function renderSubTabs(): void {
    subTabBar.innerHTML = "";
    for (const sub of SUB_ACTIONS) {
      const tab = document.createElement("button");
      tab.className = "subcmd-tab" + (activeSubAction === sub.key ? " active" : "");
      tab.textContent = sub.label;
      tab.addEventListener("click", () => {
        activeSubAction = sub.key;
        renderSubTabs();
        renderContent();
      });
      subTabBar.appendChild(tab);
    }
  }

  // ── Content rendering ──────────────────────────────

  function renderContent(): void {
    contentArea.innerHTML = "";
    resultArea.innerHTML = "";

    const platform = PLATFORMS.find((p) => p.key === activePlatform);
    if (!platform) return;

    const sub = SUB_ACTIONS.find((s) => s.key === activeSubAction);
    if (!sub) return;

    const hint = document.createElement("p");
    hint.className = "text-muted text-sm";
    hint.textContent = `Run ${sub.label.toLowerCase()} for ${platform.label}.`;
    contentArea.appendChild(hint);

    // Profile input
    const formRow = document.createElement("div");
    formRow.className = "form-row mt-sm";

    const label = document.createElement("label");
    label.className = "form-label";
    label.textContent = "Profile";

    const input = document.createElement("input");
    input.className = "form-input";
    input.type = "text";
    input.placeholder = "Profile name (optional)";

    formRow.appendChild(label);
    formRow.appendChild(input);
    contentArea.appendChild(formRow);

    // Action button
    const actions = document.createElement("div");
    actions.className = "form-actions mt-sm";

    const actionBtn = document.createElement("button");
    actionBtn.className = "btn btn-primary";
    actionBtn.textContent = sub.btnLabel;
    actionBtn.addEventListener("click", () => {
      const profile = input.value.trim();
      executeAction(platform.prefix, activeSubAction, profile, actionBtn);
    });
    actions.appendChild(actionBtn);
    contentArea.appendChild(actions);
  }

  // ── Execute a single action ────────────────────────

  async function executeAction(
    prefix: string,
    action: SubAction,
    profile: string,
    btn: HTMLButtonElement
  ): Promise<void> {
    const origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Running...";
    resultArea.innerHTML = "";

    const spinner = document.createElement("div");
    spinner.className = "text-muted text-sm";
    spinner.textContent = "Executing...";
    resultArea.appendChild(spinner);

    try {
      const request: CommandRequest = {
        commandPath: [prefix, action],
      };
      if (profile) {
        request.globalFlags = { profile };
      }

      const result = await executeFn(request);
      resultArea.innerHTML = "";
      renderResult(resultArea, result);
    } catch (err: any) {
      resultArea.innerHTML = "";
      const errEl = document.createElement("div");
      errEl.className = "text-sm";
      errEl.style.color = "var(--error)";
      errEl.textContent = `Failed: ${err.message || err}`;
      resultArea.appendChild(errEl);
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
  }

  // ── Check All ──────────────────────────────────────

  async function runCheckAll(btn: HTMLButtonElement): Promise<void> {
    btn.disabled = true;
    btn.textContent = "Checking...";
    resultArea.innerHTML = "";

    const summaryHeader = document.createElement("div");
    summaryHeader.className = "flex items-center gap-sm mt-sm";
    const summaryTitle = document.createElement("strong");
    summaryTitle.style.color = "var(--text-primary)";
    summaryTitle.textContent = "Health Check Summary";
    summaryHeader.appendChild(summaryTitle);
    resultArea.appendChild(summaryHeader);

    const summaryGrid = document.createElement("div");
    summaryGrid.style.cssText = `
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
      gap: 8px;
      margin-top: 12px;
    `;
    resultArea.appendChild(summaryGrid);

    // Create placeholder cards for each platform
    const cardEls: Map<string, HTMLElement> = new Map();
    for (const plat of PLATFORMS) {
      const card = document.createElement("div");
      card.style.cssText = SUMMARY_CARD_STYLE;

      const nameEl = document.createElement("span");
      nameEl.style.cssText = "font-weight: 600; color: var(--text-primary);";
      nameEl.textContent = plat.label;
      card.appendChild(nameEl);

      const badge = document.createElement("span");
      badge.style.cssText = BADGE_BASE;
      badge.style.background = "var(--bg-tertiary)";
      badge.style.color = "var(--text-secondary)";
      badge.textContent = "CHECKING";
      card.appendChild(badge);

      summaryGrid.appendChild(card);
      cardEls.set(plat.key, card);
    }

    // Run health checks sequentially
    for (const plat of PLATFORMS) {
      try {
        const request: CommandRequest = {
          commandPath: [plat.prefix, "health"],
        };
        const result = await executeFn(request);
        const healthy = isSuccess(result);
        updateSummaryCard(cardEls.get(plat.key)!, healthy);
      } catch {
        updateSummaryCard(cardEls.get(plat.key)!, false);
      }
    }

    btn.disabled = false;
    btn.textContent = "Check All";
  }

  function updateSummaryCard(card: HTMLElement, healthy: boolean): void {
    const badge = card.querySelector("span:last-child") as HTMLElement;
    if (!badge) return;

    if (healthy) {
      badge.style.background = "var(--success)";
      badge.style.color = "#fff";
      badge.textContent = "HEALTHY";
    } else {
      badge.style.background = "var(--error)";
      badge.style.color = "#fff";
      badge.textContent = "UNHEALTHY";
    }
  }

  // ── Initial render ─────────────────────────────────

  renderPlatformTabs();
  renderSubTabs();
  renderContent();
}
