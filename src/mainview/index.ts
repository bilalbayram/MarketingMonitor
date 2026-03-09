import Electrobun, { Electroview } from "electrobun/view";
import type {
  AIAuthInfo,
  AIChatCreateConversationParams,
  AIChatDeleteConversationParams,
  AIChatEvent,
  AIChatGetConversationParams,
  AIChatRebindConversationParams,
  AIChatRenameConversationParams,
  AIChatRespondToApprovalParams,
  AIChatSendMessageParams,
  AIChatSendMessageResult,
  AIConversation,
  AIConversationWithMessages,
  AIModelInfo,
  AIVerifyApiKeyConfigResult,
  CommandRequest,
  CommandResult,
  CommandRoute,
  AppSettings,
  HistoryEntry,
  MetaCLIInfo,
  MetaCLIInstallResult,
  SavedQuery,
  NavGroup,
} from "../shared/types";
import { NAV_GROUPS, ROUTES, getRoutesForGroup, getNavGroup } from "../shared/commands";
import { iconSparkles, iconClock, iconBookmark, iconHome, iconSettings } from "./lib/icons";
import { clearActive, getFirstVisibleGroupId, initSidebar, isGroupVisible, navigateTo, setSidebarCollapsed } from "./components/sidebar";
import { renderCommandForm, setFilePickerFn, getCurrentRoute } from "./components/command-form";
import { renderResult } from "./components/result-panel";
import { isSuccess, getErrorMessage } from "./components/result-normalizers";
import { updateStatusProfile, updateStatusCliVersion, updateStatusFromResult, clearStatus } from "./components/status-bar";
import { showToast } from "./components/toast";
import { showInputModal, showModal } from "./components/modal";
import {
  getActiveProfile,
  getSelectedAdAccountId,
  setAdAccounts,
  setIgAccounts,
  setProfiles,
  type IgAccount,
  type UiMode,
} from "./state/account-context";
import { getData } from "./components/result-normalizers";
import { renderAuthPanel } from "./panels/auth";
import { renderApiPanel } from "./panels/api";
import { renderCampaignExplorerPanel, type BreadcrumbSegment } from "./panels/campaign-explorer";
import { renderCampaignsPanel } from "./panels/campaigns";
import { renderInsightsPanel } from "./panels/insights";
import { renderAdsetsPanel } from "./panels/adsets";
import { renderAdsPanel } from "./panels/ads";
import { renderCreativesPanel } from "./panels/creatives";
import { renderAudiencesPanel } from "./panels/audiences";
import { renderInstagramPanel } from "./panels/instagram";
import { renderInboxPanel } from "./panels/inbox";
import { renderCatalogsPanel } from "./panels/catalogs";
import { renderOpsPanel } from "./panels/ops";
import { renderSmokePanel } from "./panels/smoke";
import { renderEnterprisePanel } from "./panels/enterprise";
import { renderSchemaPanel } from "./panels/schema";
import { renderLintPanel } from "./panels/lint";
import { renderChangelogPanel } from "./panels/changelog";
import { renderDoctorPanel } from "./panels/doctor";
import { renderPluginsPanel } from "./panels/plugins";
import { initAIChatDrawer } from "./panels/ai-chat";
import { parseAuthProfiles, resolveDefaultProfile, type AuthProfileSummary } from "./lib/profile-utils";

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
      getMetaCLIInfo: { params: {}; response: MetaCLIInfo };
      installMetaCLI: { params: {}; response: MetaCLIInstallResult };
      listCommandRoutes: { params: {}; response: CommandRoute[] };
      getHistory: { params: { search?: string; routeId?: string; limit?: number; offset?: number }; response: HistoryEntry[] };
      getSavedQueries: { params: {}; response: SavedQuery[] };
      saveQuery: { params: { name: string; routeId: string; request: CommandRequest; pinned?: boolean }; response: SavedQuery };
      deleteSavedQuery: { params: { id: number }; response: { success: boolean } };
      getCachedResult: { params: { request: CommandRequest }; response: CommandResult | null };
      getMediaAsset: { params: { url: string }; response: { dataUrl: string | null; cached: boolean } };
      aiChatSendMessage: { params: AIChatSendMessageParams; response: AIChatSendMessageResult };
      aiChatCancelTurn: { params: { turnId: string }; response: { success: boolean } };
      aiChatListConversations: { params: {}; response: AIConversation[] };
      aiChatGetConversation: { params: AIChatGetConversationParams; response: AIConversationWithMessages | null };
      aiChatCreateConversation: { params: AIChatCreateConversationParams; response: AIConversation };
      aiChatRenameConversation: { params: AIChatRenameConversationParams; response: AIConversation | null };
      aiChatDeleteConversation: { params: AIChatDeleteConversationParams; response: { success: boolean } };
      aiChatRebindConversation: { params: AIChatRebindConversationParams; response: AIConversation };
      aiChatRespondToApproval: { params: AIChatRespondToApprovalParams; response: { success: boolean } };
      aiGetAuthInfo: { params: {}; response: AIAuthInfo };
      aiSaveApiKey: { params: { providerName?: string; baseUrl: string; model: string; apiKey: string }; response: AIAuthInfo };
      aiVerifyApiKeyConfig: {
        params: { providerName?: string; baseUrl: string; apiKey?: string };
        response: AIVerifyApiKeyConfigResult;
      };
      aiClearAuth: { params: {}; response: { success: boolean } };
      aiStartOAuth: { params: {}; response: { success: boolean; error?: string } };
      aiListModels: {
        params: {
          authType: "api_key" | "oauth";
          providerName?: string;
          baseUrl?: string;
          apiKey?: string;
        };
        response: AIModelInfo[];
      };
      aiSaveOAuthModel: { params: { model: string }; response: AIAuthInfo };
      checkForUpdate: { params: {}; response: { updateAvailable: boolean; version: string; hash: string; error: string } };
      downloadUpdate: { params: {}; response: { updateAvailable: boolean; updateReady: boolean; error: string } };
      applyUpdate: { params: {}; response: { success: boolean; error: string } };
      getAppVersion: { params: {}; response: { version: string; channel: string } };
    };
    messages: {};
  };
  webview: {
    requests: {};
    messages: {
      commandOutput: { requestId: string; line: string };
      commandComplete: { requestId: string; result: CommandResult };
      aiChatEvent: AIChatEvent;
      updateStatus: { status: string; message: string; progress?: number };
    };
  };
};

