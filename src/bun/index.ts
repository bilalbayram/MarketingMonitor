import {
  BrowserView,
  BrowserWindow,
  Utils,
  ApplicationMenu,
  Tray,
  Updater,
  type RPCSchema,
  type UpdateStatusEntry,
} from "electrobun/bun";
import { join } from "path";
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
  StandardEnvelope,
} from "../shared/types";
import { ROUTES } from "../shared/commands";
import {
  initDB,
  insertHistory,
  getHistory as dbGetHistory,
  getSavedQueries as dbGetSavedQueries,
  saveQuery as dbSaveQuery,
  deleteSavedQuery as dbDeleteSavedQuery,
  getCachedResult as dbGetCachedResult,
  setCachedResult,
  invalidateCacheForPath,
  getSettings as dbGetSettings,
  saveSettings as dbSaveSettings,
  getMediaCacheEntry,
  setMediaCacheEntry,
} from "./db";
import { executeCommand, cancelCommand, getMetaCLIInfo, installMetaCLI, listMetaProfiles } from "./metacli";
import { existsSync, mkdirSync, unlinkSync } from "fs";
import {
  cancelAIChatTurn,
  createEmptyAIConversation,
  deleteAIChatConversation,
  getAIChatConversation,
  getAIChatConversations,
  rebindAIChatConversation,
  renameAIChatConversation,
  respondToAIApproval,
  sendAIChatMessage,
  setAIChatEventEmitter,
} from "./ai";
import {
  clearAIAuth,
  fetchAvailableModels,
  getAIAuthInfo,
  saveAIApiKey,
  saveOAuthModelChoice,
  startOAuthFlow,
  verifyAIApiKeyConfig,
} from "./ai-auth";
import { getHomeDir } from "./runtime";

// Initialize database
initDB();

// ── Mutation detection ───────────────────────────────────

const MUTATION_TOKENS = new Set([
  "create", "update", "delete", "pause", "resume", "clone",
  "upload", "upload-video", "upload-items", "batch-items",
  "approve", "cutover", "set", "rotate", "sync", "cleanup",
]);

function isMutation(commandPath: string[]): boolean {
  return commandPath.some((token) => MUTATION_TOKENS.has(token));
}

function shouldCache(route: CommandRoute | undefined): boolean {
  return route?.supportsCache === true;
}

function getCacheTtlMinutes(request: CommandRequest): number {
  if (request.commandPath[0] === "api" && request.commandPath[1] === "get") {
    return 60;
  }
  if (request.commandPath[0] === "insights") {
    return 15;
  }
  if (request.commandPath[0] === "auth") {
    return 10;
  }
  return 30;
}

function resolveStoredProfile(defaultProfile: string, availableProfiles: string[]): string | null {
  const normalized = defaultProfile.trim();
  if (normalized && availableProfiles.includes(normalized)) {
    return normalized;
  }
  if (availableProfiles.length === 1) {
    return availableProfiles[0];
  }
  return null;
}

function withProfile(request: CommandRequest, profile: string): CommandRequest {
  return {
    ...request,
    globalFlags: {
      ...request.globalFlags,
      profile,
    },
  };
}

function isProfileRequiredResult(result: CommandResult): boolean {
  return (
    result.mode === "envelope" &&
    result.envelope.success === false &&
    "error" in result.envelope &&
    Boolean(result.envelope.error?.message?.includes("profile is required"))
  );
}

