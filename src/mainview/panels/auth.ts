import type { CommandRequest, CommandResult, CommandRoute } from "../../shared/types";
import { getRoutesForGroup } from "../../shared/commands";
import { renderCommandForm } from "../components/command-form";
import { renderResult } from "../components/result-panel";

export type PanelExecuteFn = (request: CommandRequest) => Promise<CommandResult>;

// ── Tab definitions (order matters) ──────────────────────

const TAB_ROUTE_IDS = [
  "auth.list",
  "auth.add.systemUser",
  "auth.setup",
  "auth.login",
  "auth.discover",
  "auth.validate",
  "auth.rotate",
  "auth.debugToken",
  "auth.pageToken",
  "auth.appTokenSet",
] as const;

// ── Profile card types ───────────────────────────────────

interface AuthProfile {
  name: string;
  token_type?: string;
  has_token?: boolean;
  business_id?: string;
  app_id?: string;
  expires_at?: string;
  scopes?: string[];
  [key: string]: any;
}

// ── Card styles ──────────────────────────────────────────

const CARD_GRID_STYLE = `
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 12px;
  margin-top: 12px;
`;

const CARD_STYLE = `
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 16px;
`;

const BADGE_BASE = `
  display: inline-block;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
`;

// ── Main entry point ─────────────────────────────────────