// ── Init ─────────────────────────────────────────────────

const rpc = Electroview.defineRPC<MarketingMonitorRPC>({
  maxRequestTime: 120_000,
  handlers: { requests: {}, messages: {} },
});

const electrobun = new Electrobun.Electroview({ rpc });
const METACLI_INSTALL_COMMAND = "go install github.com/bilalbayram/metacli/cmd/meta@latest";
const METACLI_SCHEMA_SYNC_COMMAND = "meta schema sync";

// State
let currentGroupId: string | null = null;
let currentRouteId: string | null = null;
let lastResult: CommandResult | null = null;
let lastRequest: CommandRequest | null = null;
let isExecuting = false;
let appSettings: AppSettings | null = null;
let cliAvailable = false;
let authProfiles: AuthProfileSummary[] = [];
let cleanupCurrentPanel: (() => void) | null = null;
const mediaAssetRequests = new Map<string, Promise<string | null>>();

// Update state
let lastUpdateStatus: { status: string; message: string; progress?: number } | null = null;

rpc.addMessageListener("updateStatus", (event: { status: string; message: string; progress?: number }) => {
  lastUpdateStatus = event;
  const progressEl = document.getElementById("update-progress-text");
  if (progressEl) {
    const progressSuffix = event.progress != null ? ` (${Math.round(event.progress * 100)}%)` : "";
    progressEl.textContent = `${event.message}${progressSuffix}`;
  }
});

type InternalCommandRequest = CommandRequest & {
  __silent?: boolean;
  __bypassCache?: boolean;
};

// DOM refs
const mainBody = document.getElementById("main-body")!;
const breadcrumb = document.getElementById("breadcrumb")!;
const welcomePanel = document.getElementById("welcome-panel")!;
const welcomeGrid = document.getElementById("welcome-grid")!;

const aiChatDrawer = initAIChatDrawer({
  rpc: electrobun.rpc! as any,
  showToast,
  showInputModal,
  showConfirmModal: showModal,
  getProfileName: () => getActiveProfile(),
  getAccountId: () => getSelectedAdAccountId(),
});

function applyThemePreference(): void {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const applyTheme = () => {
    document.documentElement.setAttribute("data-theme", mq.matches ? "dark" : "light");
  };
  applyTheme();
  mq.addEventListener("change", applyTheme);
}

function setCliStatus(available: boolean, version?: string): void {
  updateStatusCliVersion(version ?? null, available);

  const statusEl = document.getElementById("cli-status")!;
  const dot = statusEl.querySelector(".status-dot")!;
  const text = statusEl.querySelector(".status-text")!;
  dot.classList.remove("ok", "error");

  if (available) {
    dot.classList.add("ok");
    text.textContent = version ? `meta CLI ${version}` : "meta CLI ready";
  } else {
    dot.classList.add("error");
    text.textContent = "meta CLI not found";
  }
}

function isDefaultMetaPath(value: string | null | undefined): boolean {
  const normalized = (value ?? "").trim();
  return normalized === "" || normalized === "meta";
}

function shouldPersistResolvedMetaPath(
  configuredPath: string | null | undefined,
  resolvedPath: string
): boolean {
  return resolvedPath.startsWith("/") && (isDefaultMetaPath(configuredPath) || configuredPath !== resolvedPath);
}

async function refreshCliState(): Promise<MetaCLIInfo> {
  const cliInfo = await electrobun.rpc!.request.getMetaCLIInfo({});
  cliAvailable = cliInfo.available;
  setCliStatus(cliInfo.available, cliInfo.version);

  if (appSettings && shouldPersistResolvedMetaPath(appSettings.metacli_path, cliInfo.path)) {
    await saveSettingsLocally({
      ...appSettings,
      metacli_path: cliInfo.path,
    });
  }

  return cliInfo;
}

async function installOrUpdateMetaCli(button?: HTMLButtonElement): Promise<void> {
  const previousLabel = button?.textContent ?? "";
  if (button) {
    button.disabled = true;
    button.textContent = "Installing...";
  }

  try {
    const result = await electrobun.rpc!.request.installMetaCLI({});
    showToast(result.message, result.success ? "success" : "error");

    await refreshCliState();
    await resolveProfilesAndContext();
  } catch (err: any) {
    showToast(`Failed to install metacli: ${err.message}`, "error");
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = previousLabel;
    }
  }
}