function rewriteProfileRequiredResult(
  result: CommandResult,
  availableProfiles: string[]
): CommandResult {
  if (
    result.mode !== "envelope" ||
    result.envelope.contract_version !== "1.0" ||
    !("error" in result.envelope) ||
    !result.envelope.error
  ) {
    return result;
  }

  const envelope = result.envelope as StandardEnvelope;
  const envelopeError = envelope.error!;

  const profileList =
    availableProfiles.length > 0 ? ` Available profiles: ${availableProfiles.join(", ")}.` : "";

  return {
    ...result,
    envelope: {
      ...envelope,
      error: {
        ...envelopeError,
        type: envelopeError.type || "error",
        code: envelopeError.code ?? 0,
        error_subcode: envelopeError.error_subcode ?? 0,
        retryable: envelopeError.retryable ?? false,
        message: `Profile is required. Select a profile from the sidebar or set a default profile in Settings.${profileList}`,
        remediation: {
          category: "configuration",
          summary: "Choose a Meta auth profile before running account-based commands.",
          actions: availableProfiles.length > 0
            ? [`Pick one of: ${availableProfiles.join(", ")}`]
            : ["Create or discover a profile in Auth, then retry."],
        },
      },
    },
  };
}

async function prepareRequestForExecution(
  request: CommandRequest
): Promise<{ request: CommandRequest; availableProfiles: string[] }> {
  const explicitProfile = request.globalFlags?.profile?.trim();
  if (explicitProfile) {
    return { request, availableProfiles: [] };
  }

  const settings = dbGetSettings();
  const metaPath = settings.metacli_path || "meta";
  const availableProfiles = await listMetaProfiles(metaPath);
  const resolvedProfile = resolveStoredProfile(settings.default_profile, availableProfiles);

  if (!resolvedProfile) {
    return { request, availableProfiles };
  }

  if (resolvedProfile !== settings.default_profile) {
    dbSaveSettings({ ...settings, default_profile: resolvedProfile });
  }

  return {
    request: withProfile(request, resolvedProfile),
    availableProfiles,
  };
}

// ── RPC Type Definition ──────────────────────────────────

type MarketingMonitorRPC = {
  bun: RPCSchema<{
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
      aiChatListConversations: { params: {}; response: ReturnType<typeof getAIChatConversations> };
      aiChatGetConversation: { params: AIChatGetConversationParams; response: ReturnType<typeof getAIChatConversation> };
      aiChatCreateConversation: { params: AIChatCreateConversationParams; response: ReturnType<typeof createEmptyAIConversation> };
      aiChatRenameConversation: { params: AIChatRenameConversationParams; response: ReturnType<typeof renameAIChatConversation> };
      aiChatDeleteConversation: { params: AIChatDeleteConversationParams; response: { success: boolean } };
      aiChatRebindConversation: { params: AIChatRebindConversationParams; response: AIConversation };
      aiChatRespondToApproval: { params: AIChatRespondToApprovalParams; response: { success: boolean } };
      aiGetAuthInfo: { params: {}; response: AIAuthInfo };
      aiSaveApiKey: { params: Parameters<typeof saveAIApiKey>[0]; response: AIAuthInfo };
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
  }>;
  webview: RPCSchema<{
    requests: {};
    messages: {
      commandOutput: { requestId: string; line: string };
      commandComplete: { requestId: string; result: CommandResult };
      aiChatEvent: AIChatEvent;
      updateStatus: { status: string; message: string; progress?: number };
    };
  }>;
};

// ── RPC Handlers ─────────────────────────────────────────

