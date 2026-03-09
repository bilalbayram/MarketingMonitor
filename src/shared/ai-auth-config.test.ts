import { describe, expect, it } from "bun:test";
import {
  DEFAULT_OPENAI_BASE_URL,
  DEFAULT_OPENAI_PROVIDER_NAME,
  inferAIAuthProviderPreset,
  mergeAIAuthDiscoveredModels,
  resolveAIAuthModelEntryMode,
  resolveAIAuthProviderDefaults,
  validateAIAuthSetup,
} from "./ai-auth-config";

describe("AI auth setup helpers", () => {
  it("infers the OpenAI preset from the stored default provider config", () => {
    expect(inferAIAuthProviderPreset({
      providerName: DEFAULT_OPENAI_PROVIDER_NAME,
      baseUrl: DEFAULT_OPENAI_BASE_URL,
    })).toBe("openai");
  });

  it("treats non-default providers as custom", () => {
    expect(inferAIAuthProviderPreset({
      providerName: "OpenRouter",
      baseUrl: "https://openrouter.ai/api/v1",
    })).toBe("custom");
  });

  it("returns fixed OpenAI defaults for the OpenAI preset", () => {
    expect(resolveAIAuthProviderDefaults("openai", {
      providerName: "Anything",
      baseUrl: "https://example.com/v1",
    })).toEqual({
      providerName: DEFAULT_OPENAI_PROVIDER_NAME,
      baseUrl: DEFAULT_OPENAI_BASE_URL,
    });
  });

  it("requires a model and API key when nothing is stored", () => {
    expect(validateAIAuthSetup({
      providerName: DEFAULT_OPENAI_PROVIDER_NAME,
      baseUrl: DEFAULT_OPENAI_BASE_URL,
      model: "",
      apiKey: "",
      allowStoredApiKeyFallback: false,
      requireModel: true,
    })).toEqual({
      valid: false,
      errors: {
        model: "Enter or select a model.",
        apiKey: "Enter an API key.",
      },
      resolvedProviderName: DEFAULT_OPENAI_PROVIDER_NAME,
      normalizedBaseUrl: DEFAULT_OPENAI_BASE_URL,
    });
  });

  it("allows reusing a stored key without a replacement input", () => {
    expect(validateAIAuthSetup({
      providerName: "Custom Provider",
      baseUrl: "https://api.example.com/v1/",
      model: "model-a",
      apiKey: "",
      allowStoredApiKeyFallback: true,
      requireModel: true,
    })).toEqual({
      valid: true,
      errors: {},
      resolvedProviderName: "Custom Provider",
      normalizedBaseUrl: "https://api.example.com/v1",
    });
  });

  it("requires a replacement key when stored-key fallback is disabled", () => {
    expect(validateAIAuthSetup({
      providerName: "Custom Provider",
      baseUrl: "https://api.example.com/v1",
      model: "model-a",
      apiKey: "",
      allowStoredApiKeyFallback: false,
      requireModel: true,
    })).toEqual({
      valid: false,
      errors: {
        apiKey: "Enter an API key.",
      },
      resolvedProviderName: "Custom Provider",
      normalizedBaseUrl: "https://api.example.com/v1",
    });
  });

  it("rejects API keys that look like URLs", () => {
    expect(validateAIAuthSetup({
      providerName: "Custom Provider",
      baseUrl: "https://api.example.com/v1",
      model: "model-a",
      apiKey: "https://openrouter.ai/api/v1/chat/completions",
      allowStoredApiKeyFallback: false,
      requireModel: true,
    })).toEqual({
      valid: false,
      errors: {
        apiKey: "API keys cannot be URLs.",
      },
      resolvedProviderName: "Custom Provider",
      normalizedBaseUrl: "https://api.example.com/v1",
    });
  });

  it("preserves a saved model that was not returned by discovery", () => {
    expect(mergeAIAuthDiscoveredModels([
      { id: "gpt-4o", name: "GPT-4o", provider: "openai" },
    ], "my-saved-model")).toEqual([
      { id: "gpt-4o", name: "GPT-4o", provider: "openai" },
      { id: "my-saved-model", name: "my-saved-model", provider: "Current selection" },
    ]);
  });

  it("switches to manual model entry when discovery returns nothing", () => {
    expect(resolveAIAuthModelEntryMode([])).toBe("manual");
    expect(resolveAIAuthModelEntryMode([
      { id: "gpt-4o", name: "GPT-4o", provider: "openai" },
    ])).toBe("dropdown");
  });
});
