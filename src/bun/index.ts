import {
  BrowserView,
  BrowserWindow,
  Utils,
  ApplicationMenu,
  Tray,
  type RPCSchema,
} from "electrobun/bun";
import { join } from "path";
import type {
  CommandRequest,
  CommandResult,
  CommandRoute,
  AppSettings,
  HistoryEntry,
  SavedQuery,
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
} from "./db";
import { executeCommand, cancelCommand, getMetaCLIInfo } from "./metacli";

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
  }>;
  webview: RPCSchema<{ requests: {}; messages: {} }>;
};

// ── RPC Handlers ─────────────────────────────────────────

const marketingMonitorRPC = BrowserView.defineRPC<MarketingMonitorRPC>({
  maxRequestTime: 120_000,
  handlers: {
    requests: {
      executeCommand: async ({ request, stream }) => {
        const result = await executeCommand({ request, stream });

        // Record in history
        insertHistory(request, result);

        // Cache management
        const route = ROUTES.find((r) =>
          JSON.stringify(r.commandPath) === JSON.stringify(request.commandPath)
        );

        if (isMutation(request.commandPath)) {
          invalidateCacheForPath([request.commandPath[0]]);
        } else if (shouldCache(route) && result.mode === "envelope" && result.envelope.success) {
          setCachedResult(request, result);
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
        return { success: true };
      },

      pickFile: async ({ allowedTypes }) => {
        const paths = await Utils.openFileDialog({
          startingFolder: Bun.env["HOME"] || "/",
          canChooseFiles: true,
          canChooseDirectory: false,
          allowsMultipleSelection: false,
        });
        return { paths: paths.filter((p: string) => p !== "") };
      },

      exportResults: async ({ data, format, name }) => {
        const chosenPaths = await Utils.openFileDialog({
          startingFolder: Bun.env["HOME"] || "/",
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
            lines: lines.map((l, i) => ({ index: i, data: JSON.parse(l) })),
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

// ── Tray ─────────────────────────────────────────────────

const tray = new Tray({ title: "MM" });
tray.setMenu([
  { type: "normal", label: "Show Window", action: "show-window" },
  { type: "normal", label: "Validate Auth", action: "validate-auth" },
  { type: "divider" },
  { type: "normal", label: "Quit", action: "quit" },
]);

// ── Window ───────────────────────────────────────────────

const mainWindow = new BrowserWindow({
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

console.log("Marketing Monitor started!");
console.log(`Data directory: ${Utils.paths.userData}`);
