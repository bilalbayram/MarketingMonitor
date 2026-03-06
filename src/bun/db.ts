import { Database } from "bun:sqlite";
import { Utils } from "electrobun/bun";
import { join } from "path";
import { mkdirSync, existsSync } from "fs";
import type { HistoryEntry, SavedQuery, AppSettings, CommandRequest, CommandResult } from "../shared/types";

const dataDir = Utils.paths.userData;
const DB_PATH = join(dataDir, "marketing-monitor.db");

let db: Database;

export function initDB(): Database {
  if (!existsSync(dataDir)) {
    mkdirSync(dataDir, { recursive: true });
  }
  db = new Database(DB_PATH, { create: true });
  db.exec("PRAGMA journal_mode=WAL");
  db.exec("PRAGMA foreign_keys=ON");
  migrate();
  return db;
}

function migrate() {
  // Track schema version to handle table changes across app revisions.
  const SCHEMA_VERSION = 2;
  db.exec(`CREATE TABLE IF NOT EXISTS schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  const versionRow = db.query<{ value: string }, []>(`SELECT value FROM schema_meta WHERE key = 'version'`).get();
  const currentVersion = versionRow ? parseInt(versionRow.value, 10) : 0;

  if (currentVersion < SCHEMA_VERSION) {
    // Recreate tables when the stored schema is incompatible.
    db.exec(`DROP TABLE IF EXISTS command_history`);
    db.exec(`DROP TABLE IF EXISTS result_cache`);
    db.exec(`DROP TABLE IF EXISTS saved_queries`);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS command_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      command_path TEXT NOT NULL,
      args TEXT,
      flags TEXT,
      global_flags TEXT,
      raw_output TEXT,
      result_mode TEXT NOT NULL,
      contract_version TEXT,
      success INTEGER NOT NULL,
      error_message TEXT,
      execution_time_ms INTEGER,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS result_cache (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cache_key TEXT UNIQUE NOT NULL,
      command_path TEXT NOT NULL,
      args TEXT,
      flags TEXT,
      global_flags TEXT,
      raw_output TEXT NOT NULL,
      result_mode TEXT NOT NULL,
      contract_version TEXT,
      fetched_at TEXT DEFAULT (datetime('now')),
      expires_at TEXT
    );

    CREATE TABLE IF NOT EXISTS media_cache (
      url TEXT PRIMARY KEY,
      file_path TEXT NOT NULL,
      content_type TEXT,
      fetched_at TEXT DEFAULT (datetime('now')),
      expires_at TEXT
    );

    CREATE TABLE IF NOT EXISTS saved_queries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      route_id TEXT NOT NULL,
      command_path TEXT NOT NULL,
      args TEXT,
      flags TEXT,
      global_flags TEXT,
      pinned INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('version', '${SCHEMA_VERSION}');
  `);
}

// ── History ──────────────────────────────────────────────

function getResultInfo(result: CommandResult): { mode: string; contractVersion: string | null; success: boolean; errorMessage: string | null } {
  if (result.mode === "stream") {
    return { mode: "stream", contractVersion: null, success: result.lines.length > 0, errorMessage: null };
  }
  const env = result.envelope;
  const cv = env.contract_version ?? null;
  const err = "error" in env && env.error ? (env.error as any).message ?? null : null;
  return { mode: "envelope", contractVersion: cv, success: env.success, errorMessage: err };
}

export function insertHistory(req: CommandRequest, result: CommandResult): void {
  const info = getResultInfo(result);
  db.run(
    `INSERT INTO command_history (command_path, args, flags, global_flags, raw_output, result_mode, contract_version, success, error_message, execution_time_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      JSON.stringify(req.commandPath),
      req.args ? JSON.stringify(req.args) : null,
      req.flags ? JSON.stringify(req.flags) : null,
      req.globalFlags ? JSON.stringify(req.globalFlags) : null,
      result.rawOutput,
      info.mode,
      info.contractVersion,
      info.success ? 1 : 0,
      info.errorMessage,
      result.executionTimeMs,
    ]
  );
}

export function getHistory(params: {
  search?: string;
  routeId?: string;
  limit?: number;
  offset?: number;
}): HistoryEntry[] {
  const conditions: string[] = [];
  const binds: any[] = [];

  if (params.search) {
    conditions.push("(command_path LIKE ? OR flags LIKE ?)");
    const term = `%${params.search}%`;
    binds.push(term, term);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = params.limit ?? 50;
  const offset = params.offset ?? 0;

  return db
    .query<HistoryEntry, any[]>(
      `SELECT * FROM command_history ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`
    )
    .all(...binds, limit, offset);
}

// ── Cache ────────────────────────────────────────────────

function cacheKey(req: CommandRequest): string {
  const fingerprint = JSON.stringify({
    commandPath: req.commandPath,
    args: req.args ?? [],
    flags: req.flags ?? {},
    globalFlags: req.globalFlags ?? {},
  });
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(fingerprint);
  return hasher.digest("hex");
}

export function getCachedResult(req: CommandRequest): { rawOutput: string; resultMode: string; contractVersion: string | null } | null {
  const key = cacheKey(req);
  const row = db
    .query<{ raw_output: string; result_mode: string; contract_version: string | null; expires_at: string | null }, [string]>(
      `SELECT raw_output, result_mode, contract_version, expires_at FROM result_cache WHERE cache_key = ?`
    )
    .get(key);

  if (!row) return null;
  if (row.expires_at && new Date(row.expires_at) < new Date()) {
    db.run(`DELETE FROM result_cache WHERE cache_key = ?`, [key]);
    return null;
  }
  return { rawOutput: row.raw_output, resultMode: row.result_mode, contractVersion: row.contract_version };
}

export function setCachedResult(req: CommandRequest, result: CommandResult, ttlMinutes: number = 5): void {
  const key = cacheKey(req);
  const info = getResultInfo(result);
  const expiresAt = new Date(Date.now() + ttlMinutes * 60_000).toISOString();
  db.run(
    `INSERT OR REPLACE INTO result_cache (cache_key, command_path, args, flags, global_flags, raw_output, result_mode, contract_version, fetched_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)`,
    [
      key,
      JSON.stringify(req.commandPath),
      req.args ? JSON.stringify(req.args) : null,
      req.flags ? JSON.stringify(req.flags) : null,
      req.globalFlags ? JSON.stringify(req.globalFlags) : null,
      result.rawOutput,
      info.mode,
      info.contractVersion,
      expiresAt,
    ]
  );
}

export function invalidateCacheForPath(commandPathPrefix: string[]): void {
  // Invalidate any cache entries whose command_path starts with the given prefix
  const pattern = JSON.stringify(commandPathPrefix).slice(0, -1) + "%";
  db.run(`DELETE FROM result_cache WHERE command_path LIKE ?`, [pattern]);
}

// ── Saved Queries ────────────────────────────────────────

export function getSavedQueries(): SavedQuery[] {
  return db.query<SavedQuery, []>(`SELECT * FROM saved_queries ORDER BY pinned DESC, updated_at DESC`).all();
}

export function saveQuery(params: {
  name: string;
  routeId: string;
  request: CommandRequest;
  pinned?: boolean;
}): SavedQuery {
  const result = db.run(
    `INSERT INTO saved_queries (name, route_id, command_path, args, flags, global_flags, pinned)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      params.name,
      params.routeId,
      JSON.stringify(params.request.commandPath),
      params.request.args ? JSON.stringify(params.request.args) : null,
      params.request.flags ? JSON.stringify(params.request.flags) : null,
      params.request.globalFlags ? JSON.stringify(params.request.globalFlags) : null,
      params.pinned ? 1 : 0,
    ]
  );
  return db
    .query<SavedQuery, [number]>(`SELECT * FROM saved_queries WHERE id = ?`)
    .get(Number(result.lastInsertRowid))!;
}

