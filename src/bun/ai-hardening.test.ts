import { Database } from "bun:sqlite";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import type { AIChatMessage } from "../shared/types";

const ONE_HOUR = 60 * 60_000;
const SIXTEEN_MINUTES = 16 * 60_000;

let tempDir: string | null = null;

mock.module("electrobun/bun", () => ({
  Utils: {
    paths: {
      userData: join(tmpdir(), "power-broker-test-user-data"),
    },
  },
}));

async function loadModules() {
  const ai = await import("./ai");
  const db = await import("./db");
  return {
    ...ai,
    ...db,
  };
}

afterEach(async () => {
  const { closeDB } = await loadModules();
  closeDB();
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true });
    tempDir = null;
  }
});

describe("AI chat hardening", () => {
  it("builds model messages without duplicating the persisted latest user turn", async () => {
    const { buildModelMessages } = await loadModules();
    const message: AIChatMessage = {
      id: "user-1",
      conversationId: "conv-1",
      turnId: "turn-1",
      sequence: 1,
      role: "user",
      kind: "text",
      text: "show active campaigns",
      jsonPayload: null,
      status: "completed",
      createdAt: new Date().toISOString(),
    };

    expect(buildModelMessages([message])).toEqual([
      { role: "user", content: "show active campaigns" },
    ]);
  });

  it("blocks sending when a conversation auth context no longer matches current auth", async () => {
    const { createEmptyAIConversation, initDB, saveAIAuthInfo, saveOAuthTokens, sendAIChatMessage } = await loadModules();
    initDB(":memory:");
    saveAIAuthInfo({
      providerName: "OpenAI-compatible",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o",
      apiKey: "sk-test",
    });

    const conversation = createEmptyAIConversation({
      profileName: "team-a",
      accountId: "act_100",
    });

    saveOAuthTokens({
      accessToken: "oauth-access",
      refreshToken: "oauth-refresh",
      expiresAt: new Date(Date.now() + ONE_HOUR).toISOString(),
      accountId: "org_123",
    });

    expect(() =>
      sendAIChatMessage({
        conversationId: conversation.id,
        text: "pause the first campaign",
      })
    ).toThrow("pinned to an API-key provider");
  });

  it("rebinds a conversation to current auth and preserves last message time", async () => {
    const { createEmptyAIConversation, initDB, rebindAIChatConversation, saveAIAuthInfo, saveOAuthTokens } = await loadModules();
    initDB(":memory:");
    saveAIAuthInfo({
      providerName: "OpenAI-compatible",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o",
      apiKey: "sk-test",
    });

    const conversation = createEmptyAIConversation({
      profileName: "team-a",
      accountId: "act_100",
    });

    saveOAuthTokens(
      {
        accessToken: "oauth-access",
        refreshToken: "oauth-refresh",
        expiresAt: new Date(Date.now() + ONE_HOUR).toISOString(),
        accountId: "org_123",
      },
      "gpt-5.3-codex"
    );

    const rebound = rebindAIChatConversation({
      conversationId: conversation.id,
      profileName: "team-b",
      accountId: "act_200",
    });

    expect(rebound).not.toBeNull();
    expect(rebound?.profileName).toBe("team-b");
    expect(rebound?.accountId).toBe("act_200");
    expect(rebound?.providerName).toBe("ChatGPT (Codex)");
    expect(rebound?.authType).toBe("oauth");
    expect(rebound?.model).toBe("gpt-5.3-codex");
    expect(rebound?.lastMessageAt).toBe(conversation.lastMessageAt);
  });

  it("reuses a fresh shared snapshot without rebuilding it", async () => {
    const { initDB, resolveAccountSnapshot } = await loadModules();
    initDB(":memory:");
    const context = {
      profileName: null,
      accountId: "act_300",
    };

    let buildCalls = 0;

    const first = await resolveAccountSnapshot(context, async () => {
      buildCalls += 1;
      return {
        snapshot: {
          campaigns: [],
          insights: null,
          fetchedAt: new Date().toISOString(),
        },
        text: "cached summary",
      };
    });

    const second = await resolveAccountSnapshot(context, async () => {
      buildCalls += 1;
      return {
        snapshot: {
          campaigns: [],
          insights: null,
          fetchedAt: new Date().toISOString(),
        },
        text: "rebuilt summary",
      };
    });

    expect(first).toBe("cached summary");
    expect(second).toBe("cached summary");
    expect(buildCalls).toBe(1);
  });

  it("rebuilds stale shared snapshots and overwrites the cached summary", async () => {
    const {
      getSharedAIAccountSnapshot,
      getSharedAccountSnapshotIdentity,
      initDB,
      resolveAccountSnapshot,
      setSharedAIAccountSnapshot,
    } = await loadModules();
    initDB(":memory:");
    const context = {
      profileName: null,
      accountId: "act_301",
    };
    const identity = getSharedAccountSnapshotIdentity(context);
    expect(identity).not.toBeNull();

    setSharedAIAccountSnapshot({
      cacheKey: identity!.cacheKey,
      profileName: identity!.profileName,
      accountId: identity!.accountId,
      snapshotJson: JSON.stringify({ stale: true }),
      summaryText: "stale summary",
      fetchedAt: new Date(Date.now() - SIXTEEN_MINUTES).toISOString(),
    });

    let buildCalls = 0;
    const summary = await resolveAccountSnapshot(context, async () => {
      buildCalls += 1;
      return {
        snapshot: {
          campaigns: [{ id: "1" }],
          insights: { spend: 10 },
          fetchedAt: new Date().toISOString(),
        },
        text: "fresh summary",
      };
    });

    const cached = getSharedAIAccountSnapshot(identity!.cacheKey);
    expect(summary).toBe("fresh summary");
    expect(buildCalls).toBe(1);
    expect(cached?.summaryText).toBe("fresh summary");
  });

  it("invalidates the shared snapshot cache for an account context", async () => {
    const {
      getSharedAIAccountSnapshot,
      getSharedAccountSnapshotIdentity,
      initDB,
      invalidateSharedAccountSnapshot,
      setSharedAIAccountSnapshot,
    } = await loadModules();
    initDB(":memory:");
    const context = {
      profileName: null,
      accountId: "act_302",
    };
    const identity = getSharedAccountSnapshotIdentity(context);
    expect(identity).not.toBeNull();

    setSharedAIAccountSnapshot({
      cacheKey: identity!.cacheKey,
      profileName: identity!.profileName,
      accountId: identity!.accountId,
      snapshotJson: JSON.stringify({ ok: true }),
      summaryText: "summary",
      fetchedAt: new Date().toISOString(),
    });

    expect(getSharedAIAccountSnapshot(identity!.cacheKey)).not.toBeNull();
    expect(invalidateSharedAccountSnapshot(context)).toBe(true);
    expect(getSharedAIAccountSnapshot(identity!.cacheKey)).toBeNull();
  });

  it("migrates legacy conversations and backfills auth context columns", async () => {
    const { closeDB, initDB } = await loadModules();
    tempDir = mkdtempSync(join(tmpdir(), "power-broker-ai-"));
    const dbPath = join(tempDir, "legacy.db");

    const legacy = new Database(dbPath, { create: true });
    legacy.exec(`
      CREATE TABLE ai_provider_auth (
        provider_name TEXT PRIMARY KEY,
        base_url TEXT NOT NULL,
        model TEXT NOT NULL,
        auth_type TEXT NOT NULL,
        api_key TEXT,
        payload_json TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE ai_chat_conversations (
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
    `);

    legacy.run(
      `INSERT INTO ai_provider_auth (provider_name, base_url, model, auth_type, api_key, payload_json, updated_at)
       VALUES ('OpenAI-compatible', 'https://api.openai.com/v1', 'gpt-4o', 'api_key', 'sk-test', NULL, '2026-03-07T10:00:00.000Z')`
    );
    legacy.run(
      `INSERT INTO ai_chat_conversations (
        id, title, provider_base_url, model, profile_name, account_id, created_at, updated_at, last_message_at
       ) VALUES ('conv-1', 'Legacy chat', 'https://api.openai.com/v1', 'gpt-4o', 'team-a', 'act_100', '2026-03-07T10:00:00.000Z', '2026-03-07T10:00:00.000Z', '2026-03-07T10:00:00.000Z')`
    );
    legacy.close();

    initDB(dbPath);
    closeDB();

    const migrated = new Database(dbPath);
    const columns = migrated
      .query<{ name: string }, []>(`PRAGMA table_info(ai_chat_conversations)`)
      .all()
      .map((column) => column.name);
    const backfilled = migrated
      .query<{ provider_name: string | null; auth_type: string | null }, []>(
        `SELECT provider_name, auth_type FROM ai_chat_conversations WHERE id = 'conv-1'`
      )
      .get();
    const snapshotTable = migrated
      .query<{ name: string }, []>(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'ai_account_snapshots'`
      )
      .get();

    expect(columns).toContain("context_snapshot");
    expect(columns).toContain("provider_name");
    expect(columns).toContain("auth_type");
    expect(backfilled).toEqual({
      provider_name: "OpenAI-compatible",
      auth_type: "api_key",
    });
    expect(snapshotTable?.name).toBe("ai_account_snapshots");
    migrated.close();
  });
});
