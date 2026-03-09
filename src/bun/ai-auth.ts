import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createOpenAI } from "@ai-sdk/openai";
import {
  DEFAULT_OPENAI_BASE_URL,
  DEFAULT_OPENAI_PROVIDER_NAME,
  isUrlLikeApiKey,
  normalizeAIBaseUrl,
  validateAIAuthSetup,
  type AIAuthInfo,
  type AIConversation,
  type AIModelInfo,
  type AISaveApiKeyParams,
  type AIVerifyApiKeyConfigParams,
  type AIVerifyApiKeyConfigResult,
} from "../shared/types";
import {
  clearAIAuthInfo,
  getStoredAIAuthInfo,
  getStoredAIApiKey,
  saveAIAuthInfo,
  getStoredOAuthTokens,
  saveOAuthTokens,
  type OAuthTokens,
} from "./db";

// ── Codex OAuth Constants (matching OpenCode/Codex CLI) ──

const OAUTH_CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
const OAUTH_ISSUER = "https://auth.openai.com";
const OAUTH_REDIRECT_PORT = 1455;
const OAUTH_REDIRECT_URI = `http://localhost:${OAUTH_REDIRECT_PORT}/auth/callback`;
const CODEX_API_ENDPOINT = "https://chatgpt.com/backend-api/codex/responses";
const OAUTH_DUMMY_KEY = "codex-oauth-placeholder";

type FetchAvailableModelsParams = {
  authType: "api_key" | "oauth";
  providerName?: string;
  baseUrl?: string;
  apiKey?: string;
};

const cachedModelsByProvider = new Map<string, { models: AIModelInfo[]; fetchedAt: number }>();
const MODEL_CACHE_TTL = 60 * 60_000; // 1 hour

// Known Codex-compatible models (same as OpenCode's allowlist)
const CODEX_MODELS: AIModelInfo[] = [
  { id: "gpt-5.3-codex", name: "GPT-5.3 Codex", provider: "openai" },
  { id: "gpt-5.2-codex", name: "GPT-5.2 Codex", provider: "openai" },
  { id: "gpt-5.1-codex", name: "GPT-5.1 Codex", provider: "openai" },
  { id: "gpt-5.1-codex-mini", name: "GPT-5.1 Codex Mini", provider: "openai" },
  { id: "gpt-5.1-codex-max", name: "GPT-5.1 Codex Max", provider: "openai" },
  { id: "gpt-5.4", name: "GPT-5.4", provider: "openai" },
  { id: "gpt-5.2", name: "GPT-5.2", provider: "openai" },
];

const DEFAULT_CODEX_MODEL = "gpt-5.3-codex";

export async function fetchAvailableModels(params: FetchAvailableModelsParams): Promise<AIModelInfo[]> {
  if (params.authType === "oauth") {
    return CODEX_MODELS;
  }

  const authInfo = getStoredAIAuthInfo();
  const providerName = params.providerName?.trim() || authInfo?.providerName || DEFAULT_OPENAI_PROVIDER_NAME;
  const baseUrl = normalizeAIBaseUrl(params.baseUrl || authInfo?.baseUrl || DEFAULT_OPENAI_BASE_URL);
  const apiKey = params.apiKey?.trim() || getStoredAIApiKey() || "";
  if (!apiKey) {
    return [];
  }

  const cacheKey = `${normalizeProviderName(providerName)}|${baseUrl}`;
  const cachedModels = cachedModelsByProvider.get(cacheKey);
  if (cachedModels && Date.now() - cachedModels.fetchedAt < MODEL_CACHE_TTL) {
    return cachedModels.models;
  }

  try {
    const response = await fetchWithTimeout(`${baseUrl}/models`, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      if (cachedModels?.models.length) {
        return cachedModels.models;
      }
      throw new Error(`Failed to load models (${response.status}).`);
    }

    const payload = await response.json() as {
      data?: Array<{ id?: string; name?: string; owned_by?: string } | string>;
      models?: Array<{ id?: string; name?: string; owned_by?: string } | string>;
    };

    const entries = Array.isArray(payload.data)
      ? payload.data
      : Array.isArray(payload.models)
        ? payload.models
        : [];

    const models = entries
      .map((entry) => {
        if (typeof entry === "string") {
          return {
            id: entry,
            name: entry,
            provider: providerName,
          } satisfies AIModelInfo;
        }

        if (!entry?.id) {
          return null;
        }

        return {
          id: entry.id,
          name: entry.name || entry.id,
          provider: entry.owned_by || providerName,
        } satisfies AIModelInfo;
      })
      .filter((model): model is AIModelInfo => Boolean(model))
      .sort((left, right) => left.name.localeCompare(right.name));

    cachedModelsByProvider.set(cacheKey, { models, fetchedAt: Date.now() });
    return models;
  } catch (error) {
    if (cachedModels?.models.length) {
      return cachedModels.models;
    }
    throw error;
  }
}