export function renderAuthPanel(
  container: HTMLElement,
  executeFn: PanelExecuteFn
): void {
  const routes = getRoutesForGroup("Auth");
  const routeMap = new Map<string, CommandRoute>();
  for (const r of routes) routeMap.set(r.routeId, r);

  let activeTab = "auth.list";

  // Build shell
  container.innerHTML = "";

  const panel = document.createElement("div");
  panel.className = "panel";

  const title = document.createElement("h2");
  title.className = "panel-title";
  title.textContent = "Auth";
  panel.appendChild(title);

  // Tabs
  const tabBar = document.createElement("div");
  tabBar.className = "subcmd-tabs";
  panel.appendChild(tabBar);

  // Content area (form or cards)
  const contentArea = document.createElement("div");
  panel.appendChild(contentArea);

  // Result area
  const resultArea = document.createElement("div");
  panel.appendChild(resultArea);

  container.appendChild(panel);

  // ── Tab rendering ────────────────────────────────────

  function renderTabs(): void {
    tabBar.innerHTML = "";
    for (const routeId of TAB_ROUTE_IDS) {
      const route = routeMap.get(routeId);
      if (!route) continue;

      const tab = document.createElement("button");
      tab.className = "subcmd-tab" + (activeTab === routeId ? " active" : "");
      tab.textContent = route.title;
      tab.addEventListener("click", () => {
        activeTab = routeId;
        renderTabs();
        renderContent();
      });
      tabBar.appendChild(tab);
    }
  }

  // ── Content rendering ────────────────────────────────

  function renderContent(): void {
    contentArea.innerHTML = "";
    resultArea.innerHTML = "";

    if (activeTab === "auth.list") {
      renderListView();
    } else {
      renderFormView();
    }
  }

  // ── List Profiles view ───────────────────────────────

  function renderListView(): void {
    const hint = document.createElement("p");
    hint.className = "text-muted text-sm";
    hint.textContent = "Fetch all configured auth profiles.";
    contentArea.appendChild(hint);

    const actions = document.createElement("div");
    actions.className = "form-actions";

    const fetchBtn = document.createElement("button");
    fetchBtn.className = "btn btn-primary";
    fetchBtn.textContent = "Load Profiles";
    fetchBtn.addEventListener("click", () => fetchProfiles(fetchBtn));
    actions.appendChild(fetchBtn);
    contentArea.appendChild(actions);
  }

  async function fetchProfiles(btn: HTMLButtonElement): Promise<void> {
    btn.disabled = true;
    btn.textContent = "Loading...";
    resultArea.innerHTML = "";

    try {
      const result = await executeFn({
        commandPath: ["auth", "list"],
      });

      // Try to render profile cards if we got envelope data
      if (
        result.mode === "envelope" &&
        result.envelope.success &&
        result.envelope.data
      ) {
        const profiles: AuthProfile[] = Array.isArray(result.envelope.data)
          ? result.envelope.data
          : [result.envelope.data];

        renderProfileCards(profiles);
      } else {
        // Fall back to generic result display
        renderResult(resultArea, result);
      }
    } catch (err: any) {
      resultArea.innerHTML = "";
      const errEl = document.createElement("div");
      errEl.className = "text-sm";
      errEl.style.color = "var(--error)";
      errEl.textContent = `Failed: ${err.message || err}`;
      resultArea.appendChild(errEl);
    } finally {
      btn.disabled = false;
      btn.textContent = "Load Profiles";
    }
  }

  // ── Profile cards ────────────────────────────────────

  function renderProfileCards(profiles: AuthProfile[]): void {
    resultArea.innerHTML = "";

    const header = document.createElement("div");
    header.className = "result-header";
    const headerTitle = document.createElement("span");
    headerTitle.textContent = `${profiles.length} Profile${profiles.length !== 1 ? "s" : ""}`;
    header.appendChild(headerTitle);
    resultArea.appendChild(header);

    const grid = document.createElement("div");
    grid.style.cssText = CARD_GRID_STYLE;

    for (const profile of profiles) {
      grid.appendChild(buildProfileCard(profile));
    }

    resultArea.appendChild(grid);
  }

  function buildProfileCard(profile: AuthProfile): HTMLElement {
    const card = document.createElement("div");
    card.style.cssText = CARD_STYLE;

    // Header row: name + status badge
    const headerRow = document.createElement("div");
    headerRow.className = "flex items-center";
    headerRow.style.cssText = "justify-content: space-between; margin-bottom: 10px;";

    const nameEl = document.createElement("div");
    nameEl.style.cssText = "font-weight: 600; font-size: 15px; color: var(--text-primary);";
    nameEl.textContent = profile.name;
    headerRow.appendChild(nameEl);

    const badge = document.createElement("span");
    badge.style.cssText = BADGE_BASE;
    if (profile.has_token) {
      badge.style.background = "var(--success)";
      badge.style.color = "#fff";
      badge.textContent = "Active";
    } else {
      badge.style.background = "var(--warning)";
      badge.style.color = "#000";
      badge.textContent = "No Token";
    }
    headerRow.appendChild(badge);
    card.appendChild(headerRow);

    // Detail rows
    const details: [string, string | undefined][] = [
      ["Token Type", profile.token_type],
      ["Business ID", profile.business_id],
      ["App ID", profile.app_id],
    ];

    if (profile.expires_at) {
      details.push(["Expires", formatExpiry(profile.expires_at)]);
    }

    for (const [label, value] of details) {
      if (!value) continue;
      const row = document.createElement("div");
      row.style.cssText = "display: flex; justify-content: space-between; padding: 3px 0;";

      const labelEl = document.createElement("span");
      labelEl.className = "text-sm";
      labelEl.style.color = "var(--text-secondary)";
      labelEl.textContent = label;

      const valueEl = document.createElement("span");
      valueEl.className = "text-sm";
      valueEl.style.color = "var(--text-primary)";
      valueEl.textContent = value;

      row.appendChild(labelEl);
      row.appendChild(valueEl);
      card.appendChild(row);
    }

    // Quick-action buttons
    const btnRow = document.createElement("div");
    btnRow.className = "flex gap-sm";
    btnRow.style.cssText = "margin-top: 12px; flex-wrap: wrap;";

    const quickActions: { label: string; routeId: string; commandPath: string[] }[] = [
      { label: "Validate", routeId: "auth.validate", commandPath: ["auth", "validate"] },
      { label: "Rotate", routeId: "auth.rotate", commandPath: ["auth", "rotate"] },
      { label: "Debug Token", routeId: "auth.debugToken", commandPath: ["auth", "debug-token"] },
    ];

    for (const action of quickActions) {
      const btn = document.createElement("button");
      btn.className = "btn btn-secondary btn-sm";
      btn.textContent = action.label;
      btn.addEventListener("click", () =>
        executeQuickAction(action.commandPath, profile.name, btn)
      );
      btnRow.appendChild(btn);
    }

    card.appendChild(btnRow);
    return card;
  }

  async function executeQuickAction(
    commandPath: string[],
    profileName: string,
    btn: HTMLButtonElement
  ): Promise<void> {
    const origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Running...";

    try {
      const result = await executeFn({
        commandPath,
        globalFlags: { profile: profileName },
      });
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

  // ── Form view (non-list tabs) ────────────────────────

  function renderFormView(): void {
    const route = routeMap.get(activeTab);
    if (!route) {
      contentArea.innerHTML = "";
      const msg = document.createElement("p");
      msg.className = "text-muted text-sm";
      msg.textContent = "Route not found.";
      contentArea.appendChild(msg);
      return;
    }

    if (route.description) {
      const desc = document.createElement("p");
      desc.className = "text-muted text-sm";
      desc.textContent = route.description;
      contentArea.appendChild(desc);
    }

    const formContainer = document.createElement("div");
    formContainer.className = "mt-sm";
    contentArea.appendChild(formContainer);

    renderCommandForm(formContainer, route, async (request) => {
      resultArea.innerHTML = "";
      const spinner = document.createElement("div");
      spinner.className = "text-muted text-sm";
      spinner.textContent = "Executing...";
      resultArea.appendChild(spinner);

      try {
        const result = await executeFn(request);
        renderResult(resultArea, result);
      } catch (err: any) {
        resultArea.innerHTML = "";
        const errEl = document.createElement("div");
        errEl.className = "text-sm";
        errEl.style.color = "var(--error)";
        errEl.textContent = `Failed: ${err.message || err}`;
        resultArea.appendChild(errEl);
      }
    });
  }

  // ── Helpers ──────────────────────────────────────────

  function formatExpiry(expiresAt: string): string {
    try {
      const expDate = new Date(expiresAt);
      const now = new Date();
      const diffMs = expDate.getTime() - now.getTime();
      if (diffMs <= 0) return "Expired";
      const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
      if (days > 30) return `${Math.floor(days / 30)}mo remaining`;
      if (days > 0) return `${days}d remaining`;
      const hours = Math.floor(diffMs / (1000 * 60 * 60));
      return `${hours}h remaining`;
    } catch {
      return expiresAt;
    }
  }

  // ── Initial render ───────────────────────────────────

  renderTabs();
  renderContent();
}
