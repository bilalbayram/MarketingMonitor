import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { AIAuthInfo, AIConversation, AISaveApiKeyParams } from "../shared/types";
import {
  clearAIAuthInfo,
  getStoredAIAuthInfo,
  getStoredAIApiKey,
  saveAIAuthInfo,
  getStoredOAuthTokens,
  saveOAuthTokens,
} from "./db";

const DEFAULT_PROVIDER_NAME = "OpenAI-compatible";
const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_MODEL = "gpt-4.1-mini";

// ── OAuth Constants ──────────────────────────────────────

const OAUTH_CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
const OAUTH_ISSUER = "https://auth.openai.com";
const OAUTH_REDIRECT_PORT = 1455;
const OAUTH_REDIRECT_URI = `http://localhost:${OAUTH_REDIRECT_PORT}/auth/callback`;
const CODEX_API_ENDPOINT = "https://chatgpt.com/backend-api/codex/responses";

function normalizeBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim();
  if (!trimmed) return DEFAULT_BASE_URL;
  return trimmed.endsWith("/") ? trimmed.slice(0, -1) : trimmed;
}

function normalizeProviderName(providerName: string): string {
  const slug = providerName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return slug || "openai-compatible";
}

export function getAIAuthInfo(): AIAuthInfo {
  const stored = getStoredAIAuthInfo();
  if (!stored) {
    return {
      providerName: DEFAULT_PROVIDER_NAME,
      baseUrl: DEFAULT_BASE_URL,
      model: DEFAULT_MODEL,
      authType: "api_key",
      hasApiKey: false,
      updatedAt: null,
    };
  }

  // Check for OAuth tokens
  if (stored.authType === "oauth") {
    const tokens = getStoredOAuthTokens();
    return {
      ...stored,
      providerName: stored.providerName || DEFAULT_PROVIDER_NAME,
      baseUrl: normalizeBaseUrl(stored.baseUrl),
      model: stored.model || DEFAULT_MODEL,
      hasApiKey: true, // OAuth acts as having auth
      oauthAccountId: tokens?.accountId ?? undefined,
      oauthExpiresAt: tokens?.expiresAt ?? undefined,
    };
  }

  return {
    ...stored,
    providerName: stored.providerName || DEFAULT_PROVIDER_NAME,
    baseUrl: normalizeBaseUrl(stored.baseUrl),
    model: stored.model || DEFAULT_MODEL,
  };
}

export function saveAIApiKey(params: AISaveApiKeyParams): AIAuthInfo {
  return saveAIAuthInfo({
    providerName: params.providerName?.trim() || DEFAULT_PROVIDER_NAME,
    baseUrl: normalizeBaseUrl(params.baseUrl),
    model: params.model.trim() || DEFAULT_MODEL,
    apiKey: params.apiKey.trim(),
  });
}

export function clearAIAuth(): void {
  clearAIAuthInfo();
}

export function resolveAIModel(conversation?: Pick<AIConversation, "providerBaseUrl" | "model">) {
  const authInfo = getAIAuthInfo();

  if (authInfo.authType === "oauth") {
    return resolveOAuthModel(authInfo, conversation);
  }

  const apiKey = getStoredAIApiKey();
  if (!apiKey) {
    throw new Error("Save an API key in the AI drawer before sending messages.");
  }

  const baseUrl = normalizeBaseUrl(conversation?.providerBaseUrl || authInfo.baseUrl);
  const modelId = conversation?.model || authInfo.model || DEFAULT_MODEL;
  const provider = createOpenAICompatible({
    name: normalizeProviderName(authInfo.providerName),
    baseURL: baseUrl,
    apiKey,
  });

  return {
    providerName: authInfo.providerName,
    baseUrl,
    modelId,
    model: provider.chatModel(modelId),
  };
}

// ── OAuth Model Resolution ───────────────────────────────