// ── Auth info ────────────────────────────────────────────

function normalizeProviderName(providerName: string): string {
  const slug = providerName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "openai-compatible";
}

async function fetchWithTimeout(input: string, init: RequestInit, timeoutMs = 15_000): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(input, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

export function createOpenAICompatibleFetch(apiKey: string): typeof globalThis.fetch {
  return (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers);

    if (!headers.has("Authorization") && apiKey) {
      headers.set("Authorization", `Bearer ${apiKey}`);
    }

    return fetch(input, {
      ...init,
      headers,
    });
  }) as typeof globalThis.fetch;
}

function validateAndResolveApiKeyConfig(params: {
  providerName?: string;
  baseUrl: string;
  model?: string;
  apiKey?: string;
  requireModel: boolean;
}): { providerName: string; baseUrl: string } {
  const providerName = params.providerName?.trim() || "";
  const validation = validateAIAuthSetup({
    providerName,
    baseUrl: params.baseUrl,
    model: params.model,
    apiKey: params.apiKey,
    allowStoredApiKeyFallback: Boolean(getStoredAIApiKey()),
    requireModel: params.requireModel,
  });

  if (!validation.valid) {
    const firstError = Object.values(validation.errors).find(Boolean);
    throw new Error(firstError || "Invalid AI provider settings.");
  }

  const resolvedApiKey = params.apiKey?.trim() || getStoredAIApiKey() || "";
  if (resolvedApiKey && isUrlLikeApiKey(resolvedApiKey)) {
    throw new Error("The saved API key looks like a URL. Replace it in AI settings.");
  }

  return {
    providerName: validation.resolvedProviderName || DEFAULT_OPENAI_PROVIDER_NAME,
    baseUrl: validation.normalizedBaseUrl || normalizeAIBaseUrl(params.baseUrl),
  };
}

export function getAIAuthInfo(): AIAuthInfo {
  const stored = getStoredAIAuthInfo();
  if (!stored) {
    return {
      providerName: DEFAULT_OPENAI_PROVIDER_NAME,
      baseUrl: DEFAULT_OPENAI_BASE_URL,
      model: "",
      authType: "api_key",
      hasApiKey: false,
      updatedAt: null,
    };
  }

  if (stored.authType === "oauth") {
    const tokens = getStoredOAuthTokens();
    return {
      ...stored,
      providerName: stored.providerName || "ChatGPT (Codex)",
      baseUrl: normalizeAIBaseUrl(stored.baseUrl),
      model: stored.model || DEFAULT_CODEX_MODEL,
      hasApiKey: true,
      oauthAccountId: tokens?.accountId ?? undefined,
      oauthExpiresAt: tokens?.expiresAt ?? undefined,
    };
  }

  return {
    ...stored,
    providerName: stored.providerName || DEFAULT_OPENAI_PROVIDER_NAME,
    baseUrl: normalizeAIBaseUrl(stored.baseUrl),
    model: stored.model || "",
  };
}

export function saveAIApiKey(params: AISaveApiKeyParams): AIAuthInfo {
  const validated = validateAndResolveApiKeyConfig({
    providerName: params.providerName,
    baseUrl: params.baseUrl,
    model: params.model,
    apiKey: params.apiKey,
    requireModel: true,
  });

  return saveAIAuthInfo({
    providerName: validated.providerName,
    baseUrl: validated.baseUrl,
    model: params.model.trim(),
    apiKey: params.apiKey.trim(),
  });
}

export async function verifyAIApiKeyConfig(
  params: AIVerifyApiKeyConfigParams
): Promise<AIVerifyApiKeyConfigResult> {
  const validated = validateAndResolveApiKeyConfig({
    providerName: params.providerName,
    baseUrl: params.baseUrl,
    apiKey: params.apiKey,
    requireModel: false,
  });

  try {
    const models = await fetchAvailableModels({
      authType: "api_key",
      providerName: validated.providerName,
      baseUrl: validated.baseUrl,
      apiKey: params.apiKey?.trim() || undefined,
    });

    if (models.length === 0) {
      return {
        success: true,
        providerName: validated.providerName,
        baseUrl: validated.baseUrl,
        message: "Connection verified, but no models were returned. Enter a model manually.",
        models: [],
      };
    }

    return {
      success: true,
      providerName: validated.providerName,
      baseUrl: validated.baseUrl,
      message: `Connection verified. Found ${models.length} available model${models.length === 1 ? "" : "s"}.`,
      models,
    };
  } catch (error) {
    return {
      success: false,
      providerName: validated.providerName,
      baseUrl: validated.baseUrl,
      message: error instanceof Error ? error.message : "Unable to verify the AI provider settings.",
      models: [],
    };
  }
}