function ensureMetaCliAvailable(): boolean {
  if (cliAvailable) return true;
  showToast("Install metacli to continue", "warning");
  showMetaCliSetup();
  return false;
}

function createMissingMetaCliResult(): CommandResult {
  return {
    mode: "envelope",
    envelope: {
      contract_version: "1.0",
      command: "meta",
      timestamp: new Date().toISOString(),
      request_id: `missing-metacli-${Date.now()}`,
      success: false,
      error: {
        type: "ConfigurationError",
        code: -1,
        error_subcode: 0,
        message: "metacli is not installed",
        retryable: false,
      },
    },
    rawOutput: "",
    executionTimeMs: 0,
  };
}

function getProfileStatusLabel(): string {
  if (getActiveProfile()) return getActiveProfile()!;
  if (authProfiles.length > 0) return "Select profile";
  return appSettings?.default_profile || "Select profile";
}

function enrichRequest(request: CommandRequest): CommandRequest {
  const sanitizedRequest = {
    commandPath: [...request.commandPath],
    args: request.args ? [...request.args] : undefined,
    flags: request.flags ? { ...request.flags } : undefined,
    globalFlags: request.globalFlags ? { ...request.globalFlags } : undefined,
  } satisfies CommandRequest;

  const profile = sanitizedRequest.globalFlags?.profile || getActiveProfile() || undefined;
  if (!profile) return sanitizedRequest;

  return {
    ...sanitizedRequest,
    globalFlags: {
      ...sanitizedRequest.globalFlags,
      profile,
    },
  };
}

function getRouteForRequest(request: CommandRequest): CommandRoute | undefined {
  return ROUTES.find((route) =>
    JSON.stringify(route.commandPath) === JSON.stringify(request.commandPath)
  );
}

async function executePreparedRequest(
  preparedRequest: CommandRequest,
  options: { bypassCache?: boolean } = {}
): Promise<CommandResult> {
  const route = getRouteForRequest(preparedRequest);
  const stream = route?.supportsStreaming && preparedRequest.flags?.["stream"] === true;

  if (route?.supportsCache && !options.bypassCache) {
    const cachedResult = await electrobun.rpc!.request.getCachedResult({ request: preparedRequest });
    if (cachedResult) {
      return cachedResult;
    }
  }

  return electrobun.rpc!.request.executeCommand({ request: preparedRequest, stream });
}

async function saveSettingsLocally(settings: AppSettings): Promise<void> {
  await electrobun.rpc!.request.saveSettings(settings);
  appSettings = settings;
}

function getStoredAdAccountId(profileName: string | null): string | null {
  if (!profileName || !appSettings) return null;
  return appSettings.last_ad_account_by_profile?.[profileName] ?? null;
}

async function persistSelectedAdAccount(
  profileName: string | null,
  accountId: string | null
): Promise<void> {
  if (!appSettings || !profileName || !accountId) return;
  if (appSettings.last_ad_account_by_profile?.[profileName] === accountId) return;

  await saveSettingsLocally({
    ...appSettings,
    last_ad_account_by_profile: {
      ...(appSettings.last_ad_account_by_profile ?? {}),
      [profileName]: accountId,
    },
  });
}

function mergeIgAccounts(seed: IgAccount[], discovered: IgAccount[]): IgAccount[] {
  const merged = new Map<string, IgAccount>();

  for (const account of [...seed, ...discovered]) {
    if (!account.id) continue;
    const existing = merged.get(account.id);
    merged.set(account.id, {
      id: account.id,
      username: account.username || existing?.username || account.id,
      name: account.name || existing?.name,
    });
  }

  return Array.from(merged.values());
}

function seedIgAccountsForProfile(profileName: string | null): IgAccount[] {
  if (!profileName) return [];
  const profile = authProfiles.find((item) => item.name === profileName);
  if (!profile?.igUserId) return [];

  return [
    {
      id: profile.igUserId,
      username: profile.igUserId,
      name: profile.name,
    },
  ];
}

async function hydrateIgAccounts(
  profileName: string,
  accounts: IgAccount[]
): Promise<IgAccount[]> {
  const enriched = await Promise.all(
    accounts.map(async (account) => {
      if (!account.id) return account;
      try {
        const result = await executePreparedRequest(
          enrichRequest({
            commandPath: ["api", "get"],
            args: [`/${account.id}`],
            flags: { fields: "id,username,name" },
            globalFlags: { profile: profileName, output: "json" },
          })
        );
        const data = getData(result);
        return {
          id: data?.id || account.id,
          username: data?.username || account.username || account.id,
          name: data?.name || account.name,
        } satisfies IgAccount;
      } catch {
        return account;
      }
    })
  );

  return mergeIgAccounts([], enriched);
}

