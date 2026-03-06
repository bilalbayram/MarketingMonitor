import Electrobun, { Electroview } from "electrobun/view";
import type {
  CommandRequest,
  CommandResult,
  CommandRoute,
  AppSettings,
  HistoryEntry,
  SavedQuery,
  NavGroup,
} from "../shared/types";
import { NAV_GROUPS, ROUTES, getRoute, getRoutesForGroup, getNavGroup } from "../shared/commands";
import { initSidebar, navigateTo, clearActive, initAccountSelector } from "./components/sidebar";
import { renderCommandForm, setFilePickerFn, getCurrentRoute } from "./components/command-form";
import { renderResult } from "./components/result-panel";
import { isSuccess, getErrorMessage } from "./components/result-normalizers";
import { updateStatusProfile, updateStatusCliVersion, updateStatusFromResult, clearStatus } from "./components/status-bar";
import { showToast } from "./components/toast";
import { showInputModal } from "./components/modal";
import { setAdAccounts, setIgAccounts } from "./state/account-context";
import { getData } from "./components/result-normalizers";
import { renderAuthPanel } from "./panels/auth";
import { renderApiPanel } from "./panels/api";
import { renderCampaignsPanel } from "./panels/campaigns";
import { renderInsightsPanel } from "./panels/insights";
import { renderAdsetsPanel } from "./panels/adsets";
import { renderAdsPanel } from "./panels/ads";
import { renderCreativesPanel } from "./panels/creatives";
import { renderAudiencesPanel } from "./panels/audiences";
import { renderInstagramPanel } from "./panels/instagram";
import { renderCatalogsPanel } from "./panels/catalogs";
import { renderOpsPanel } from "./panels/ops";
import { renderSmokePanel } from "./panels/smoke";
import { renderEnterprisePanel } from "./panels/enterprise";
import { renderSchemaPanel } from "./panels/schema";
import { renderLintPanel } from "./panels/lint";
import { renderChangelogPanel } from "./panels/changelog";
import { renderDoctorPanel } from "./panels/doctor";
import { renderPluginsPanel } from "./panels/plugins";

// ── RPC Types (webview side) ─────────────────────────────

type MarketingMonitorRPC = {
  bun: {
    requests: {
      executeCommand: { params: { request: CommandRequest; stream?: boolean }; response: CommandResult };
      listProfiles: { params: {}; response: CommandResult };
      getSettings: { params: {}; response: AppSettings };
      saveSettings: { params: AppSettings; response: { success: boolean } };
      pickFile: { params: { allowedTypes?: string }; response: { paths: string[] } };
      exportResults: { params: { data: string; format: string; name: string }; response: { success: boolean; path?: string } };
      cancelCommand: { params: { requestId: string }; response: { success: boolean } };
      getMetaCLIInfo: { params: {}; response: { path: string; available: boolean; version?: string } };
      listCommandRoutes: { params: {}; response: CommandRoute[] };
      getHistory: { params: { search?: string; routeId?: string; limit?: number; offset?: number }; response: HistoryEntry[] };
      getSavedQueries: { params: {}; response: SavedQuery[] };
      saveQuery: { params: { name: string; routeId: string; request: CommandRequest; pinned?: boolean }; response: SavedQuery };
      deleteSavedQuery: { params: { id: number }; response: { success: boolean } };
      getCachedResult: { params: { request: CommandRequest }; response: CommandResult | null };
    };
    messages: {
      commandOutput: { requestId: string; line: string };
      commandComplete: { requestId: string; result: CommandResult };
    };
  };
  webview: { requests: {}; messages: {} };
};

// ── Init ─────────────────────────────────────────────────

const rpc = Electroview.defineRPC<MarketingMonitorRPC>({
  maxRequestTime: 120_000,
  handlers: { requests: {}, messages: {} },
});

const electrobun = new Electrobun.Electroview({ rpc });

// State
let currentGroupId: string | null = null;
let currentRouteId: string | null = null;
let lastResult: CommandResult | null = null;
let lastRequest: CommandRequest | null = null;
let isExecuting = false;