export function saveOAuthModelChoice(model: string): AIAuthInfo {
  const tokens = getStoredOAuthTokens();
  if (!tokens) {
    throw new Error("Not logged in via OAuth.");
  }
  return saveOAuthTokens(tokens, model);
}

export function clearAIAuth(): void {
  clearAIAuthInfo();
}

// ── Model resolution ─────────────────────────────────────

export function resolveAIModel(conversation?: Pick<AIConversation, "providerBaseUrl" | "model" | "authType">) {
  const authInfo = getAIAuthInfo();

  const effectiveAuthType = conversation?.authType ?? authInfo.authType;

  if (effectiveAuthType === "oauth") {
    return resolveCodexModel(authInfo, conversation);
  }

  const apiKey = getStoredAIApiKey();
  if (!apiKey) {
    throw new Error("Save an API key in the AI drawer before sending messages.");
  }
  if (isUrlLikeApiKey(apiKey)) {
    throw new Error("The saved API key looks like a URL. Replace it in AI settings.");
  }

  const baseUrl = normalizeAIBaseUrl(conversation?.providerBaseUrl || authInfo.baseUrl);
  const modelId = conversation?.model || authInfo.model;
  if (!modelId) {
    throw new Error("Select a model in Settings before sending messages.");
  }

  const provider = createOpenAICompatible({
    name: normalizeProviderName(authInfo.providerName),
    baseURL: baseUrl,
    apiKey,
    fetch: createOpenAICompatibleFetch(apiKey),
  });

  return {
    providerName: authInfo.providerName,
    baseUrl,
    modelId,
    model: provider.chatModel(modelId),
    isCodex: false,
  };
}

// ── Codex model resolution with inline token refresh ─────

function resolveCodexModel(
  authInfo: AIAuthInfo,
  conversation?: Pick<AIConversation, "providerBaseUrl" | "model" | "authType">
) {
  const tokens = getStoredOAuthTokens();
  if (!tokens?.accessToken) {
    throw new Error("OAuth tokens not found. Please log in with OpenAI.");
  }

  const modelId = conversation?.model || authInfo.model || DEFAULT_CODEX_MODEL;

  // Custom fetch that handles token refresh inline, header injection, and URL rewriting
  const codexFetch = createCodexFetch(tokens);

  // Use @ai-sdk/openai which defaults to Responses API format —
  // the Codex endpoint requires Responses API, not Chat Completions
  const provider = createOpenAI({
    baseURL: DEFAULT_OPENAI_BASE_URL,
    apiKey: OAUTH_DUMMY_KEY,
    fetch: codexFetch,
  });

  return {
    providerName: "ChatGPT (Codex)",
    baseUrl: DEFAULT_OPENAI_BASE_URL,
    modelId,
    model: provider.responses(modelId),
    isCodex: true,
  };
}

// ── Codex custom fetch (mirrors OpenCode's loader) ───────