async function resolveProfilesAndContext(): Promise<void> {
  if (!appSettings || !cliAvailable) {
    setProfiles([], null);
    setAdAccounts([]);
    setIgAccounts([]);
    updateStatusProfile(getProfileStatusLabel());
    return;
  }

  const profileResult = await electrobun.rpc!.request.listProfiles({});
  authProfiles = parseAuthProfiles(profileResult);

  const resolvedProfile = resolveDefaultProfile(appSettings.default_profile, authProfiles);
  setProfiles(authProfiles.map((profile) => ({ name: profile.name })), resolvedProfile);

  if (resolvedProfile && resolvedProfile !== appSettings.default_profile) {
    await saveSettingsLocally({ ...appSettings, default_profile: resolvedProfile });
  }

  updateStatusProfile(getProfileStatusLabel());
  await reloadProfileContext(getActiveProfile());
}

async function reloadProfileContext(profileName: string | null): Promise<void> {
  setAdAccounts([]);

  const seededIgAccounts = seedIgAccountsForProfile(profileName);
  setIgAccounts(seededIgAccounts);
  updateStatusProfile(getProfileStatusLabel());

  if (!cliAvailable || !profileName) {
    return;
  }

  try {
    const result = await executePreparedRequest(
      enrichRequest({
        commandPath: ["insights", "accounts", "list"],
        globalFlags: { profile: profileName, output: "json" },
      })
    );
    const data = getData(result);
    const accounts: any[] = Array.isArray(data) ? data : data ? [data] : [];
    const normalizedAccounts = accounts
      .map((account: any) => ({
        id: account.account_id || account.id || "",
        name: account.name || "Unnamed",
        currency: account.currency,
        timezone: account.timezone_name,
      }))
      .filter((account) => account.id);

    const restoredAccountId = getStoredAdAccountId(profileName);
    const resolvedAccountId =
      normalizedAccounts.find((account) => account.id === restoredAccountId)?.id ??
      normalizedAccounts[0]?.id ??
      null;

    setAdAccounts(normalizedAccounts, resolvedAccountId);

    if (resolvedAccountId) {
      await persistSelectedAdAccount(profileName, resolvedAccountId);
    }
  } catch {
    setAdAccounts([]);
  }

  try {
    const igResult = await executePreparedRequest(
      enrichRequest({
        commandPath: ["auth", "discover"],
        flags: { mode: "ig" },
        globalFlags: { profile: profileName, output: "json" },
      })
    );
    const igData = getData(igResult);
    const igRows: any[] = Array.isArray(igData?.instagram_accounts)
      ? igData.instagram_accounts
      : Array.isArray(igData)
        ? igData
        : [];
    const discoveredIgAccounts = igRows
      .filter((account: any) => account.instagram_business_account || account.ig_user_id || account.username)
      .map((account: any) => ({
        id: account.instagram_business_account?.id || account.ig_user_id || account.id || "",
        username: account.username || account.page_name || account.name || account.ig_user_id || "",
        name: account.name || account.page_name,
      }))
      .filter((account: IgAccount) => account.id);

    const hydratedIgAccounts = await hydrateIgAccounts(profileName, discoveredIgAccounts);
    setIgAccounts(mergeIgAccounts(seededIgAccounts, hydratedIgAccounts));
  } catch {
    setIgAccounts(seededIgAccounts);
  }
}

function refreshVisibleView(): void {
  if (!cliAvailable) {
    showMetaCliSetup();
    return;
  }

  if (currentGroupId) {
    showNavGroup(currentGroupId);
    return;
  }
  showWelcome();
}

async function handleProfileChange(profileName: string | null): Promise<void> {
  if (!appSettings) return;

  updateStatusProfile(getProfileStatusLabel());

  await saveSettingsLocally({
    ...appSettings,
    default_profile: profileName ?? "",
  });

  await reloadProfileContext(profileName);
  refreshVisibleView();
}

async function handleAdAccountChange(accountId: string | null): Promise<void> {
  await persistSelectedAdAccount(getActiveProfile(), accountId);
}

function handleModeChange(mode: UiMode): void {
  if (!cliAvailable) {
    showMetaCliSetup();
    return;
  }

  renderWelcomeGrid();

  if (currentGroupId && !isGroupVisible(currentGroupId, mode)) {
    const fallbackGroupId = getFirstVisibleGroupId(mode);
    if (fallbackGroupId) {
      navigateTo(fallbackGroupId);
      return;
    }
    showWelcome();
    return;
  }

  refreshVisibleView();
}

// File picker
setFilePickerFn(async () => {
  const result = await electrobun.rpc!.request.pickFile({});
  return result.paths[0] || null;
});

// ── Boot ─────────────────────────────────────────────────