const marketingMonitorRPC = BrowserView.defineRPC<MarketingMonitorRPC>({
  maxRequestTime: 120_000,
  handlers: {
    requests: {
      executeCommand: async ({ request, stream }) => {
        const prepared = await prepareRequestForExecution(request);
        let result = await executeCommand({ request: prepared.request, stream });

        if (isProfileRequiredResult(result)) {
          result = rewriteProfileRequiredResult(result, prepared.availableProfiles);
        }

        // Record in history
        insertHistory(prepared.request, result);

        // Cache management
        const route = ROUTES.find((r) =>
          JSON.stringify(r.commandPath) === JSON.stringify(prepared.request.commandPath)
        );

        if (isMutation(prepared.request.commandPath)) {
          invalidateCacheForPath([prepared.request.commandPath[0]]);
        } else if (shouldCache(route) && result.mode === "envelope" && result.envelope.success) {
          setCachedResult(prepared.request, result, getCacheTtlMinutes(prepared.request));
        }

        return result;
      },

      listProfiles: async () => {
        return executeCommand({
          request: { commandPath: ["auth", "list"] },
        });
      },

      getSettings: () => dbGetSettings(),

      saveSettings: (settings: AppSettings) => {
        dbSaveSettings(settings);
        syncTray(settings.tray_enabled);
        return { success: true };
      },

      pickFile: async ({ allowedTypes }) => {
        const paths = await Utils.openFileDialog({
          startingFolder: getHomeDir() || "/",
          canChooseFiles: true,
          canChooseDirectory: false,
          allowsMultipleSelection: false,
        });
        return { paths: paths.filter((p: string) => p !== "") };
      },

      exportResults: async ({ data, format, name }) => {
        const chosenPaths = await Utils.openFileDialog({
          startingFolder: getHomeDir() || "/",
          canChooseFiles: false,
          canChooseDirectory: true,
          allowsMultipleSelection: false,
        });
        if (chosenPaths[0] && chosenPaths[0] !== "") {
          const ext = format === "csv" ? "csv" : "json";
          const exportPath = join(chosenPaths[0], `${name}.${ext}`);
          await Bun.write(exportPath, data);
          return { success: true, path: exportPath };
        }
        return { success: false };
      },

      cancelCommand: ({ requestId }) => ({ success: cancelCommand(requestId) }),

      getMetaCLIInfo: async () => getMetaCLIInfo(),

      installMetaCLI: async () => installMetaCLI(),

      listCommandRoutes: () => ROUTES,

      getHistory: (params) => dbGetHistory(params),

      getSavedQueries: () => dbGetSavedQueries(),

      saveQuery: (params) => dbSaveQuery(params),

      deleteSavedQuery: ({ id }) => ({ success: dbDeleteSavedQuery(id) }),

      getCachedResult: ({ request }) => {
        const cached = dbGetCachedResult(request);
        if (!cached) return null;
        // Reconstruct the result from cached raw output
        if (cached.resultMode === "stream") {
          const lines = cached.rawOutput.trim().split("\n").filter(Boolean);
          return {
            mode: "stream" as const,
            lines: lines.map((line, index) => {
              const parsed = JSON.parse(line);
              const data =
                parsed && typeof parsed === "object" && "contract_version" in parsed
                  ? parsed.data
                  : parsed;
              return { index, data };
            }),
            rawOutput: cached.rawOutput,
            executionTimeMs: 0,
          };
        }
        return {
          mode: "envelope" as const,
          envelope: JSON.parse(cached.rawOutput),
          rawOutput: cached.rawOutput,
          executionTimeMs: 0,
        };
      },

      getMediaAsset: async ({ url }) => {
        return getMediaAsset(url);
      },

      aiChatSendMessage: (params) => sendAIChatMessage(params),

      aiChatCancelTurn: ({ turnId }) => cancelAIChatTurn(turnId),

      aiChatListConversations: () => getAIChatConversations(),

      aiChatGetConversation: ({ conversationId }) => getAIChatConversation(conversationId),

      aiChatCreateConversation: (params) => createEmptyAIConversation(params),

      aiChatRenameConversation: ({ conversationId, title }) =>
        renameAIChatConversation(conversationId, title),

      aiChatDeleteConversation: ({ conversationId }) => ({
        success: deleteAIChatConversation(conversationId),
      }),

      aiChatRebindConversation: (params) => rebindAIChatConversation(params)!,

      aiChatRespondToApproval: (params) => respondToAIApproval(params),

      aiGetAuthInfo: () => getAIAuthInfo(),

      aiSaveApiKey: (params) => saveAIApiKey(params),

      aiVerifyApiKeyConfig: (params) => verifyAIApiKeyConfig(params),

      aiClearAuth: () => {
        clearAIAuth();
        return { success: true };
      },

      aiStartOAuth: async () => startOAuthFlow(),
      aiListModels: async (params) => fetchAvailableModels(params),
      aiSaveOAuthModel: ({ model }) => saveOAuthModelChoice(model),

      checkForUpdate: async () => {
        try {
          const info = await Updater.checkForUpdate();
          return {
            updateAvailable: info?.updateAvailable ?? false,
            version: info?.version ?? "",
            hash: info?.hash ?? "",
            error: info?.error ?? "",
          };
        } catch (err: any) {
          return { updateAvailable: false, version: "", hash: "", error: err.message ?? "Unknown error" };
        }
      },

      downloadUpdate: async () => {
        try {
          await Updater.downloadUpdate();
        } catch (err: any) {
          const info = Updater.updateInfo();
          return {
            updateAvailable: info?.updateAvailable ?? false,
            updateReady: false,
            error: err.message ?? "Download failed",
          };
        }
        const info = Updater.updateInfo();
        return {
          updateAvailable: info?.updateAvailable ?? false,
          updateReady: info?.updateReady ?? false,
          error: info?.error ?? "",
        };
      },

      applyUpdate: async () => {
        try {
          await Updater.applyUpdate();
          return { success: true, error: "" };
        } catch (err: any) {
          return { success: false, error: err.message ?? "Apply failed" };
        }
      },

      getAppVersion: async () => {
        try {
          const version = await Updater.localInfo.version();
          const channel = await Updater.localInfo.channel();
          return { version, channel };
        } catch {
          return { version: "dev", channel: "dev" };
        }
      },
    },
    messages: {},
  },
});