export function deleteSavedQuery(id: number): boolean {
  const result = db.run(`DELETE FROM saved_queries WHERE id = ?`, [id]);
  return result.changes > 0;
}

// ── Settings ─────────────────────────────────────────────

const DEFAULT_SETTINGS: AppSettings = {
  metacli_path: "meta",
  default_profile: "default",
  theme: "auto",
  tray_enabled: false,
  sidebar_collapsed: false,
  last_ad_account_by_profile: {},
};

export function getSettings(): AppSettings {
  const rows = db.query<{ key: string; value: string }, []>(`SELECT key, value FROM settings`).all();
  const map: Record<string, string> = {};
  for (const row of rows) map[row.key] = row.value;

  return {
    metacli_path: map.metacli_path ?? DEFAULT_SETTINGS.metacli_path,
    default_profile: map.default_profile ?? DEFAULT_SETTINGS.default_profile,
    theme: (map.theme as "auto" | "light" | "dark") ?? DEFAULT_SETTINGS.theme,
    sidebar_collapsed: map.sidebar_collapsed === "true" ? true : DEFAULT_SETTINGS.sidebar_collapsed,
    tray_enabled: map.tray_enabled === "true" ? true : DEFAULT_SETTINGS.tray_enabled,
    last_ad_account_by_profile: parseJsonRecord(
      map.last_ad_account_by_profile,
      DEFAULT_SETTINGS.last_ad_account_by_profile
    ),
  };
}

export function saveSettings(settings: AppSettings): void {
  const stmt = db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`);
  const txn = db.transaction(() => {
    stmt.run("metacli_path", settings.metacli_path);
    stmt.run("default_profile", settings.default_profile);
    stmt.run("theme", settings.theme);
    stmt.run("sidebar_collapsed", String(settings.sidebar_collapsed));
    stmt.run("tray_enabled", String(settings.tray_enabled));
    stmt.run("last_ad_account_by_profile", JSON.stringify(settings.last_ad_account_by_profile ?? {}));
  });
  txn();
}

export function getMediaCacheEntry(url: string): {
  filePath: string;
  contentType: string | null;
  expiresAt: string | null;
} | null {
  const row = db
    .query<{ file_path: string; content_type: string | null; expires_at: string | null }, [string]>(
      `SELECT file_path, content_type, expires_at FROM media_cache WHERE url = ?`
    )
    .get(url);

  if (!row) return null;

  if (row.expires_at && new Date(row.expires_at) < new Date()) {
    db.run(`DELETE FROM media_cache WHERE url = ?`, [url]);
    return null;
  }

  return {
    filePath: row.file_path,
    contentType: row.content_type,
    expiresAt: row.expires_at,
  };
}

export function setMediaCacheEntry(
  url: string,
  filePath: string,
  contentType: string | null,
  ttlMinutes: number
): void {
  const expiresAt = new Date(Date.now() + ttlMinutes * 60_000).toISOString();
  db.run(
    `INSERT OR REPLACE INTO media_cache (url, file_path, content_type, fetched_at, expires_at)
     VALUES (?, ?, ?, datetime('now'), ?)`,
    [url, filePath, contentType, expiresAt]
  );
}

function parseJsonRecord(
  rawValue: string | undefined,
  fallback: Record<string, string>
): Record<string, string> {
  if (!rawValue) return fallback;

  try {
    const parsed = JSON.parse(rawValue);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return fallback;
    }

    const output: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string" && value.trim()) {
        output[key] = value;
      }
    }
    return output;
  } catch {
    return fallback;
  }
}