function createCodexFetch(initialTokens: OAuthTokens): typeof globalThis.fetch {
  let currentAccess = initialTokens.accessToken;
  let currentExpires = initialTokens.expiresAt
    ? new Date(initialTokens.expiresAt).getTime()
    : Date.now() + 3600_000;
  let currentRefresh = initialTokens.refreshToken;
  let currentAccountId = initialTokens.accountId;

  return (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    // 1. Strip the dummy authorization header the SDK injected
    const headers = new Headers();
    if (init?.headers) {
      const source = init.headers instanceof Headers
        ? init.headers
        : new Headers(init.headers as HeadersInit);
      source.forEach((value, key) => {
        if (key.toLowerCase() !== "authorization") {
          headers.set(key, value);
        }
      });
    }

    // 2. Check token expiry — refresh inline if needed
    if (!currentAccess || currentExpires < Date.now()) {
      if (currentRefresh) {
        const refreshed = await refreshAccessToken(currentRefresh);
        if (refreshed) {
          currentAccess = refreshed.access_token;
          currentExpires = Date.now() + (refreshed.expires_in ?? 3600) * 1000;
          if (refreshed.refresh_token) currentRefresh = refreshed.refresh_token;
          const newAccountId = extractAccountId(refreshed);
          if (newAccountId) currentAccountId = newAccountId;

          // Persist refreshed tokens
          saveOAuthTokens({
            accessToken: currentAccess,
            refreshToken: currentRefresh,
            expiresAt: new Date(currentExpires).toISOString(),
            accountId: currentAccountId,
          });
        } else {
          throw new Error("Failed to refresh OAuth token. Please log in again.");
        }
      } else {
        throw new Error("OAuth token expired and no refresh token available. Please log in again.");
      }
    }

    // 3. Inject Codex auth headers
    headers.set("Authorization", `Bearer ${currentAccess}`);
    if (currentAccountId) {
      headers.set("ChatGPT-Account-Id", currentAccountId);
    }

    // 4. URL rewriting — redirect chat/completions and responses to Codex endpoint
    const parsed = input instanceof URL
      ? input
      : new URL(typeof input === "string" ? input : input.url);
    const targetUrl =
      parsed.pathname.includes("/v1/responses") || parsed.pathname.includes("/chat/completions")
        ? new URL(CODEX_API_ENDPOINT)
        : parsed;

    return fetch(targetUrl, {
      ...init,
      headers,
    });
  }) as typeof globalThis.fetch;
}

// ── Token operations ─────────────────────────────────────

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  id_token?: string;
};

async function exchangeCodeForTokens(
  code: string,
  codeVerifier: string
): Promise<TokenResponse> {
  const response = await fetch(`${OAUTH_ISSUER}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: OAUTH_REDIRECT_URI,
      client_id: OAUTH_CLIENT_ID,
      code_verifier: codeVerifier,
    }).toString(),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Token exchange failed: ${errorText}`);
  }

  return response.json() as Promise<TokenResponse>;
}