// DOM refs
const mainBody = document.getElementById("main-body")!;
const breadcrumb = document.getElementById("breadcrumb")!;
const welcomePanel = document.getElementById("welcome-panel")!;
const welcomeGrid = document.getElementById("welcome-grid")!;

// File picker
setFilePickerFn(async () => {
  const result = await electrobun.rpc!.request.pickFile({});
  return result.paths[0] || null;
});

// ── Boot ─────────────────────────────────────────────────

async function boot() {
  initSidebar((groupId) => showNavGroup(groupId));
  renderWelcomeGrid();

  try {
    const [settings, cliInfo] = await Promise.all([
      electrobun.rpc!.request.getSettings({}),
      electrobun.rpc!.request.getMetaCLIInfo({}),
    ]);

    updateStatusProfile(settings.default_profile);
    updateStatusCliVersion(cliInfo.version ?? null, cliInfo.available);

    const statusEl = document.getElementById("cli-status")!;
    const dot = statusEl.querySelector(".status-dot")!;
    const text = statusEl.querySelector(".status-text")!;
    if (cliInfo.available) {
      dot.classList.add("ok");
      text.textContent = `meta CLI ${cliInfo.version || "ready"}`;
    } else {
      dot.classList.add("error");
      text.textContent = "meta CLI not found";
    }

    document.getElementById("profile-name")!.textContent = settings.default_profile;

    // OS-native theme detection
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => document.documentElement.setAttribute("data-theme", mq.matches ? "dark" : "light");
    applyTheme();
    mq.addEventListener("change", applyTheme);

    // Account discovery (non-blocking, failures are silent)
    if (cliInfo.available) {
      discoverAccounts();
    }
  } catch (err) {
    console.error("Boot error:", err);
  }

  initAccountSelector();
  document.getElementById("btn-settings")!.addEventListener("click", showSettings);
  document.getElementById("btn-history")!.addEventListener("click", showHistory);
  document.getElementById("btn-save-query")!.addEventListener("click", handleSaveQuery);
}

// ── Welcome Grid ─────────────────────────────────────────

function renderWelcomeGrid() {
  welcomeGrid.innerHTML = "";
  for (const group of NAV_GROUPS) {
    const card = document.createElement("div");
    card.className = "welcome-card";
    card.innerHTML = `
      <div class="welcome-card-icon">${group.icon}</div>
      <div class="welcome-card-label">${group.label}</div>
      <div class="welcome-card-count">${group.routeIds.length} commands</div>
    `;
    card.addEventListener("click", () => navigateTo(group.id));
    welcomeGrid.appendChild(card);
  }
}

// ── Panel Execute (shared by specialized panels) ─────────

async function panelExecute(request: CommandRequest): Promise<CommandResult> {
  lastRequest = request;
  const route = ROUTES.find((r) =>
    JSON.stringify(r.commandPath) === JSON.stringify(request.commandPath)
  );
  const stream = route?.supportsStreaming && request.flags?.["stream"] === true;

  const result = await electrobun.rpc!.request.executeCommand({ request, stream });
  lastResult = result;
  updateStatusFromResult(result);

  if (isSuccess(result)) {
    showToast(`${request.commandPath.join(" ")} completed`, "success");
  } else {
    showToast(`Error: ${getErrorMessage(result) || "Command failed"}`, "error");
  }

  return result;
}

async function panelExport(data: string, format: string, name: string): Promise<void> {
  try {
    await electrobun.rpc!.request.exportResults({ data, format, name });
    showToast(`Exported ${name}.${format}`, "success");
  } catch (err: any) {
    showToast(`Export failed: ${err.message}`, "error");
  }
}