// ── Application Menu ─────────────────────────────────────

ApplicationMenu.setApplicationMenu([
  {
    label: "File",
    submenu: [
      { label: "Settings", action: "settings", accelerator: "CmdOrCtrl+," },
      { label: "Check for Updates\u2026", action: "check-updates" },
      { type: "divider" },
      { role: "quit" },
    ],
  },
  {
    label: "Edit",
    submenu: [
      { role: "undo" },
      { role: "redo" },
      { type: "divider" },
      { role: "cut" },
      { role: "copy" },
      { role: "paste" },
      { role: "selectAll" },
    ],
  },
  {
    label: "View",
    submenu: [
      { label: "Toggle JSON View", action: "toggle-json", accelerator: "CmdOrCtrl+J" },
      { type: "divider" },
      { label: "Developer Tools", action: "devtools", accelerator: "CmdOrCtrl+Shift+I" },
    ],
  },
  {
    label: "Commands",
    submenu: [
      { label: "Re-run Last", action: "rerun", accelerator: "CmdOrCtrl+R" },
      { label: "History", action: "history", accelerator: "CmdOrCtrl+H" },
    ],
  },
]);

ApplicationMenu.on("application-menu-clicked", async (event: any) => {
  if (event?.action === "check-updates") {
    try {
      const info = await Updater.checkForUpdate();
      const msg = info?.updateAvailable
        ? `Update available (${info.version || info.hash?.slice(0, 8) || "new version"}). Open Settings to install.`
        : "You're on the latest version.";
      mainWindow?.webview?.rpc?.send.updateStatus({
        status: info?.updateAvailable ? "update-available" : "up-to-date",
        message: msg,
      });
    } catch (err: any) {
      mainWindow?.webview?.rpc?.send.updateStatus({
        status: "error",
        message: `Update check failed: ${err.message ?? "Unknown error"}`,
      });
    }
  }
});

// ── Tray ─────────────────────────────────────────────────

let tray: Tray | null = null;

function enableTray(): void {
  if (tray) return;
  tray = new Tray({ title: "MM" });
  tray.setMenu([
    { type: "normal", label: "Show Window", action: "show-window" },
    { type: "normal", label: "Validate Auth", action: "validate-auth" },
    { type: "divider" },
    { type: "normal", label: "Quit", action: "quit" },
  ]);
}

function disableTray(): void {
  if (!tray) return;
  tray.remove();
  tray = null;
}

function syncTray(enabled: boolean): void {
  if (enabled) enableTray();
  else disableTray();
}

// Initialize tray based on saved setting
syncTray(dbGetSettings().tray_enabled);

// ── Window ───────────────────────────────────────────────