function resolveOAuthModel(authInfo: AIAuthInfo, conversation?: Pick<AIConversation, "providerBaseUrl" | "model">) {
  const tokens = getStoredOAuthTokens();
  if (!tokens?.accessToken) {
    throw new Error("OAuth tokens not found. Please log in again.");
  }

  // Check if token needs refresh
  if (tokens.expiresAt && new Date(tokens.expiresAt).getTime() < Date.now()) {
    if (tokens.refreshToken) {
      // Token expired but we have a refresh token — try refreshing synchronously is not possible,
      // so we'll just throw and let the user re-auth. In practice, token refresh happens before this.
      throw new Error("OAuth token expired. Please log in again.");
    }
    throw new Error("OAuth token expired. Please log in again.");
  }

  const modelId = conversation?.model || authInfo.model || DEFAULT_MODEL;

  // Create provider with custom fetch that injects OAuth headers and rewrites URL
  const oauthFetch = createOAuthFetch(tokens.accessToken, tokens.accountId);

  const provider = createOpenAICompatible({
    name: "codex-oauth",
    baseURL: DEFAULT_BASE_URL,
    apiKey: "oauth-placeholder", // Required by SDK but overridden by custom fetch
    fetch: oauthFetch,
  });

  return {
    providerName: "ChatGPT (OAuth)",
    baseUrl: DEFAULT_BASE_URL,
    modelId,
    model: provider.chatModel(modelId),
  };
}

function createOAuthFetch(accessToken: string, accountId: string | null): typeof globalThis.fetch {
  return (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const headers = new Headers(init?.headers);

    // Remove any existing authorization and set OAuth bearer
    headers.delete("Authorization");
    headers.set("Authorization", `Bearer ${accessToken}`);

    if (accountId) {
      headers.set("ChatGPT-Account-Id", accountId);
    }

    // Rewrite URL to Codex endpoint
    let targetUrl = url;
    if (url.includes("/chat/completions") || url.includes("/responses")) {
      targetUrl = CODEX_API_ENDPOINT;
    }

    return fetch(targetUrl, {
      ...init,
      headers,
    });
  }) as typeof globalThis.fetch;
}

// ── OAuth PKCE Flow ──────────────────────────────────────