// Specialized panel registry
const SPECIALIZED_PANELS: Record<string, (container: HTMLElement) => void> = {
  auth: (c) => renderAuthPanel(c, panelExecute),
  api: (c) => renderApiPanel(c, panelExecute),
  campaigns: (c) => renderCampaignsPanel(c, panelExecute),
  insights: (c) => renderInsightsPanel(c, panelExecute, panelExport),
  "ad-sets": (c) => renderAdsetsPanel(c, panelExecute),
  ads: (c) => renderAdsPanel(c, panelExecute),
  creatives: (c) => renderCreativesPanel(c, panelExecute),
  audiences: (c) => renderAudiencesPanel(c, panelExecute),
  instagram: (c) => renderInstagramPanel(c, panelExecute),
  catalogs: (c) => renderCatalogsPanel(c, panelExecute),
  ops: (c) => renderOpsPanel(c, panelExecute),
  smoke: (c) => renderSmokePanel(c, panelExecute),
  enterprise: (c) => renderEnterprisePanel(c, panelExecute),
  schema: (c) => renderSchemaPanel(c, panelExecute),
  lint: (c) => renderLintPanel(c, panelExecute),
  changelog: (c) => renderChangelogPanel(c, panelExecute),
  diagnostics: (c) => renderDoctorPanel(c, panelExecute),
  plugins: (c) => renderPluginsPanel(c, panelExecute),
};

// ── Navigation ───────────────────────────────────────────

function showNavGroup(groupId: string) {
  const group = getNavGroup(groupId);
  if (!group) return;

  currentGroupId = groupId;
  const routes = getRoutesForGroup(group.label);
  currentRouteId = routes[0]?.routeId || null;
  lastResult = null;

  updateBreadcrumb(group.label);

  // Use specialized panel if available, otherwise generic
  if (SPECIALIZED_PANELS[groupId]) {
    mainBody.innerHTML = "";
    SPECIALIZED_PANELS[groupId](mainBody);
  } else {
    renderGroupPanel(group, routes);
  }
}

function updateBreadcrumb(label: string, sub?: string) {
  let html = `<span class="breadcrumb-home" style="cursor:pointer">Home</span>`;
  if (label) html += `<span class="breadcrumb-sep">/</span><span class="breadcrumb-current">${label}</span>`;
  if (sub) html += `<span class="breadcrumb-sep">/</span><span>${sub}</span>`;
  breadcrumb.innerHTML = html;
  breadcrumb.querySelector(".breadcrumb-home")!.addEventListener("click", showWelcome);
}

function showWelcome() {
  currentGroupId = null;
  currentRouteId = null;
  lastResult = null;
  clearActive();
  clearStatus();
  breadcrumb.innerHTML = `<span class="breadcrumb-home">Home</span>`;
  mainBody.innerHTML = "";
  mainBody.appendChild(welcomePanel);
  welcomePanel.style.display = "";
}

// ── Group Panel ──────────────────────────────────────────

function renderGroupPanel(group: NavGroup, routes: CommandRoute[]) {
  mainBody.innerHTML = "";
  const panel = document.createElement("div");
  panel.className = "panel";

  // Route tabs
  const tabs = document.createElement("div");
  tabs.className = "subcmd-tabs";
  for (const route of routes) {
    const tab = document.createElement("button");
    tab.className = `subcmd-tab${route.routeId === currentRouteId ? " active" : ""}`;
    tab.textContent = route.title;
    tab.addEventListener("click", () => {
      currentRouteId = route.routeId;
      lastResult = null;
      renderGroupPanel(group, routes);
    });
    tabs.appendChild(tab);
  }
  panel.appendChild(tabs);

  // Active route form
  const route = routes.find((r) => r.routeId === currentRouteId);
  if (route) {
    if (route.description) {
      const desc = document.createElement("p");
      desc.className = "panel-description";
      desc.textContent = route.description;
      panel.appendChild(desc);
    }

    // Command path display
    const pathDisplay = document.createElement("div");
    pathDisplay.className = "text-sm text-muted font-mono mt-sm";
    pathDisplay.textContent = `meta ${route.commandPath.join(" ")} --output json`;
    panel.appendChild(pathDisplay);

    const formContainer = document.createElement("div");
    formContainer.className = "mt-md";
    renderCommandForm(formContainer, route, handleExecute);
    panel.appendChild(formContainer);
  }

  // Result area
  const resultContainer = document.createElement("div");
  resultContainer.id = "result-container";
  if (lastResult) renderResult(resultContainer, lastResult);
  panel.appendChild(resultContainer);

  mainBody.appendChild(panel);
}