async function boot() {
  initSidebar(
    (groupId) => showNavGroup(groupId),
    {
      onProfileChange: (profileName) => {
        void handleProfileChange(profileName);
      },
      onModeChange: (mode) => {
        handleModeChange(mode);
      },
      onAdAccountChange: (accountId) => {
        void handleAdAccountChange(accountId);
      },
    }
  );
  renderWelcomeGrid();

  try {
    appSettings = await electrobun.rpc!.request.getSettings({});
    applyThemePreference();
    setSidebarCollapsed(appSettings.sidebar_collapsed, async (collapsed) => {
      if (appSettings) {
        await saveSettingsLocally({ ...appSettings, sidebar_collapsed: collapsed });
      }
    });
    await refreshCliState();
    await resolveProfilesAndContext();

    if (!cliAvailable) {
      showMetaCliSetup();
    }

    // Auto-check for app updates (non-blocking)
    electrobun.rpc!.request.checkForUpdate({}).then((updateResult: { updateAvailable: boolean; error: string }) => {
      if (updateResult.updateAvailable && !updateResult.error) {
        showToast("Update available — open Settings to install", "info");
      }
    }).catch((err) => { console.warn("[updater] boot check failed:", err); });
  } catch (err) {
    console.error("Boot error:", err);
  }

  // Populate icon buttons
  document.getElementById("settings-icon")!.innerHTML = iconSettings(16);
  document.getElementById("btn-ai-chat")!.innerHTML = iconSparkles(16);
  document.getElementById("btn-history")!.innerHTML = iconClock(16);
  document.getElementById("btn-save-query")!.innerHTML = iconBookmark(16);

  document.getElementById("btn-settings")!.addEventListener("click", showSettings);
  document.getElementById("btn-ai-chat")!.addEventListener("click", () => {
    aiChatDrawer.toggle();
  });
  document.getElementById("btn-history")!.addEventListener("click", showHistory);
  document.getElementById("btn-save-query")!.addEventListener("click", handleSaveQuery);
  document.addEventListener("keydown", handleGlobalKeydown);
  void aiChatDrawer.boot();
}

function handleGlobalKeydown(event: KeyboardEvent): void {
  const target = event.target as HTMLElement | null;
  const isEditableTarget =
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    Boolean(target?.closest("[contenteditable='true']"));

  const modalOpen = document.getElementById("modal-overlay")?.style.display === "flex";
  if (modalOpen) return;

  if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "a") {
    event.preventDefault();
    aiChatDrawer.toggle();
    return;
  }

  if (isEditableTarget) return;
}

// ── Welcome Grid ─────────────────────────────────────────