function generateCodeVerifier(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

async function generateCodeChallenge(verifier: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(verifier);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return base64UrlEncode(new Uint8Array(digest));
}

function base64UrlEncode(bytes: Uint8Array): string {
  return Buffer.from(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function extractAccountIdFromJwt(token: string): string | null {
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const payload = JSON.parse(Buffer.from(parts[1], "base64").toString());
    return payload?.["https://api.openai.com/auth"]?.["user_id"]
      ?? payload?.sub
      ?? null;
  } catch {
    return null;
  }
}

export async function startOAuthFlow(): Promise<{ success: boolean; error?: string }> {
  try {
    const codeVerifier = generateCodeVerifier();
    const codeChallenge = await generateCodeChallenge(codeVerifier);
    const state = crypto.randomUUID();

    // Start local HTTP server for callback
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
            return new Response(htmlPage("Login Failed", `Error: ${error}. You can close this tab.`), {
              headers: { "Content-Type": "text/html" },
            });
          }

          if (receivedState !== state) {
            clearTimeout(timeout);
            callbackServer?.stop();
            resolve({ success: false, error: "Invalid OAuth state parameter." });
            return new Response(htmlPage("Login Failed", "Invalid state parameter. You can close this tab."), {
              headers: { "Content-Type": "text/html" },
            });
          }

          if (!code) {
            clearTimeout(timeout);
            callbackServer?.stop();
            resolve({ success: false, error: "No authorization code received." });
            return new Response(htmlPage("Login Failed", "No code received. You can close this tab."), {
              headers: { "Content-Type": "text/html" },
            });
          }

          // Exchange code for tokens
          try {
            const tokenResponse = await fetch(`${OAUTH_ISSUER}/oauth/token`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                grant_type: "authorization_code",
                client_id: OAUTH_CLIENT_ID,
                code,
                redirect_uri: OAUTH_REDIRECT_URI,
                code_verifier: codeVerifier,
              }),
            });

            if (!tokenResponse.ok) {
              const errorText = await tokenResponse.text();
              clearTimeout(timeout);
              callbackServer?.stop();
              resolve({ success: false, error: `Token exchange failed: ${errorText}` });
              return new Response(htmlPage("Login Failed", "Token exchange failed. You can close this tab."), {
                headers: { "Content-Type": "text/html" },
              });
            }

            const tokenData = await tokenResponse.json() as {
              access_token: string;
              refresh_token?: string;
              expires_in?: number;
              id_token?: string;
            };

            const accountId = extractAccountIdFromJwt(tokenData.id_token || tokenData.access_token);
            const expiresAt = tokenData.expires_in
              ? new Date(Date.now() + tokenData.expires_in * 1000).toISOString()
              : null;

            // Save OAuth tokens
            saveOAuthTokens({
              accessToken: tokenData.access_token,
              refreshToken: tokenData.refresh_token ?? null,
              expiresAt,
              accountId,
            });

            clearTimeout(timeout);
            callbackServer?.stop();
            resolve({ success: true });

            return new Response(
              htmlPage("Login Successful", "You are now logged in. You can close this tab and return to Marketing Monitor."),
              { headers: { "Content-Type": "text/html" } }
            );
          } catch (exchangeError) {
            clearTimeout(timeout);
            callbackServer?.stop();
            const msg = exchangeError instanceof Error ? exchangeError.message : "Unknown error";
            resolve({ success: false, error: `Token exchange failed: ${msg}` });
            return new Response(htmlPage("Login Failed", "Token exchange failed. You can close this tab."), {
              headers: { "Content-Type": "text/html" },
            });
          }
        },
      });

      // Build authorization URL
      const authUrl = new URL(`${OAUTH_ISSUER}/oauth/authorize`);
      authUrl.searchParams.set("client_id", OAUTH_CLIENT_ID);
      authUrl.searchParams.set("redirect_uri", OAUTH_REDIRECT_URI);
      authUrl.searchParams.set("response_type", "code");
      authUrl.searchParams.set("scope", "openid profile email offline_access");
      authUrl.searchParams.set("code_challenge", codeChallenge);
      authUrl.searchParams.set("code_challenge_method", "S256");
      authUrl.searchParams.set("state", state);
      authUrl.searchParams.set("originator", "marketing-monitor");

      // Open browser
      const openCmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open";
      Bun.spawn([openCmd, authUrl.toString()]);
    });

    return result;
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "OAuth flow failed.",
    };
  }
}

export async function refreshOAuthToken(): Promise<boolean> {
  const tokens = getStoredOAuthTokens();
  if (!tokens?.refreshToken) return false;

  try {
    const response = await fetch(`${OAUTH_ISSUER}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        grant_type: "refresh_token",
        client_id: OAUTH_CLIENT_ID,
        refresh_token: tokens.refreshToken,
      }),
    });

    if (!response.ok) return false;

    const data = await response.json() as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      id_token?: string;
    };

    const accountId = extractAccountIdFromJwt(data.id_token || data.access_token) ?? tokens.accountId;
    const expiresAt = data.expires_in
      ? new Date(Date.now() + data.expires_in * 1000).toISOString()
      : null;

    saveOAuthTokens({
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? tokens.refreshToken,
      expiresAt,
      accountId,
    });

    return true;
  } catch {
    return false;
  }
}

function htmlPage(title: string, body: string): string {
  return `<!DOCTYPE html>
<html><head><title>${title}</title>
<style>body{font-family:system-ui;display:flex;justify-content:center;align-items:center;height:100vh;margin:0;background:#1a1a2e;color:#e0e0e0}
.card{text-align:center;padding:2rem;border-radius:12px;background:#16213e;box-shadow:0 4px 24px rgba(0,0,0,.3)}</style>
</head><body><div class="card"><h1>${title}</h1><p>${body}</p></div></body></html>`;
}