// ── Command Execution ────────────────────────────────────

async function handleExecute(request: CommandRequest) {
  if (isExecuting) return;
  isExecuting = true;
  lastRequest = request;

  const resultContainer = document.getElementById("result-container");
  if (resultContainer) {
    resultContainer.innerHTML = `<div class="result-section"><div class="flex items-center gap-sm" style="padding:20px"><div class="spinner"></div><span class="text-muted">Executing ${request.commandPath.join(" ")}...</span></div></div>`;
  }

  const route = getCurrentRoute();
  const stream = route?.supportsStreaming && request.flags?.["stream"] === true;

  try {
    const result = await electrobun.rpc!.request.executeCommand({ request, stream });
    lastResult = result;
    isExecuting = false;

    if (resultContainer) renderResult(resultContainer, result);
    updateStatusFromResult(result);

    if (isSuccess(result)) {
      showToast(`${request.commandPath.join(" ")} completed`, "success");
    } else {
      showToast(`Error: ${getErrorMessage(result) || "Command failed"}`, "error");
    }
  } catch (err: any) {
    isExecuting = false;
    showToast(`Execution error: ${err.message}`, "error");
  }
}

// ── History ──────────────────────────────────────────────

async function showHistory() {
  currentGroupId = null;
  clearActive();
  updateBreadcrumb("History");

  mainBody.innerHTML = `<div class="panel"><div class="panel-title">Command History</div><div class="flex items-center gap-sm mt-md"><div class="spinner"></div><span class="text-muted">Loading...</span></div></div>`;

  try {
    const history = await electrobun.rpc!.request.getHistory({ limit: 50 });
    const panel = document.createElement("div");
    panel.className = "panel";

    const title = document.createElement("h2");
    title.className = "panel-title";
    title.textContent = "Command History";
    panel.appendChild(title);

    if (history.length === 0) {
      const empty = document.createElement("p");
      empty.className = "text-muted mt-md";
      empty.textContent = "No commands executed yet.";
      panel.appendChild(empty);
    } else {
      const list = document.createElement("div");
      list.className = "history-list mt-md";
      for (const entry of history) {
        const cmdPath = JSON.parse(entry.command_path);
        const item = document.createElement("div");
        item.className = "history-item";
        item.innerHTML = `
          <span class="history-badge ${entry.success ? "success" : "failure"}"></span>
          <span class="history-cmd">${cmdPath.join(" ")}</span>
          <span class="history-meta">${entry.execution_time_ms ?? 0}ms</span>
          <span class="history-meta">${new Date(entry.created_at).toLocaleString()}</span>
        `;
        item.addEventListener("click", () => {
          // Find matching nav group and navigate
          const route = ROUTES.find((r) =>
            JSON.stringify(r.commandPath) === entry.command_path
          );
          if (route) {
            const group = NAV_GROUPS.find((g) => g.routeIds.includes(route.routeId));
            if (group) {
              navigateTo(group.id);
              currentRouteId = route.routeId;
              const routes = getRoutesForGroup(group.label);
              renderGroupPanel(group, routes);
            }
          }
        });
        list.appendChild(item);
      }
      panel.appendChild(list);
    }

    mainBody.innerHTML = "";
    mainBody.appendChild(panel);
  } catch (err: any) {
    showToast(`Failed to load history: ${err.message}`, "error");
  }
}

// ── Save Query ───────────────────────────────────────────

