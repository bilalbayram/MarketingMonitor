import { Database } from "bun:sqlite";
import { Utils } from "electrobun/bun";
import { dirname, join } from "path";
import { mkdirSync, existsSync } from "fs";
import type {
  AIAuthType,
  AIAuthInfo,
  AIChatMessage,
  AIConversation,
  AIConversationWithMessages,
  AIMessageKind,
  AIMessageRole,
  AIMessageStatus,
  AISaveApiKeyParams,
  HistoryEntry,
  SavedQuery,
  AppSettings,
  CommandRequest,
  CommandResult,
} from "../shared/types";

const dataDir = Utils.paths.userData;
const DB_PATH = join(dataDir, "marketing-monitor.db");

let db: Database;

export function initDB(databasePath?: string): Database {
  const resolvedPath = databasePath ?? Bun.env["MARKETING_MONITOR_DB_PATH"] ?? DB_PATH;

  if (db) {
    db.close();
  }

  if (resolvedPath !== ":memory:") {
    const targetDir = dirname(resolvedPath);
    if (!existsSync(targetDir)) {
      mkdirSync(targetDir, { recursive: true });
    }
  }

  db = new Database(resolvedPath, { create: true });
  db.exec("PRAGMA journal_mode=WAL");
  db.exec("PRAGMA foreign_keys=ON");
  migrate();
  return db;
}

export function closeDB(): void {
  if (!db) return;
  db.close();
  // @ts-expect-error allow tests to reopen with a new handle
  db = undefined;
}

function migrate() {
  const SCHEMA_VERSION = 5;
  db.exec(`CREATE TABLE IF NOT EXISTS schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  ensureBaseSchema();
  ensureAIChatSchema();
  ensureAIChatV2Schema();
  ensureAIChatV3Schema();
  expirePendingAIApprovals();
  db.run(`INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('version', ?)`, [String(SCHEMA_VERSION)]);
}

function ensureBaseSchema(): void {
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
  `);
}

function ensureAIChatSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_provider_auth (
      provider_name TEXT PRIMARY KEY,
      base_url TEXT NOT NULL,
      model TEXT NOT NULL,
      auth_type TEXT NOT NULL,
      api_key TEXT,
      payload_json TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_chat_conversations (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      provider_base_url TEXT NOT NULL,
      model TEXT NOT NULL,
      profile_name TEXT,
      account_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_message_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_chat_messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      turn_id TEXT,
      sequence INTEGER NOT NULL,
      role TEXT NOT NULL,
      kind TEXT NOT NULL,
      text TEXT,
      json_payload TEXT,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES ai_chat_conversations(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_chat_messages_conversation_sequence
      ON ai_chat_messages(conversation_id, sequence);

    CREATE INDEX IF NOT EXISTS idx_chat_conversations_updated_at
      ON ai_chat_conversations(updated_at);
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

type AIProviderAuthRow = {
  provider_name: string;
  base_url: string;
  model: string;
  auth_type: string;
  api_key: string | null;
  payload_json: string | null;
  updated_at: string;
};

type AIConversationRow = {
  id: string;
  title: string;
  provider_name: string | null;
  provider_base_url: string;
  model: string;
  auth_type: string | null;
  profile_name: string | null;
  account_id: string | null;
  created_at: string;
  updated_at: string;
  last_message_at: string;
};

type AIAccountSnapshotRow = {
  cache_key: string;
  profile_name: string | null;
  account_id: string;
  snapshot_json: string;
  summary_text: string;
  fetched_at: string;
};

type AIMessageRow = {
  id: string;
  conversation_id: string;
  turn_id: string | null;
  sequence: number;
  role: string;
  kind: string;
  text: string | null;
  json_payload: string | null;
  status: string;
  created_at: string;
};

function rowToAIConversation(row: AIConversationRow): AIConversation {
  return {
    id: row.id,
    title: row.title,
    providerName: row.provider_name,
    providerBaseUrl: row.provider_base_url,
    model: row.model,
    authType: row.auth_type as AIAuthType | null,
    profileName: row.profile_name,
    accountId: row.account_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastMessageAt: row.last_message_at,
  };
}

function rowToAIChatMessage(row: AIMessageRow): AIChatMessage {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    turnId: row.turn_id,
    sequence: row.sequence,
    role: row.role as AIMessageRole,
    kind: row.kind as AIMessageKind,
    text: row.text,
    jsonPayload: parseJsonValue(row.json_payload, null),
    status: row.status as AIMessageStatus,
    createdAt: row.created_at,
  };
}

function nextAIMessageSequence(conversationId: string): number {
  const row = db
    .query<{ next_sequence: number }, [string]>(
      `SELECT COALESCE(MAX(sequence), 0) + 1 AS next_sequence
       FROM ai_chat_messages
       WHERE conversation_id = ?`
    )
    .get(conversationId);

  return row?.next_sequence ?? 1;
}

function touchAIConversation(conversationId: string, at: string): void {
  db.run(
    `UPDATE ai_chat_conversations
     SET updated_at = ?, last_message_at = ?
     WHERE id = ?`,
    [at, at, conversationId]
  );
}

function ensureAIChatV2Schema(): void {
  // Add context_snapshot column if it doesn't exist
  const columns = db
    .query<{ name: string }, []>(`PRAGMA table_info(ai_chat_conversations)`)
    .all()
    .map((col) => col.name);

  if (!columns.includes("context_snapshot")) {
    db.exec(`ALTER TABLE ai_chat_conversations ADD COLUMN context_snapshot TEXT`);
  }
}

function ensureAIChatV3Schema(): void {
  const columns = db
    .query<{ name: string }, []>(`PRAGMA table_info(ai_chat_conversations)`)
    .all()
    .map((col) => col.name);

  if (!columns.includes("provider_name")) {
    db.exec(`ALTER TABLE ai_chat_conversations ADD COLUMN provider_name TEXT`);
  }

  if (!columns.includes("auth_type")) {
    db.exec(`ALTER TABLE ai_chat_conversations ADD COLUMN auth_type TEXT`);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_account_snapshots (
      cache_key TEXT PRIMARY KEY,
      profile_name TEXT,
      account_id TEXT NOT NULL,
      snapshot_json TEXT NOT NULL,
      summary_text TEXT NOT NULL,
      fetched_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_ai_account_snapshots_account
      ON ai_account_snapshots(account_id, profile_name);
  `);

  const authRow = db
    .query<{ provider_name: string; auth_type: string }, []>(
      `SELECT provider_name, auth_type
       FROM ai_provider_auth
       ORDER BY updated_at DESC
       LIMIT 1`
    )
    .get();

  if (!authRow) return;

  db.run(
    `UPDATE ai_chat_conversations
     SET provider_name = COALESCE(provider_name, ?),
         auth_type = COALESCE(auth_type, ?)
     WHERE provider_name IS NULL OR auth_type IS NULL`,
    [authRow.provider_name, authRow.auth_type]
  );
}

function expirePendingAIApprovals(): void {
  db.run(
    `UPDATE ai_chat_messages
     SET status = 'expired'
     WHERE kind = 'approval' AND status = 'pending'`
  );
}

export function getStoredAIAuthInfo(): AIAuthInfo | null {
  const row = db
    .query<AIProviderAuthRow, []>(
      `SELECT provider_name, base_url, model, auth_type, api_key, payload_json, updated_at
       FROM ai_provider_auth
       ORDER BY updated_at DESC
       LIMIT 1`
    )
    .get();

  if (!row) return null;

  return {
    providerName: row.provider_name,
    baseUrl: row.base_url,
    model: row.model,
    authType: row.auth_type as AIAuthInfo["authType"],
    hasApiKey: Boolean(row.api_key),
    updatedAt: row.updated_at,
  };
}

export function getStoredAIApiKey(): string | null {
  const row = db
    .query<{ api_key: string | null }, []>(
      `SELECT api_key
       FROM ai_provider_auth
       ORDER BY updated_at DESC
       LIMIT 1`
    )
    .get();

  return row?.api_key ?? null;
}

export function backfillLegacyAIConversationAuthContext(params: {
  providerName: string;
  authType: AIAuthType;
}): void {
  db.run(
    `UPDATE ai_chat_conversations
     SET provider_name = COALESCE(provider_name, ?),
         auth_type = COALESCE(auth_type, ?)
     WHERE provider_name IS NULL OR auth_type IS NULL`,
    [params.providerName, params.authType]
  );
}

export function saveAIAuthInfo(params: AISaveApiKeyParams): AIAuthInfo {
  const providerName = params.providerName?.trim() || "OpenAI-compatible";
  const baseUrl = params.baseUrl.trim();
  const model = params.model.trim();
  const apiKey = params.apiKey.trim() || getStoredAIApiKey() || "";
  const updatedAt = new Date().toISOString();

  if (!apiKey) {
    throw new Error("Provide an API key before saving AI provider settings.");
  }

  db.run(`DELETE FROM ai_provider_auth`);
  db.run(
    `INSERT INTO ai_provider_auth (provider_name, base_url, model, auth_type, api_key, payload_json, updated_at)
     VALUES (?, ?, ?, 'api_key', ?, NULL, ?)`,
    [providerName, baseUrl, model, apiKey, updatedAt]
  );

  backfillLegacyAIConversationAuthContext({
    providerName,
    authType: "api_key",
  });

  return {
    providerName,
    baseUrl,
    model,
    authType: "api_key",
    hasApiKey: true,
    updatedAt,
  };
}

export function clearAIAuthInfo(): void {
  db.run(`DELETE FROM ai_provider_auth`);
}

export type OAuthTokens = {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: string | null;
  accountId: string | null;
};

export function getStoredOAuthTokens(): OAuthTokens | null {
  const row = db
    .query<AIProviderAuthRow, []>(
      `SELECT provider_name, base_url, model, auth_type, api_key, payload_json, updated_at
       FROM ai_provider_auth
       WHERE auth_type = 'oauth'
       ORDER BY updated_at DESC
       LIMIT 1`
    )
    .get();

  if (!row || !row.payload_json) return null;

  try {
    const payload = JSON.parse(row.payload_json) as {
      access_token?: string;
      refresh_token?: string;
      expires_at?: string;
      account_id?: string;
    };
    if (!payload.access_token) return null;

    return {
      accessToken: payload.access_token,
      refreshToken: payload.refresh_token ?? null,
      expiresAt: payload.expires_at ?? null,
      accountId: payload.account_id ?? null,
    };
  } catch {
    return null;
  }
}

export function saveOAuthTokens(tokens: OAuthTokens, model?: string): AIAuthInfo {
  const providerName = "ChatGPT (Codex)";
  const baseUrl = "https://api.openai.com/v1";
  const resolvedModel = model || "gpt-5.3-codex";
  const updatedAt = new Date().toISOString();

  const payloadJson = JSON.stringify({
    access_token: tokens.accessToken,
    refresh_token: tokens.refreshToken,
    expires_at: tokens.expiresAt,
    account_id: tokens.accountId,
  });

  db.run(`DELETE FROM ai_provider_auth`);
  db.run(
    `INSERT INTO ai_provider_auth (provider_name, base_url, model, auth_type, api_key, payload_json, updated_at)
     VALUES (?, ?, ?, 'oauth', NULL, ?, ?)`,
    [providerName, baseUrl, resolvedModel, payloadJson, updatedAt]
  );

  backfillLegacyAIConversationAuthContext({
    providerName,
    authType: "oauth",
  });

  return {
    providerName,
    baseUrl,
    model: resolvedModel,
    authType: "oauth",
    hasApiKey: true,
    updatedAt,
    oauthAccountId: tokens.accountId ?? undefined,
    oauthExpiresAt: tokens.expiresAt ?? undefined,
  };
}

export function listAIConversations(): AIConversation[] {
  return db
    .query<AIConversationRow, []>(
      `SELECT id, title, provider_name, provider_base_url, model, auth_type, profile_name, account_id, created_at, updated_at, last_message_at
       FROM ai_chat_conversations
       ORDER BY updated_at DESC`
    )
    .all()
    .map(rowToAIConversation);
}

export function getAIConversation(conversationId: string): AIConversation | null {
  const row = db
    .query<AIConversationRow, [string]>(
      `SELECT id, title, provider_name, provider_base_url, model, auth_type, profile_name, account_id, created_at, updated_at, last_message_at
       FROM ai_chat_conversations
       WHERE id = ?`
    )
    .get(conversationId);

  return row ? rowToAIConversation(row) : null;
}

export function getAIConversationMessages(conversationId: string, limit?: number): AIChatMessage[] {
  const effectiveLimit = limit ?? 500;
  return db
    .query<AIMessageRow, [string, number]>(
      `SELECT id, conversation_id, turn_id, sequence, role, kind, text, json_payload, status, created_at
       FROM ai_chat_messages
       WHERE conversation_id = ?
       ORDER BY sequence ASC
       LIMIT ?`
    )
    .all(conversationId, effectiveLimit)
    .map(rowToAIChatMessage);
}

export function getRecentAIConversationMessages(
  conversationId: string,
  limit: number
): AIChatMessage[] {
  const rows = db
    .query<AIMessageRow, [string, number]>(
      `SELECT id, conversation_id, turn_id, sequence, role, kind, text, json_payload, status, created_at
       FROM ai_chat_messages
       WHERE conversation_id = ?
       ORDER BY sequence DESC
       LIMIT ?`
    )
    .all(conversationId, limit);

  return rows.reverse().map(rowToAIChatMessage);
}

export function getAIConversationBundle(conversationId: string): AIConversationWithMessages | null {
  const conversation = getAIConversation(conversationId);
  if (!conversation) return null;

  return {
    conversation,
    messages: getAIConversationMessages(conversationId),
  };
}

export function createAIConversation(params: {
  title: string;
  providerName: string | null;
  providerBaseUrl: string;
  model: string;
  authType: AIAuthType | null;
  profileName?: string | null;
  accountId?: string | null;
}): AIConversation {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.run(
    `INSERT INTO ai_chat_conversations (
      id, title, provider_name, provider_base_url, model, auth_type, profile_name, account_id, created_at, updated_at, last_message_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      params.title,
      params.providerName ?? null,
      params.providerBaseUrl,
      params.model,
      params.authType ?? null,
      params.profileName ?? null,
      params.accountId ?? null,
      now,
      now,
      now,
    ]
  );

  return getAIConversation(id)!;
}

export function renameAIConversation(conversationId: string, title: string): AIConversation | null {
  const trimmedTitle = title.trim();
  if (!trimmedTitle) return getAIConversation(conversationId);

  const now = new Date().toISOString();
  db.run(
    `UPDATE ai_chat_conversations
     SET title = ?, updated_at = ?
     WHERE id = ?`,
    [trimmedTitle, now, conversationId]
  );

  return getAIConversation(conversationId);
}

export function rebindAIConversationContext(params: {
  conversationId: string;
  providerName: string | null;
  providerBaseUrl: string;
  model: string;
  authType: AIAuthType | null;
  profileName: string | null;
  accountId: string | null;
}): AIConversation | null {
  const existing = getAIConversation(params.conversationId);
  if (!existing) return null;

  const now = new Date().toISOString();
  db.run(
    `UPDATE ai_chat_conversations
     SET provider_name = ?,
         provider_base_url = ?,
         model = ?,
         auth_type = ?,
         profile_name = ?,
         account_id = ?,
         updated_at = ?
     WHERE id = ?`,
    [
      params.providerName ?? null,
      params.providerBaseUrl,
      params.model,
      params.authType ?? null,
      params.profileName,
      params.accountId,
      now,
      params.conversationId,
    ]
  );
  return getAIConversation(params.conversationId);
}

export function deleteAIConversation(conversationId: string): boolean {
  const result = db.run(`DELETE FROM ai_chat_conversations WHERE id = ?`, [conversationId]);
  return result.changes > 0;
}

export function createAIMessage(params: {
  conversationId: string;
  turnId?: string | null;
  role: AIMessageRole;
  kind: AIMessageKind;
  text?: string | null;
  jsonPayload?: unknown;
  status: AIMessageStatus;
  createdAt?: string;
  id?: string;
  touchConversation?: boolean;
}): AIChatMessage {
  const id = params.id ?? crypto.randomUUID();
  const createdAt = params.createdAt ?? new Date().toISOString();
  const sequence = nextAIMessageSequence(params.conversationId);

  db.run(
    `INSERT INTO ai_chat_messages (
      id, conversation_id, turn_id, sequence, role, kind, text, json_payload, status, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      params.conversationId,
      params.turnId ?? null,
      sequence,
      params.role,
      params.kind,
      params.text ?? null,
      params.jsonPayload === undefined ? null : JSON.stringify(params.jsonPayload),
      params.status,
      createdAt,
    ]
  );

  if (params.touchConversation !== false) {
    touchAIConversation(params.conversationId, createdAt);
  }

  const row = db
    .query<AIMessageRow, [string]>(
      `SELECT id, conversation_id, turn_id, sequence, role, kind, text, json_payload, status, created_at
       FROM ai_chat_messages
       WHERE id = ?`
    )
    .get(id)!;

  return rowToAIChatMessage(row);
}

export function updateAIMessage(params: {
  id: string;
  text?: string | null;
  jsonPayload?: unknown;
  status?: AIMessageStatus;
  touchConversation?: boolean;
}): AIChatMessage | null {
  const existing = db
    .query<AIMessageRow, [string]>(
      `SELECT id, conversation_id, turn_id, sequence, role, kind, text, json_payload, status, created_at
       FROM ai_chat_messages
       WHERE id = ?`
    )
    .get(params.id);

  if (!existing) return null;

  db.run(
    `UPDATE ai_chat_messages
     SET text = ?, json_payload = ?, status = ?
     WHERE id = ?`,
    [
      params.text !== undefined ? params.text : existing.text,
      params.jsonPayload !== undefined ? JSON.stringify(params.jsonPayload) : existing.json_payload,
      params.status ?? existing.status,
      params.id,
    ]
  );

  if (params.touchConversation !== false) {
    touchAIConversation(existing.conversation_id, new Date().toISOString());
  }

  const nextRow = db
    .query<AIMessageRow, [string]>(
      `SELECT id, conversation_id, turn_id, sequence, role, kind, text, json_payload, status, created_at
       FROM ai_chat_messages
       WHERE id = ?`
    )
    .get(params.id);

  return nextRow ? rowToAIChatMessage(nextRow) : null;
}

export function getAIMessage(messageId: string): AIChatMessage | null {
  const row = db
    .query<AIMessageRow, [string]>(
      `SELECT id, conversation_id, turn_id, sequence, role, kind, text, json_payload, status, created_at
       FROM ai_chat_messages
       WHERE id = ?`
    )
    .get(messageId);

  return row ? rowToAIChatMessage(row) : null;
}

export function getConversationSnapshot(conversationId: string): string | null {
  const row = db
    .query<{ context_snapshot: string | null }, [string]>(
      `SELECT context_snapshot FROM ai_chat_conversations WHERE id = ?`
    )
    .get(conversationId);

  return row?.context_snapshot ?? null;
}

export function setConversationSnapshot(conversationId: string, snapshotJson: string): void {
  db.run(
    `UPDATE ai_chat_conversations SET context_snapshot = ? WHERE id = ?`,
    [snapshotJson, conversationId]
  );
}

export function getSharedAIAccountSnapshot(cacheKey: string): {
  profileName: string | null;
  accountId: string;
  snapshotJson: string;
  summaryText: string;
  fetchedAt: string;
} | null {
  const row = db
    .query<AIAccountSnapshotRow, [string]>(
      `SELECT cache_key, profile_name, account_id, snapshot_json, summary_text, fetched_at
       FROM ai_account_snapshots
       WHERE cache_key = ?`
    )
    .get(cacheKey);

  if (!row) return null;

  return {
    profileName: row.profile_name,
    accountId: row.account_id,
    snapshotJson: row.snapshot_json,
    summaryText: row.summary_text,
    fetchedAt: row.fetched_at,
  };
}

export function setSharedAIAccountSnapshot(params: {
  cacheKey: string;
  profileName: string | null;
  accountId: string;
  snapshotJson: string;
  summaryText: string;
  fetchedAt: string;
}): void {
  db.run(
    `INSERT OR REPLACE INTO ai_account_snapshots (
      cache_key, profile_name, account_id, snapshot_json, summary_text, fetched_at
     ) VALUES (?, ?, ?, ?, ?, ?)`,
    [
      params.cacheKey,
      params.profileName,
      params.accountId,
      params.snapshotJson,
      params.summaryText,
      params.fetchedAt,
    ]
  );
}

export function deleteSharedAIAccountSnapshot(cacheKey: string): void {
  db.run(`DELETE FROM ai_account_snapshots WHERE cache_key = ?`, [cacheKey]);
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

function parseJsonValue<T>(rawValue: string | null, fallback: T): T {
  if (!rawValue) return fallback;

  try {
    return JSON.parse(rawValue) as T;
  } catch {
    return fallback;
  }
}
