import { normalizeAIBaseUrl } from "./ai-types";

export const DEFAULT_OPENAI_PROVIDER_NAME = "OpenAI-compatible";
export const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";

export type AIAuthProviderPresetId = "openai" | "custom";
export type AIAuthApiKeyMode = "keep" | "replace";
export type AIAuthModelEntryMode = "dropdown" | "manual";
export type AIAuthFieldName = "providerName" | "baseUrl" | "model" | "apiKey";

export type AIModelInfo = {
  id: string;
  name: string;
  provider: string;
};

export type AIAuthFieldErrors = Partial<Record<AIAuthFieldName, string>>;

export type AIAuthLocalValidationResult = {
  valid: boolean;
  errors: AIAuthFieldErrors;
  resolvedProviderName: string;
  normalizedBaseUrl: string;
};

export type AIVerifyApiKeyConfigParams = {
  providerName?: string;
  baseUrl: string;
  apiKey?: string;
};

export type AIVerifyApiKeyConfigResult = {
  success: boolean;
  providerName: string;
  baseUrl: string;
  message: string;
  models: AIModelInfo[];
};

type AIAuthValidationParams = {
  providerName?: string | null;
  baseUrl: string;
  model?: string | null;
  apiKey?: string | null;
  allowStoredApiKeyFallback: boolean;
  requireModel: boolean;
};

type AIAuthResolvedProvider = {
  providerName: string;
  baseUrl: string;
};

export function inferAIAuthProviderPreset(input: {
  providerName?: string | null;
  baseUrl?: string | null;
} | null): AIAuthProviderPresetId {
  const normalizedBaseUrl = normalizeAIBaseUrl(input?.baseUrl);
  const normalizedProviderName = normalizeProviderName(input?.providerName);

  if (
    normalizedBaseUrl === DEFAULT_OPENAI_BASE_URL &&
    (!normalizedProviderName ||
      normalizedProviderName === normalizeProviderName(DEFAULT_OPENAI_PROVIDER_NAME) ||
      normalizedProviderName === "openai")
  ) {
    return "openai";
  }

  return "custom";
}

export function getAIAuthPresetLabel(presetId: AIAuthProviderPresetId): string {
  return presetId === "openai" ? "OpenAI" : "Custom";
}

export function getDefaultAIAuthApiKeyMode(hasStoredApiKey: boolean): AIAuthApiKeyMode {
  return hasStoredApiKey ? "keep" : "replace";
}

export function requiresAIAuthApiKeyInput(
  hasStoredApiKey: boolean,
  apiKeyMode: AIAuthApiKeyMode
): boolean {
  return !hasStoredApiKey || apiKeyMode === "replace";
}

export function resolveAIAuthProviderDefaults(
  presetId: AIAuthProviderPresetId,
  input: {
    providerName?: string | null;
    baseUrl?: string | null;
  }
): AIAuthResolvedProvider {
  if (presetId === "openai") {
    return {
      providerName: DEFAULT_OPENAI_PROVIDER_NAME,
      baseUrl: DEFAULT_OPENAI_BASE_URL,
    };
  }

  return {
    providerName: input.providerName?.trim() ?? "",
    baseUrl: input.baseUrl?.trim() ?? "",
  };
}

export function validateAIAuthSetup(params: AIAuthValidationParams): AIAuthLocalValidationResult {
  const resolvedProvider = resolveProviderForValidation(params.providerName, params.baseUrl);
  const errors: AIAuthFieldErrors = {};
  const model = params.model?.trim() ?? "";
  const apiKey = params.apiKey?.trim() ?? "";

  if (!resolvedProvider.providerName) {
    errors.providerName = "Enter a provider name.";
  }

  if (!resolvedProvider.baseUrl) {
    errors.baseUrl = "Enter a base URL.";
  } else if (!isValidHttpUrl(resolvedProvider.baseUrl)) {
    errors.baseUrl = "Enter a valid http(s) base URL.";
  }

  if (params.requireModel && !model) {
    errors.model = "Enter or select a model.";
  }

  if (!apiKey && !params.allowStoredApiKeyFallback) {
    errors.apiKey = "Enter an API key.";
  } else if (apiKey && isUrlLikeApiKey(apiKey)) {
    errors.apiKey = "API keys cannot be URLs.";
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    resolvedProviderName: resolvedProvider.providerName,
    normalizedBaseUrl: resolvedProvider.baseUrl
      ? normalizeAIBaseUrl(resolvedProvider.baseUrl)
      : "",
  };
}

export function isUrlLikeApiKey(value: string | null | undefined): boolean {
  const trimmed = value?.trim() ?? "";
  return trimmed.startsWith("http://") || trimmed.startsWith("https://");
}

export function resolveAIAuthModelEntryMode(models: AIModelInfo[]): AIAuthModelEntryMode {
  return models.length > 0 ? "dropdown" : "manual";
}

export function mergeAIAuthDiscoveredModels(
  discoveredModels: AIModelInfo[],
  currentModel: string
): AIModelInfo[] {
  const deduped = new Map<string, AIModelInfo>();

  for (const model of discoveredModels) {
    if (!model.id) continue;
    deduped.set(model.id, model);
  }

  const trimmedCurrentModel = currentModel.trim();
  if (trimmedCurrentModel && !deduped.has(trimmedCurrentModel)) {
    deduped.set(trimmedCurrentModel, {
      id: trimmedCurrentModel,
      name: trimmedCurrentModel,
      provider: "Current selection",
    });
  }

  return Array.from(deduped.values());
}

function resolveProviderForValidation(
  providerName: string | null | undefined,
  baseUrl: string
): AIAuthResolvedProvider {
  const normalizedBaseUrl = normalizeAIBaseUrl(baseUrl);
  const trimmedProviderName = providerName?.trim() ?? "";

  if (!trimmedProviderName && normalizedBaseUrl === DEFAULT_OPENAI_BASE_URL) {
    return {
      providerName: DEFAULT_OPENAI_PROVIDER_NAME,
      baseUrl: normalizedBaseUrl,
    };
  }

  return {
    providerName: trimmedProviderName,
    baseUrl: baseUrl.trim(),
  };
}

function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function normalizeProviderName(providerName: string | null | undefined): string {
  return (providerName ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