function handleSaveQuery() {
  const route = getCurrentRoute();
  if (!route || !lastRequest) {
    showToast("Execute a command first, then save it", "warning");
    return;
  }

  showInputModal({
    title: "Save Query",
    label: "Query Name",
    placeholder: route.breadcrumb.join(" > "),
    onConfirm: async (name: string) => {
      try {
        await electrobun.rpc!.request.saveQuery({
          name,
          routeId: route.routeId,
          request: lastRequest!,
          pinned: false,
        });
        showToast(`Query "${name}" saved`, "success");
      } catch (err: any) {
        showToast(`Failed to save: ${err.message}`, "error");
      }
    },
  });
}

// ── Settings ─────────────────────────────────────────────

async function showSettings() {
  currentGroupId = null;
  clearActive();
  updateBreadcrumb("Settings");

  try {
    const settings = await electrobun.rpc!.request.getSettings({});
    const panel = document.createElement("div");
    panel.className = "panel settings-panel";

    panel.innerHTML = `
      <h2 class="panel-title">Settings</h2>
      <div class="settings-group mt-lg">
        <div class="settings-group-title">CLI Configuration</div>
        <div class="form-row">
          <label class="form-label" for="s-metacli-path">Meta CLI Path</label>
          <input class="form-input" id="s-metacli-path" value="${settings.metacli_path}" placeholder="meta" />
          <div class="form-help">Path to the meta binary (e.g., /usr/local/bin/meta)</div>
        </div>
        <div class="form-row mt-sm">
          <label class="form-label" for="s-default-profile">Default Profile</label>
          <input class="form-input" id="s-default-profile" value="${settings.default_profile}" placeholder="default" />
        </div>
      </div>
      <div class="form-actions">
        <button class="btn btn-primary" id="s-save">Save Settings</button>
      </div>
    `;

    mainBody.innerHTML = "";
    mainBody.appendChild(panel);

    document.getElementById("s-save")!.addEventListener("click", async () => {
      const newSettings: AppSettings = {
        metacli_path: (document.getElementById("s-metacli-path") as HTMLInputElement).value.trim() || "meta",
        default_profile: (document.getElementById("s-default-profile") as HTMLInputElement).value.trim() || "default",
        theme: "auto",
        sidebar_collapsed: false,
      };
      try {
        await electrobun.rpc!.request.saveSettings(newSettings);
        updateStatusProfile(newSettings.default_profile);
        document.getElementById("profile-name")!.textContent = newSettings.default_profile;
        showToast("Settings saved", "success");
      } catch (err: any) {
        showToast(`Failed to save: ${err.message}`, "error");
      }
    });
  } catch (err: any) {
    showToast(`Failed to load settings: ${err.message}`, "error");
  }
}

// ── Account Discovery ────────────────────────────────────

async function discoverAccounts(): Promise<void> {
  try {
    const result = await electrobun.rpc!.request.executeCommand({
      request: { commandPath: ["insights", "accounts", "list"], globalFlags: { output: "json" } },
    });
    const data = getData(result);
    const accounts: any[] = Array.isArray(data) ? data : data ? [data] : [];
    if (accounts.length > 0) {
      setAdAccounts(
        accounts.map((a: any) => ({
          id: a.account_id || a.id || "",
          name: a.name || "Unnamed",
          currency: a.currency,
          timezone: a.timezone_name,
        }))
      );
    }
  } catch {
    // Silent failure — dropdown stays hidden
  }

  try {
    const igResult = await electrobun.rpc!.request.executeCommand({
      request: { commandPath: ["auth", "discover"], globalFlags: { output: "json" } },
    });
    const igData = getData(igResult);
    const igRaw: any[] = Array.isArray(igData) ? igData : igData ? [igData] : [];
    // Filter to entries that look like IG accounts
    const igAccounts = igRaw
      .filter((a: any) => a.instagram_business_account || a.ig_user_id || a.username)
      .map((a: any) => ({
        id: a.instagram_business_account?.id || a.ig_user_id || a.id || "",
        username: a.username || a.name || "",
        name: a.name,
      }))
      .filter((a: any) => a.id);
    if (igAccounts.length > 0) {
      setIgAccounts(igAccounts);
    }
  } catch {
    // Silent failure
  }
}

// ── Boot ─────────────────────────────────────────────────

boot();