let mainWindow: BrowserWindow<typeof marketingMonitorRPC>;

mainWindow = new BrowserWindow({
  title: "Marketing Monitor",
  url: "views://mainview/index.html",
  rpc: marketingMonitorRPC,
  frame: {
    width: 1200,
    height: 800,
    x: 100,
    y: 100,
  },
});

setAIChatEventEmitter((event) => {
  mainWindow?.webview?.rpc?.send.aiChatEvent(event);
});

Updater.onStatusChange((entry: UpdateStatusEntry) => {
  mainWindow?.webview?.rpc?.send.updateStatus({
    status: entry.status,
    message: entry.message,
    progress: entry.details?.progress,
  });
});

console.log("Marketing Monitor started!");
console.log(`Data directory: ${Utils.paths.userData}`);

const MEDIA_CACHE_DIR = join(Utils.paths.userData, "media-cache");

function ensureMediaCacheDir(): void {
  if (!existsSync(MEDIA_CACHE_DIR)) {
    mkdirSync(MEDIA_CACHE_DIR, { recursive: true });
  }
}

async function getMediaAsset(url: string): Promise<{ dataUrl: string | null; cached: boolean }> {
  try {
    ensureMediaCacheDir();

    const cachedEntry = getMediaCacheEntry(url);
    if (cachedEntry && existsSync(cachedEntry.filePath)) {
      return {
        dataUrl: await fileToDataUrl(cachedEntry.filePath, cachedEntry.contentType),
        cached: true,
      };
    }

    if (cachedEntry && !existsSync(cachedEntry.filePath)) {
      try {
        unlinkSync(cachedEntry.filePath);
      } catch {
        // Ignore missing files while healing cache state.
      }
    }

    const response = await fetch(url);
    if (!response.ok) {
      return { dataUrl: null, cached: false };
    }

    const contentType = response.headers.get("content-type") || guessContentType(url);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const targetPath = join(MEDIA_CACHE_DIR, `${hashValue(url)}${extensionFor(contentType, url)}`);

    await Bun.write(targetPath, bytes);
    setMediaCacheEntry(url, targetPath, contentType, 60 * 24 * 30);

    return {
      dataUrl: buildDataUrl(bytes, contentType),
      cached: false,
    };
  } catch {
    return { dataUrl: null, cached: false };
  }
}

async function fileToDataUrl(filePath: string, contentType: string | null): Promise<string | null> {
  try {
    const bytes = new Uint8Array(await Bun.file(filePath).arrayBuffer());
    return buildDataUrl(bytes, contentType || guessContentType(filePath));
  } catch {
    return null;
  }
}

function buildDataUrl(bytes: Uint8Array, contentType: string | null): string {
  return `data:${contentType || "application/octet-stream"};base64,${Buffer.from(bytes).toString("base64")}`;
}

function hashValue(input: string): string {
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(input);
  return hasher.digest("hex");
}

function extensionFor(contentType: string | null, url: string): string {
  if (contentType?.includes("jpeg")) return ".jpg";
  if (contentType?.includes("png")) return ".png";
  if (contentType?.includes("webp")) return ".webp";
  if (contentType?.includes("gif")) return ".gif";
  if (contentType?.includes("mp4")) return ".mp4";

  try {
    const pathname = new URL(url).pathname;
    const lastDot = pathname.lastIndexOf(".");
    if (lastDot !== -1) {
      return pathname.slice(lastDot);
    }
  } catch {
    // Ignore URL parsing failures and fall back to generic extension.
  }

  return ".bin";
}

function guessContentType(url: string): string {
  const normalized = url.toLowerCase();
  if (normalized.endsWith(".jpg") || normalized.endsWith(".jpeg")) return "image/jpeg";
  if (normalized.endsWith(".png")) return "image/png";
  if (normalized.endsWith(".webp")) return "image/webp";
  if (normalized.endsWith(".gif")) return "image/gif";
  if (normalized.endsWith(".mp4")) return "video/mp4";
  return "application/octet-stream";
}