async function refreshAccessToken(refreshToken: string): Promise<TokenResponse | null> {
  try {
    const response = await fetch(`${OAUTH_ISSUER}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: OAUTH_CLIENT_ID,
      }).toString(),
    });

    if (!response.ok) return null;
    return response.json() as Promise<TokenResponse>;
  } catch {
    return null;
  }
}

// ── JWT parsing (matching OpenCode's claim extraction) ────

interface JwtClaims {
  chatgpt_account_id?: string;
  organizations?: Array<{ id: string }>;
  "https://api.openai.com/auth"?: {
    chatgpt_account_id?: string;
  };
  sub?: string;
}

function parseJwtClaims(token: string): JwtClaims | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    return JSON.parse(Buffer.from(parts[1], "base64url").toString());
  } catch {
    return null;
  }
}

function extractAccountIdFromClaims(claims: JwtClaims): string | null {
  return (
    claims.chatgpt_account_id
    ?? claims["https://api.openai.com/auth"]?.chatgpt_account_id
    ?? claims.organizations?.[0]?.id
    ?? null
  );
}

function extractAccountId(tokens: TokenResponse): string | null {
  // Try id_token first, then access_token
  if (tokens.id_token) {
    const claims = parseJwtClaims(tokens.id_token);
    if (claims) {
      const id = extractAccountIdFromClaims(claims);
      if (id) return id;
    }
  }
  const claims = parseJwtClaims(tokens.access_token);
  if (claims) return extractAccountIdFromClaims(claims);
  return null;
}

// ── PKCE ─────────────────────────────────────────────────

const PKCE_CHARSET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";

function generateCodeVerifier(): string {
  const bytes = new Uint8Array(43);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => PKCE_CHARSET[b % PKCE_CHARSET.length]).join("");
}

async function generateCodeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64UrlEncode(new Uint8Array(digest));
}

function base64UrlEncode(bytes: Uint8Array): string {
  return Buffer.from(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

// ── OAuth PKCE browser flow ──────────────────────────────

export async function startOAuthFlow(): Promise<{ success: boolean; error?: string }> {
  try {
    const codeVerifier = generateCodeVerifier();
    const codeChallenge = await generateCodeChallenge(codeVerifier);
    const state = crypto.randomUUID();

    const result = await new Promise<{ success: boolean; error?: string }>((resolve) => {
      let callbackServer: ReturnType<typeof Bun.serve> | null = null;
      const timeout = setTimeout(() => {
        callbackServer?.stop();
        resolve({ success: false, error: "OAuth login timed out after 5 minutes." });
      }, 5 * 60_000);

      callbackServer = Bun.serve({
        port: OAUTH_REDIRECT_PORT,
        async fetch(req) {
          const url = new URL(req.url);

          if (url.pathname !== "/auth/callback") {
            return new Response("Not found", { status: 404 });
          }

          const receivedState = url.searchParams.get("state");
          const code = url.searchParams.get("code");
          const error = url.searchParams.get("error");

          if (error) {
            clearTimeout(timeout);
            callbackServer?.stop();
            resolve({ success: false, error: `OAuth error: ${error}` });
            return htmlResponse("Login Failed", `Error: ${error}. You can close this tab.`);
          }

          if (receivedState !== state) {
            clearTimeout(timeout);
            callbackServer?.stop();
            resolve({ success: false, error: "Invalid OAuth state — possible CSRF attack." });
            return htmlResponse("Login Failed", "Invalid state parameter. You can close this tab.");
          }

          if (!code) {
            clearTimeout(timeout);
            callbackServer?.stop();
            resolve({ success: false, error: "No authorization code received." });
            return htmlResponse("Login Failed", "No code received. You can close this tab.");
          }

          try {
            const tokenData = await exchangeCodeForTokens(code, codeVerifier);
            const accountId = extractAccountId(tokenData);
            const expiresAt = tokenData.expires_in
              ? new Date(Date.now() + tokenData.expires_in * 1000).toISOString()
              : null;

            saveOAuthTokens({
              accessToken: tokenData.access_token,
              refreshToken: tokenData.refresh_token ?? null,
              expiresAt,
              accountId,
            });

            clearTimeout(timeout);
            callbackServer?.stop();
            resolve({ success: true });
            return htmlResponse(
              "Authorization Successful",
              "You are now logged in. You can close this tab and return to Marketing Monitor."
            );
          } catch (exchangeError) {
            clearTimeout(timeout);
            callbackServer?.stop();
            const msg = exchangeError instanceof Error ? exchangeError.message : "Unknown error";
            resolve({ success: false, error: msg });
            return htmlResponse("Login Failed", "Token exchange failed. You can close this tab.");
          }
        },
      });

      // Build authorization URL with all params matching OpenCode/Codex CLI
      const authUrl = new URL(`${OAUTH_ISSUER}/oauth/authorize`);
      authUrl.searchParams.set("response_type", "code");
      authUrl.searchParams.set("client_id", OAUTH_CLIENT_ID);
      authUrl.searchParams.set("redirect_uri", OAUTH_REDIRECT_URI);
      authUrl.searchParams.set("scope", "openid profile email offline_access");
      authUrl.searchParams.set("code_challenge", codeChallenge);
      authUrl.searchParams.set("code_challenge_method", "S256");
      authUrl.searchParams.set("id_token_add_organizations", "true");
      authUrl.searchParams.set("codex_cli_simplified_flow", "true");
      authUrl.searchParams.set("state", state);
      authUrl.searchParams.set("originator", "marketing-monitor");

      Bun.spawn(["open", authUrl.toString()]);
    });

    return result;
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "OAuth flow failed.",
    };
  }
}

export async function refreshOAuthTokenIfNeeded(): Promise<boolean> {
  const tokens = getStoredOAuthTokens();
  if (!tokens?.refreshToken || !tokens.expiresAt) return false;
  if (new Date(tokens.expiresAt).getTime() > Date.now()) return true; // still valid

  const refreshed = await refreshAccessToken(tokens.refreshToken);
  if (!refreshed) return false;

  const accountId = extractAccountId(refreshed) ?? tokens.accountId;
  const expiresAt = refreshed.expires_in
    ? new Date(Date.now() + refreshed.expires_in * 1000).toISOString()
    : null;

  saveOAuthTokens({
    accessToken: refreshed.access_token,
    refreshToken: refreshed.refresh_token ?? tokens.refreshToken,
    expiresAt,
    accountId,
  });

  return true;
}

// ── HTML response helper ─────────────────────────────────

function htmlResponse(title: string, body: string): Response {
  const html = `<!DOCTYPE html>
<html><head><title>${title}</title>
<style>body{font-family:system-ui;display:flex;justify-content:center;align-items:center;height:100vh;margin:0;background:#1a1a2e;color:#e0e0e0}
.card{text-align:center;padding:2rem;border-radius:12px;background:#16213e;box-shadow:0 4px 24px rgba(0,0,0,.3)}</style>
</head><body><div class="card"><h1>${title}</h1><p>${body}</p></div></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html" } });
}
