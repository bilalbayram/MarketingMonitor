import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { AIAuthInfo, AIConversation, AISaveApiKeyParams } from "../shared/types";
import {
  clearAIAuthInfo,
  getStoredAIAuthInfo,
  getStoredAIApiKey,
  saveAIAuthInfo,
} from "./db";

const DEFAULT_PROVIDER_NAME = "OpenAI-compatible";
const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_MODEL = "gpt-4.1-mini";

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