function renderWelcomeGrid() {
  welcomeGrid.innerHTML = "";
  for (const group of NAV_GROUPS.filter((item) => isGroupVisible(item.id))) {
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
  if (!ensureMetaCliAvailable()) {
    return createMissingMetaCliResult();
  }

  const internalRequest = request as InternalCommandRequest;
  const silent = Boolean(internalRequest.__silent);
  const bypassCache = Boolean(internalRequest.__bypassCache);
  const preparedRequest = enrichRequest(request);
  lastRequest = preparedRequest;
  const result = await executePreparedRequest(preparedRequest, { bypassCache });
  lastResult = result;
  updateStatusFromResult(result);

  if (silent) {
    return result;
  }

  if (isSuccess(result)) {
    showToast(`${preparedRequest.commandPath.join(" ")} completed`, "success");
  } else {
    showToast(`Error: ${getErrorMessage(result) || "Command failed"}`, "error");
  }

  return result;
}

async function resolveMediaAsset(url: string): Promise<string | null> {
  const normalizedUrl = url.trim();
  if (!normalizedUrl) return null;

  const existingRequest = mediaAssetRequests.get(normalizedUrl);
  if (existingRequest) {
    return existingRequest;
  }

  const request = electrobun.rpc!.request
    .getMediaAsset({ url: normalizedUrl })
    .then((response) => response.dataUrl)
    .catch(() => null)
    .finally(() => {
      mediaAssetRequests.delete(normalizedUrl);
    });

  mediaAssetRequests.set(normalizedUrl, request);
  return request;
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
type SpecializedPanelRenderer = (container: HTMLElement) => void | (() => void);

const SPECIALIZED_PANELS: Record<string, SpecializedPanelRenderer> = {
  auth: (c) => renderAuthPanel(c, panelExecute),
  api: (c) => renderApiPanel(c, panelExecute),
  "campaign-explorer": (c) =>
    renderCampaignExplorerPanel(c, panelExecute, {
      setBreadcrumb: setBreadcrumbSegments,
    }),
  campaigns: (c) => renderCampaignsPanel(c, panelExecute),
  insights: (c) => renderInsightsPanel(c, panelExecute, panelExport),
  "ad-sets": (c) => renderAdsetsPanel(c, panelExecute),
  ads: (c) => renderAdsPanel(c, panelExecute),
  creatives: (c) => renderCreativesPanel(c, panelExecute),
  audiences: (c) => renderAudiencesPanel(c, panelExecute),
  instagram: (c) => renderInstagramPanel(c, panelExecute, resolveMediaAsset),
  inbox: (c) => renderInboxPanel(c, panelExecute),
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
  if (!cliAvailable) {
    showMetaCliSetup();
    return;
  }

  if (!isGroupVisible(groupId)) {
    const fallbackGroupId = getFirstVisibleGroupId();
    if (fallbackGroupId) {
      navigateTo(fallbackGroupId);
    } else {
      showWelcome();
    }
    return;
  }

  const group = getNavGroup(groupId);
  if (!group) return;

  currentGroupId = groupId;
  const routes = getRoutesForGroup(group.label);
  currentRouteId = routes[0]?.routeId || null;
  lastResult = null;

  cleanupCurrentPanel?.();
  cleanupCurrentPanel = null;
  updateBreadcrumb(group.label);

  // Use specialized panel if available, otherwise generic
  if (SPECIALIZED_PANELS[groupId]) {
    mainBody.innerHTML = "";
    cleanupCurrentPanel = SPECIALIZED_PANELS[groupId](mainBody) ?? null;
  } else {
    renderGroupPanel(group, routes);
  }
}

function updateBreadcrumb(label: string, sub?: string) {
  const segments: BreadcrumbSegment[] = [];
  if (label) {
    segments.push({ label });
  }
  if (sub) {
    segments.push({ label: sub });
  }
  setBreadcrumbSegments(segments);
}

function setBreadcrumbSegments(segments: BreadcrumbSegment[]): void {
  let html = `<span class="breadcrumb-home" data-breadcrumb-home="true" title="Home">${iconHome(14)}</span>`;
  for (const [index, segment] of segments.entries()) {
    const isLast = index === segments.length - 1;
    const classes = ["breadcrumb-segment"];
    if (isLast) classes.push("breadcrumb-current");
    if (segment.onClick) classes.push("breadcrumb-link");
    html += `<span class="breadcrumb-sep">/</span><span class="${classes.join(" ")}" data-breadcrumb-index="${index}">${escapeHtml(segment.label)}</span>`;
  }
  breadcrumb.innerHTML = html;
  breadcrumb.querySelector("[data-breadcrumb-home='true']")?.addEventListener("click", showWelcome);

  for (const [index, segment] of segments.entries()) {
    if (!segment.onClick) continue;
    breadcrumb
      .querySelector(`[data-breadcrumb-index="${index}"]`)
      ?.addEventListener("click", segment.onClick);
  }
}

function showMetaCliSetup(): void {
  cleanupCurrentPanel?.();
  cleanupCurrentPanel = null;
  currentGroupId = null;
  currentRouteId = null;
  lastResult = null;
  lastRequest = null;
  clearActive();
  clearStatus();
  updateBreadcrumb("Setup");

  const configuredPath = appSettings?.metacli_path?.trim() || "meta";

  mainBody.innerHTML = `
    <div class="panel setup-panel">
      <div class="setup-card">
        <div class="setup-eyebrow">Required dependency</div>
        <h2 class="panel-title">Install metacli before using Marketing Monitor</h2>
        <p class="panel-description">
          This app shells out to the <code>meta</code> binary for every command. Install it once,
          then Marketing Monitor can detect and reuse that binary on this Mac.
        </p>
        <div class="setup-command-block">
          <div class="setup-command-label">Manual install or update</div>
          <code class="setup-command">${escapeHtml(METACLI_INSTALL_COMMAND)}</code>
        </div>
        <div class="setup-command-block">
          <div class="setup-command-label">Manual schema sync</div>
          <code class="setup-command">${escapeHtml(METACLI_SCHEMA_SYNC_COMMAND)}</code>
        </div>
        <div class="setup-meta">
          <div class="setup-meta-row">
            <span>Configured path</span>
            <code>${escapeHtml(configuredPath)}</code>
          </div>
          <div class="setup-meta-row">
            <span>Platform</span>
            <span>macOS only release for now</span>
          </div>
        </div>
        <div class="form-actions">
          <button class="btn btn-primary" id="setup-install-metacli">Install / Update metacli</button>
          <button class="btn btn-secondary" id="setup-recheck-metacli">Recheck</button>
          <button class="btn btn-secondary" id="setup-open-settings">Open Settings</button>
        </div>
        <p class="form-help mt-sm">
          The in-app installer runs both steps automatically. If you install manually, run both commands
          before clicking <code>Recheck</code>. If you already have <code>meta</code>, use Settings to point
          Marketing Monitor at that binary directly.
        </p>
      </div>
    </div>
  `;

  const installButton = document.getElementById("setup-install-metacli") as HTMLButtonElement | null;
  installButton?.addEventListener("click", async () => {
    await installOrUpdateMetaCli(installButton);
    if (cliAvailable) {
      showWelcome();
    } else {
      showMetaCliSetup();
    }
  });

  document.getElementById("setup-recheck-metacli")?.addEventListener("click", async () => {
    await refreshCliState();
    await resolveProfilesAndContext();
    if (cliAvailable) {
      showWelcome();
    } else {
      showMetaCliSetup();
    }
  });

  document.getElementById("setup-open-settings")?.addEventListener("click", () => {
    void showSettings();
  });
}

function showWelcome() {
  if (!cliAvailable) {
    showMetaCliSetup();
    return;
  }

  cleanupCurrentPanel?.();
  cleanupCurrentPanel = null;
  currentGroupId = null;
  currentRouteId = null;
  lastResult = null;
  clearActive();
  clearStatus();
  renderWelcomeGrid();
  setBreadcrumbSegments([]);
  mainBody.innerHTML = "";
  mainBody.appendChild(welcomePanel);
  welcomePanel.style.display = "";
}

// ── Group Panel ──────────────────────────────────────────

function renderGroupPanel(group: NavGroup, routes: CommandRoute[]) {
  cleanupCurrentPanel?.();
  cleanupCurrentPanel = null;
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

function escapeHtml(value: string): string {
  const div = document.createElement("div");
  div.textContent = value;
  return div.innerHTML;
}

function escapeHtmlAttribute(value: string): string {
  return escapeHtml(value).replace(/"/g, "&quot;");
}

// ── Command Execution ────────────────────────────────────

async function handleExecute(request: CommandRequest) {
  if (!ensureMetaCliAvailable()) {
    return;
  }

  if (isExecuting) return;
  isExecuting = true;
  const preparedRequest = enrichRequest(request);
  lastRequest = preparedRequest;

  const resultContainer = document.getElementById("result-container");
  if (resultContainer) {
    resultContainer.innerHTML = `<div class="result-section"><div class="flex items-center gap-sm" style="padding:20px"><div class="spinner"></div><span class="text-muted">Executing ${preparedRequest.commandPath.join(" ")}...</span></div></div>`;
  }

  const route = getCurrentRoute();
  const stream = route?.supportsStreaming && preparedRequest.flags?.["stream"] === true;

  try {
    const result = await electrobun.rpc!.request.executeCommand({ request: preparedRequest, stream });
    lastResult = result;
    isExecuting = false;

    if (resultContainer) renderResult(resultContainer, result);
    updateStatusFromResult(result);

    if (isSuccess(result)) {
      showToast(`${preparedRequest.commandPath.join(" ")} completed`, "success");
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
              if (!isGroupVisible(group.id)) {
                showToast("Switch to Power User mode to reopen that command", "warning");
                return;
              }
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
    const [settings, cliInfo, appVersionInfo] = await Promise.all([
      electrobun.rpc!.request.getSettings({}),
      electrobun.rpc!.request.getMetaCLIInfo({}),
      electrobun.rpc!.request.getAppVersion({}).catch(() => ({ version: "dev", channel: "dev" })),
    ]);
    appSettings = settings;
    const panel = document.createElement("div");
    panel.className = "panel settings-panel";
    const resolvedPath = cliInfo.path || settings.metacli_path || "meta";
    const cliStatusLabel = cliInfo.available ? "Installed" : "Install required";
    const cliVersionLabel = cliInfo.version || "Unknown";
    const installButtonLabel = cliInfo.available ? "Install / Update metacli" : "Install metacli";

    panel.innerHTML = `
      <h2 class="panel-title">Settings</h2>
      <div class="settings-group">
        <div class="settings-group-title">metacli Status</div>
        <div class="settings-status-card">
          <div class="settings-status-header">
            <span class="settings-status-badge ${cliInfo.available ? "ok" : "warning"}">${cliStatusLabel}</span>
            <span class="text-muted">${cliInfo.available ? "Ready for commands" : "Required before commands can run"}</span>
          </div>
          <div class="settings-status-row">
            <span>Resolved binary</span>
            <code>${escapeHtml(resolvedPath)}</code>
          </div>
          <div class="settings-status-row">
            <span>Version</span>
            <span>${escapeHtml(cliVersionLabel)}</span>
          </div>
          <div class="settings-status-row">
            <span>Installer command</span>
            <code>${escapeHtml(METACLI_INSTALL_COMMAND)}</code>
          </div>
          <div class="settings-status-row">
            <span>Schema sync command</span>
            <code>${escapeHtml(METACLI_SCHEMA_SYNC_COMMAND)}</code>
          </div>
        </div>
        <div class="form-actions mt-sm">
          <button class="btn btn-secondary" id="s-install-metacli">${installButtonLabel}</button>
          <button class="btn btn-secondary" id="s-recheck-metacli">Recheck</button>
        </div>
        <div class="form-help">Marketing Monitor can install or update metacli with Go, sync schema packs, then lock onto the resolved binary path.</div>
      </div>
      <div class="settings-group mt-lg">
        <div class="settings-group-title">CLI Configuration</div>
        <div class="form-row">
          <label class="form-label" for="s-metacli-path">Meta CLI Path</label>
          <input class="form-input" id="s-metacli-path" value="${escapeHtmlAttribute(settings.metacli_path)}" placeholder="meta" />
          <div class="form-help">Use <code>meta</code>, an absolute binary path, or click install to manage it here.</div>
        </div>
        <div class="form-row mt-sm">
          <label class="form-label" for="s-default-profile">Default Profile</label>
          <input class="form-input" id="s-default-profile" value="${escapeHtmlAttribute(settings.default_profile)}" placeholder="default" />
        </div>
      </div>
      <div class="settings-group mt-lg">
        <div class="settings-group-title">Appearance</div>
        <div class="form-row">
          <label class="form-label form-label-inline" for="s-tray-enabled">
            <input type="checkbox" id="s-tray-enabled" ${settings.tray_enabled ? "checked" : ""} />
            Menu bar icon
          </label>
          <div class="form-help">Show a tray icon in the macOS menu bar for quick access.</div>
        </div>
      </div>
      <div class="settings-group mt-lg">
        <div class="settings-group-title">App Updates</div>
        <div class="settings-status-card">
          <div class="settings-status-row">
            <span>Version</span>
            <span>${escapeHtml(appVersionInfo.version)}</span>
          </div>
          <div class="settings-status-row">
            <span>Channel</span>
            <span>${escapeHtml(appVersionInfo.channel)}</span>
          </div>
        </div>
        <div id="update-result" class="mt-sm"></div>
        <div id="update-progress-text" class="form-help mt-sm"></div>
        <div class="form-actions mt-sm">
          <button class="btn btn-secondary" id="s-check-update">Check for Updates</button>
        </div>
      </div>
      <div class="form-actions">
        <button class="btn btn-primary" id="s-save">Save Settings</button>
      </div>
    `;

    mainBody.innerHTML = "";
    mainBody.appendChild(panel);

    // Replay last update progress into the freshly-rendered element
    if (lastUpdateStatus) {
      const progressEl = document.getElementById("update-progress-text");
      if (progressEl) {
        const suffix = lastUpdateStatus.progress != null
          ? ` (${Math.round(lastUpdateStatus.progress * 100)}%)`
          : "";
        progressEl.textContent = `${lastUpdateStatus.message}${suffix}`;
      }
    }

    document.getElementById("s-install-metacli")?.addEventListener("click", async () => {
      const button = document.getElementById("s-install-metacli") as HTMLButtonElement | null;
      await installOrUpdateMetaCli(button ?? undefined);
      await showSettings();
    });

    document.getElementById("s-recheck-metacli")?.addEventListener("click", async () => {
      await refreshCliState();
      await resolveProfilesAndContext();
      await showSettings();
    });

    document.getElementById("s-check-update")?.addEventListener("click", async () => {
      const btn = document.getElementById("s-check-update") as HTMLButtonElement;
      const resultEl = document.getElementById("update-result")!;
      btn.disabled = true;
      btn.textContent = "Checking\u2026";
      resultEl.innerHTML = "";

      try {
        const info = await electrobun.rpc!.request.checkForUpdate({});
        if (info.error) {
          const card = document.createElement("div");
          card.className = "settings-status-card";
          const badge = document.createElement("span");
          badge.className = "settings-status-badge warning";
          badge.textContent = info.error;
          card.appendChild(badge);
          resultEl.appendChild(card);
          btn.textContent = "Check for Updates";
          btn.disabled = false;
        } else if (info.updateAvailable) {
          const card = document.createElement("div");
          card.className = "settings-status-card";
          const header = document.createElement("div");
          header.className = "settings-status-header";
          const badge = document.createElement("span");
          badge.className = "settings-status-badge ok";
          badge.textContent = "Update available";
          const version = document.createElement("span");
          version.className = "text-muted";
          version.textContent = info.version || info.hash.slice(0, 8);
          header.appendChild(badge);
          header.appendChild(version);
          card.appendChild(header);
          resultEl.appendChild(card);

          const actions = document.createElement("div");
          actions.className = "form-actions mt-sm";
          const dlBtn = document.createElement("button");
          dlBtn.className = "btn btn-primary";
          dlBtn.textContent = "Download & Install";
          actions.appendChild(dlBtn);
          resultEl.appendChild(actions);

          btn.textContent = "Check for Updates";
          btn.disabled = false;
          dlBtn.addEventListener("click", async () => {
            btn.disabled = true;
            dlBtn.disabled = true;
            dlBtn.textContent = "Downloading\u2026";
            try {
              const dlResult = await electrobun.rpc!.request.downloadUpdate({});
              if (dlResult.error) {
                showToast(`Update error: ${dlResult.error}`, "error");
                dlBtn.textContent = "Download & Install";
                dlBtn.disabled = false;
                btn.disabled = false;
              } else if (dlResult.updateReady) {
                dlBtn.textContent = "Restart to Update";
                dlBtn.disabled = false;
                dlBtn.addEventListener("click", async () => {
                  dlBtn.disabled = true;
                  dlBtn.textContent = "Restarting\u2026";
                  const applyResult = await electrobun.rpc!.request.applyUpdate({});
                  if (!applyResult.success) {
                    showToast(`Restart failed: ${applyResult.error}`, "error");
                    dlBtn.textContent = "Restart to Update";
                    dlBtn.disabled = false;
                  }
                }, { once: true });
              }
            } catch (err: any) {
              showToast(`Download failed: ${err.message}`, "error");
              dlBtn.textContent = "Download & Install";
              dlBtn.disabled = false;
              btn.disabled = false;
            }
          }, { once: true });
        } else {
          const card = document.createElement("div");
          card.className = "settings-status-card";
          const badge = document.createElement("span");
          badge.className = "settings-status-badge ok";
          badge.textContent = "You're on the latest version";
          card.appendChild(badge);
          resultEl.appendChild(card);
          btn.textContent = "Check for Updates";
          btn.disabled = false;
        }
      } catch (err: any) {
        showToast(`Update check failed: ${err.message}`, "error");
        btn.textContent = "Check for Updates";
        btn.disabled = false;
      }
    });

    document.getElementById("s-save")!.addEventListener("click", async () => {
      const newSettings: AppSettings = {
        metacli_path: (document.getElementById("s-metacli-path") as HTMLInputElement).value.trim() || "meta",
        default_profile: (document.getElementById("s-default-profile") as HTMLInputElement).value.trim() || "default",
        theme: appSettings?.theme ?? "auto",
        sidebar_collapsed: appSettings?.sidebar_collapsed ?? false,
        last_ad_account_by_profile: appSettings?.last_ad_account_by_profile ?? {},
        tray_enabled: (document.getElementById("s-tray-enabled") as HTMLInputElement).checked,
      };
      try {
        await saveSettingsLocally(newSettings);
        await refreshCliState();
        await resolveProfilesAndContext();
        showToast("Settings saved", "success");
        await showSettings();
      } catch (err: any) {
        showToast(`Failed to save: ${err.message}`, "error");
      }
    });
  } catch (err: any) {
    showToast(`Failed to load settings: ${err.message}`, "error");
  }
}

// ── Boot ─────────────────────────────────────────────────

boot();
