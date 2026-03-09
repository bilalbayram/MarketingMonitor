import { afterEach, describe, expect, it, mock } from "bun:test";
import { join } from "path";
import { tmpdir } from "os";

mock.module("electrobun/bun", () => ({
  Utils: {
    paths: {
      userData: join(tmpdir(), "power-broker-test-user-data"),
    },
  },
}));

const originalFetch = globalThis.fetch;

async function loadModules() {
  const auth = await import("./ai-auth");
  const db = await import("./db");
  return { ...auth, ...db };
}

afterEach(async () => {
  globalThis.fetch = originalFetch;
  const { closeDB } = await loadModules();
  closeDB();
});

describe("AI auth verification", () => {
  it("injects a bearer token into OpenAI-compatible fetch requests when it is missing", async () => {
    const { createOpenAICompatibleFetch } = await loadModules();

    let capturedAuthorization = "";
    globalThis.fetch = (async (_input, init) => {
      capturedAuthorization = new Headers(init?.headers).get("Authorization") || "";
      return new Response("ok", { status: 200 });
    }) as typeof fetch;

    const authorizedFetch = createOpenAICompatibleFetch("sk-runtime");
    await authorizedFetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model: "test-model" }),
    });

    expect(capturedAuthorization).toBe("Bearer sk-runtime");
  });

  it("reuses the stored key when verifying without a replacement input", async () => {
    const { initDB, saveAIAuthInfo, verifyAIApiKeyConfig } = await loadModules();
    initDB(":memory:");
    saveAIAuthInfo({
      providerName: "OpenAI-compatible",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o",
      apiKey: "sk-stored",
    });

    let authorizationHeader = "";
    globalThis.fetch = (async (_input, init) => {
      authorizationHeader = new Headers(init?.headers).get("Authorization") || "";
      return new Response(JSON.stringify({
        data: [{ id: "gpt-4o", owned_by: "openai" }],
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    const result = await verifyAIApiKeyConfig({
      providerName: "OpenAI-compatible",
      baseUrl: "https://api.openai.com/v1",
    });

    expect(authorizationHeader).toBe("Bearer sk-stored");
    expect(result.success).toBe(true);
    expect(result.models.map((model) => model.id)).toEqual(["gpt-4o"]);
  });

  it("normalizes the verified base URL and falls back to manual entry when no models are returned", async () => {
    const { initDB, verifyAIApiKeyConfig } = await loadModules();
    initDB(":memory:");

    globalThis.fetch = ((async () => new Response(JSON.stringify({ data: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })) as unknown) as typeof fetch;

    const result = await verifyAIApiKeyConfig({
      providerName: "Custom Provider",
      baseUrl: "https://api.example.com/v1/",
      apiKey: "sk-custom",
    });

    expect(result.success).toBe(true);
    expect(result.baseUrl).toBe("https://api.example.com/v1");
    expect(result.models).toEqual([]);
    expect(result.message).toContain("Enter a model manually");
  });

  it("surfaces provider errors in the verification result", async () => {
    const { initDB, verifyAIApiKeyConfig } = await loadModules();
    initDB(":memory:");

    globalThis.fetch = ((async () => new Response("Unauthorized", { status: 401 })) as unknown) as typeof fetch;

    const result = await verifyAIApiKeyConfig({
      providerName: "Custom Provider",
      baseUrl: "https://api.fail.example/v1",
      apiKey: "sk-custom",
    });

    expect(result.success).toBe(false);
    expect(result.models).toEqual([]);
    expect(result.message).toContain("401");
  });

  it("keeps the stored key when saving without a replacement", async () => {
    const { getStoredAIApiKey, initDB, saveAIApiKey, saveAIAuthInfo } = await loadModules();
    initDB(":memory:");
    saveAIAuthInfo({
      providerName: "OpenAI-compatible",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o",
      apiKey: "sk-original",
    });

    const saved = saveAIApiKey({
      providerName: "Custom Provider",
      baseUrl: "https://api.example.com/v1",
      model: "model-b",
      apiKey: "",
    });

    expect(saved.providerName).toBe("Custom Provider");
    expect(saved.baseUrl).toBe("https://api.example.com/v1");
    expect(saved.model).toBe("model-b");
    expect(getStoredAIApiKey()).toBe("sk-original");
  });

  it("blocks verification when the stored API key looks like a URL", async () => {
    const { initDB, saveAIAuthInfo, verifyAIApiKeyConfig } = await loadModules();
    initDB(":memory:");
    saveAIAuthInfo({
      providerName: "OpenAI-compatible",
      baseUrl: "https://openrouter.ai/api/v1",
      model: "minimax/minimax-m2.5",
      apiKey: "https://openrouter.ai/api/v1/chat/completions",
    });

    await expect(verifyAIApiKeyConfig({
      providerName: "OpenAI-compatible",
      baseUrl: "https://openrouter.ai/api/v1",
    })).rejects.toThrow("saved API key looks like a URL");
  });
});
