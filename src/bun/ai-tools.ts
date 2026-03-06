import { z } from "zod";
import type { CommandRequest, CommandResult } from "../shared/types";
import { executeCommand } from "./metacli";
import { getSettings } from "./db";

export type AIToolClassification = "read" | "mutation";

export type AIToolExecutionContext = {
  profileName: string | null;
  accountId: string | null;
};

export type AIToolExecutionResult = {
  toolName: AIToolName;
  classification: AIToolClassification;
  summary: string;
  payload: unknown;
  errorMessage: string | null;
  rawResult: CommandResult;
};

type AIToolDefinition<TInput> = {
  name: AIToolName;
  classification: AIToolClassification;
  description: string;
  argumentHelp: string;
  timeoutMs: number;
  inputSchema: z.ZodType<TInput>;
  summarizeArgs: (input: TInput, context: AIToolExecutionContext) => string;
  execute: (input: TInput, context: AIToolExecutionContext) => Promise<AIToolExecutionResult>;
};

const limitSchema = z.number().int().min(1).max(100).optional();
const optionalString = z.string().trim().min(1).optional();
const jsonRecordSchema = z.record(z.string(), z.unknown());
const idSchema = z.string().trim().min(1);

const listCampaignsInputSchema = z.object({
  accountId: optionalString,
  activeOnly: z.boolean().optional(),
  limit: limitSchema,
  name: optionalString,
  status: optionalString,
  effectiveStatus: optionalString,
  fields: optionalString,
});

const listAdsetsInputSchema = z.object({
  accountId: optionalString,
  campaignId: optionalString,
  activeOnly: z.boolean().optional(),
  limit: limitSchema,
  fields: optionalString,
});

const listAdsInputSchema = z.object({
  accountId: optionalString,
  campaignId: optionalString,
  adsetId: optionalString,
  activeOnly: z.boolean().optional(),
  limit: limitSchema,
  fields: optionalString,
});

const getInsightsInputSchema = z.object({
  accountId: optionalString,
  level: z.enum(["account", "campaign", "adset", "ad"]).optional(),
  datePreset: z
    .enum(["today", "yesterday", "last_7d", "last_14d", "last_30d", "this_month", "last_month", "maximum"])
    .optional(),
  metricPack: z.enum(["basic", "quality"]).optional(),
  breakdowns: optionalString,
  limit: limitSchema,
});

const listAudiencesInputSchema = z.object({
  accountId: optionalString,
  kind: z.enum(["all", "custom", "saved"]).optional(),
  limit: limitSchema,
  fields: optionalString,
});

const listCreativesInputSchema = z.object({
  accountId: optionalString,
  limit: limitSchema,
  fields: optionalString,
});

const listProfilesInputSchema = z.object({});

const apiGetInputSchema = z.object({
  path: z.string().trim().min(1),
  fields: optionalString,
  params: optionalString,
  limit: limitSchema,
  pageSize: limitSchema,
  followNext: z.boolean().optional(),
});

const pauseCampaignInputSchema = z.object({
  campaignId: idSchema,
});

const resumeCampaignInputSchema = z.object({
  campaignId: idSchema,
});

const updateCampaignBudgetInputSchema = z
  .object({
    campaignId: idSchema,
    dailyBudget: z.number().positive().optional(),
    lifetimeBudget: z.number().positive().optional(),
    confirmBudgetChange: z.boolean().optional(),
  })
  .refine(
    (value) => value.dailyBudget !== undefined || value.lifetimeBudget !== undefined,
    "Provide at least one budget field."
  );

const createCampaignInputSchema = z.object({
  accountId: optionalString,
  json: jsonRecordSchema,
  dryRun: z.boolean().optional(),
  confirmBudgetChange: z.boolean().optional(),
});

const pauseAdInputSchema = z.object({
  adId: idSchema,
});

const resumeAdInputSchema = z.object({
  adId: idSchema,
});

const createAdInputSchema = z.object({
  accountId: optionalString,
  json: jsonRecordSchema,
});

export const aiToolIntentSchema = z.discriminatedUnion("toolName", [
  z.object({
    toolName: z.literal("respond"),
    rationale: z.string().trim().min(1),
  }),
  z.object({
    toolName: z.literal("list_campaigns"),
    rationale: z.string().trim().min(1),
    args: listCampaignsInputSchema,
  }),
  z.object({
    toolName: z.literal("list_adsets"),
    rationale: z.string().trim().min(1),
    args: listAdsetsInputSchema,
  }),
  z.object({
    toolName: z.literal("list_ads"),
    rationale: z.string().trim().min(1),
    args: listAdsInputSchema,
  }),
  z.object({
    toolName: z.literal("get_insights"),
    rationale: z.string().trim().min(1),
    args: getInsightsInputSchema,
  }),
  z.object({
    toolName: z.literal("list_audiences"),
    rationale: z.string().trim().min(1),
    args: listAudiencesInputSchema,
  }),
  z.object({
    toolName: z.literal("list_creatives"),
    rationale: z.string().trim().min(1),
    args: listCreativesInputSchema,
  }),
  z.object({
    toolName: z.literal("list_profiles"),
    rationale: z.string().trim().min(1),
    args: listProfilesInputSchema,
  }),
  z.object({
    toolName: z.literal("api_get"),
    rationale: z.string().trim().min(1),
    args: apiGetInputSchema,
  }),
  z.object({
    toolName: z.literal("pause_campaign"),
    rationale: z.string().trim().min(1),
    args: pauseCampaignInputSchema,
  }),
  z.object({
    toolName: z.literal("resume_campaign"),
    rationale: z.string().trim().min(1),
    args: resumeCampaignInputSchema,
  }),
  z.object({
    toolName: z.literal("update_campaign_budget"),
    rationale: z.string().trim().min(1),
    args: updateCampaignBudgetInputSchema,
  }),
  z.object({
    toolName: z.literal("create_campaign"),
    rationale: z.string().trim().min(1),
    args: createCampaignInputSchema,
  }),
  z.object({
    toolName: z.literal("pause_ad"),
    rationale: z.string().trim().min(1),
    args: pauseAdInputSchema,
  }),
  z.object({
    toolName: z.literal("resume_ad"),
    rationale: z.string().trim().min(1),
    args: resumeAdInputSchema,
  }),
  z.object({
    toolName: z.literal("create_ad"),
    rationale: z.string().trim().min(1),
    args: createAdInputSchema,
  }),
]);

export type AIToolIntent = z.infer<typeof aiToolIntentSchema>;
export type AIToolName = Exclude<AIToolIntent["toolName"], "respond">;

function resolveProfileName(profileName: string | null): string | null {
  if (profileName?.trim()) return profileName.trim();

  const fallback = getSettings().default_profile?.trim();
  return fallback || null;
}

function resolveAccountId(explicitAccountId: string | undefined, contextAccountId: string | null): string | null {
  return explicitAccountId?.trim() || contextAccountId?.trim() || null;
}

function toGraphAccountId(accountId: string): string {
  return accountId.startsWith("act_") ? accountId : `act_${accountId}`;
}

function requireAccountId(accountId: string | null, toolName: string): string {
  if (!accountId) {
    throw new Error(`${toolName} requires an ad account. Select one in the sidebar or provide an accountId.`);
  }

  return accountId;
}

function buildRequest(params: {
  commandPath: string[];
  args?: string[];
  flags?: Record<string, string | boolean | number>;
  profileName?: string | null;
}): CommandRequest {
  const profileName = resolveProfileName(params.profileName ?? null);
  return {
    commandPath: params.commandPath,
    args: params.args,
    flags: params.flags,
    globalFlags: {
      output: "json",
      ...(profileName ? { profile: profileName } : {}),
    },
  };
}

function isCommandSuccess(result: CommandResult): boolean {
  if (result.mode === "stream") return true;
  return result.envelope.success;
}

function extractCommandPayload(result: CommandResult): unknown {
  if (result.mode === "stream") {
    return result.lines.map((line) => line.data);
  }

  if (result.envelope.success) {
    return result.envelope.data ?? null;
  }

  return {
    error: result.envelope.error ?? null,
  };
}

function extractCommandError(result: CommandResult): string | null {
  if (result.mode === "stream") return null;
  return result.envelope.success ? null : result.envelope.error?.message ?? "Tool execution failed.";
}

function summarizePayload(payload: unknown): string {
  if (Array.isArray(payload)) {
    return `Returned ${payload.length} row(s).`;
  }

  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    if (Array.isArray(record.data)) {
      return `Returned ${record.data.length} row(s).`;
    }

    const keys = Object.keys(record);
    if (keys.length === 0) {
      return "Returned an empty object.";
    }

    return `Returned data with keys: ${keys.slice(0, 6).join(", ")}.`;
  }

  if (typeof payload === "string") {
    return payload.length > 120 ? `${payload.slice(0, 117)}...` : payload;
  }

  return "Tool completed.";
}

async function runToolRequest(
  toolName: AIToolName,
  classification: AIToolClassification,
  request: CommandRequest
): Promise<AIToolExecutionResult> {
  const rawResult = await executeCommand({ request });
  const payload = extractCommandPayload(rawResult);
  const errorMessage = extractCommandError(rawResult);
  const summary = errorMessage ? errorMessage : summarizePayload(payload);

  return {
    toolName,
    classification,
    summary,
    payload,
    errorMessage,
    rawResult,
  };
}

const toolDefinitions = {
  list_campaigns: {
    name: "list_campaigns",
    classification: "read",
    description: "List campaigns for the selected ad account, with optional name/status filters.",
    argumentHelp: "{ accountId?, activeOnly?, limit?, name?, status?, effectiveStatus?, fields? }",
    timeoutMs: 45_000,
    inputSchema: listCampaignsInputSchema,
    summarizeArgs: (input, context) => {
      const accountId = resolveAccountId(input.accountId, context.accountId);
      return `List campaigns for account ${accountId || "(current account)"}`;
    },
    execute: async (input, context) => {
      const accountId = requireAccountId(resolveAccountId(input.accountId, context.accountId), "list_campaigns");
      return runToolRequest(
        "list_campaigns",
        "read",
        buildRequest({
          commandPath: ["campaign", "list"],
          profileName: context.profileName,
          flags: {
            "account-id": accountId,
            fields: input.fields || "id,name,status,effective_status,objective",
            ...(input.activeOnly ? { "active-only": true } : {}),
            ...(input.limit ? { limit: input.limit } : {}),
            ...(input.name ? { name: input.name } : {}),
            ...(input.status ? { status: input.status } : {}),
            ...(input.effectiveStatus ? { "effective-status": input.effectiveStatus } : {}),
          },
        })
      );
    },
  },
  list_adsets: {
    name: "list_adsets",
    classification: "read",
    description: "List ad sets for the selected account, optionally filtered by campaign.",
    argumentHelp: "{ accountId?, campaignId?, activeOnly?, limit?, fields? }",
    timeoutMs: 45_000,
    inputSchema: listAdsetsInputSchema,
    summarizeArgs: (input, context) => {
      const accountId = resolveAccountId(input.accountId, context.accountId);
      return `List ad sets for account ${accountId || "(current account)"}`;
    },
    execute: async (input, context) => {
      const accountId = requireAccountId(resolveAccountId(input.accountId, context.accountId), "list_adsets");
      return runToolRequest(
        "list_adsets",
        "read",
        buildRequest({
          commandPath: ["adset", "list"],
          profileName: context.profileName,
          flags: {
            "account-id": accountId,
            fields: input.fields || "id,name,status,effective_status,campaign_id",
            ...(input.campaignId ? { "campaign-id": input.campaignId } : {}),
            ...(input.activeOnly ? { "active-only": true } : {}),
            ...(input.limit ? { limit: input.limit } : {}),
          },
        })
      );
    },
  },
  list_ads: {
    name: "list_ads",
    classification: "read",
    description: "List ads for the selected account, optionally filtered by campaign or ad set.",
    argumentHelp: "{ accountId?, campaignId?, adsetId?, activeOnly?, limit?, fields? }",
    timeoutMs: 45_000,
    inputSchema: listAdsInputSchema,
    summarizeArgs: (input, context) => {
      const accountId = resolveAccountId(input.accountId, context.accountId);
      return `List ads for account ${accountId || "(current account)"}`;
    },
    execute: async (input, context) => {
      const accountId = requireAccountId(resolveAccountId(input.accountId, context.accountId), "list_ads");
      return runToolRequest(
        "list_ads",
        "read",
        buildRequest({
          commandPath: ["ad", "list"],
          profileName: context.profileName,
          flags: {
            "account-id": accountId,
            fields: input.fields || "id,name,status,effective_status,adset_id,campaign_id",
            ...(input.campaignId ? { "campaign-id": input.campaignId } : {}),
            ...(input.adsetId ? { "adset-id": input.adsetId } : {}),
            ...(input.activeOnly ? { "active-only": true } : {}),
            ...(input.limit ? { limit: input.limit } : {}),
          },
        })
      );
    },
  },
  get_insights: {
    name: "get_insights",
    classification: "read",
    description: "Run an insights query for the selected account at account, campaign, ad set, or ad level.",
    argumentHelp: "{ accountId?, level?, datePreset?, metricPack?, breakdowns?, limit? }",
    timeoutMs: 60_000,
    inputSchema: getInsightsInputSchema,
    summarizeArgs: (input, context) => {
      const accountId = resolveAccountId(input.accountId, context.accountId);
      return `Run ${input.level || "account"} insights for account ${accountId || "(current account)"}`;
    },
    execute: async (input, context) => {
      const accountId = requireAccountId(resolveAccountId(input.accountId, context.accountId), "get_insights");
      return runToolRequest(
        "get_insights",
        "read",
        buildRequest({
          commandPath: ["insights", "run"],
          profileName: context.profileName,
          flags: {
            "account-id": accountId,
            level: input.level || "account",
            "date-preset": input.datePreset || "last_7d",
            "metric-pack": input.metricPack || "basic",
            ...(input.breakdowns ? { breakdowns: input.breakdowns } : {}),
            ...(input.limit ? { limit: input.limit } : {}),
          },
        })
      );
    },
  },
  list_audiences: {
    name: "list_audiences",
    classification: "read",
    description: "List audiences for the selected account.",
    argumentHelp: "{ accountId?, kind?, limit?, fields? }",
    timeoutMs: 45_000,
    inputSchema: listAudiencesInputSchema,
    summarizeArgs: (input, context) => {
      const accountId = resolveAccountId(input.accountId, context.accountId);
      return `List audiences for account ${accountId || "(current account)"}`;
    },
    execute: async (input, context) => {
      const accountId = requireAccountId(resolveAccountId(input.accountId, context.accountId), "list_audiences");
      return runToolRequest(
        "list_audiences",
        "read",
        buildRequest({
          commandPath: ["audience", "list"],
          profileName: context.profileName,
          flags: {
            "account-id": accountId,
            kind: input.kind || "all",
            fields: input.fields || "id,name,subtype,delivery_status,approximate_count_lower_bound",
            ...(input.limit ? { limit: input.limit } : {}),
          },
        })
      );
    },
  },
  list_creatives: {
    name: "list_creatives",
    classification: "read",
    description: "List ad creatives for the selected account via Graph API.",
    argumentHelp: "{ accountId?, limit?, fields? }",
    timeoutMs: 45_000,
    inputSchema: listCreativesInputSchema,
    summarizeArgs: (input, context) => {
      const accountId = resolveAccountId(input.accountId, context.accountId);
      return `List creatives for account ${accountId || "(current account)"}`;
    },
    execute: async (input, context) => {
      const accountId = requireAccountId(resolveAccountId(input.accountId, context.accountId), "list_creatives");
      return runToolRequest(
        "list_creatives",
        "read",
        buildRequest({
          commandPath: ["api", "get"],
          profileName: context.profileName,
          args: [`/${toGraphAccountId(accountId)}/adcreatives`],
          flags: {
            fields:
              input.fields ||
              "id,name,title,body,status,image_hash,thumbnail_url,object_type",
            ...(input.limit ? { limit: input.limit } : { "page-size": 100, "follow-next": true }),
          },
        })
      );
    },
  },
  list_profiles: {
    name: "list_profiles",
    classification: "read",
    description: "List available metacli auth profiles on this machine.",
    argumentHelp: "{}",
    timeoutMs: 20_000,
    inputSchema: listProfilesInputSchema,
    summarizeArgs: () => "List available auth profiles",
    execute: async (_input, _context) => {
      return runToolRequest(
        "list_profiles",
        "read",
        buildRequest({
          commandPath: ["auth", "list"],
        })
      );
    },
  },
  api_get: {
    name: "api_get",
    classification: "read",
    description: "Fetch a specific Graph API path when the dedicated tools are too narrow.",
    argumentHelp: "{ path, fields?, params?, limit?, pageSize?, followNext? }",
    timeoutMs: 45_000,
    inputSchema: apiGetInputSchema,
    summarizeArgs: (input) => `Fetch Graph path ${input.path}`,
    execute: async (input, context) => {
      return runToolRequest(
        "api_get",
        "read",
        buildRequest({
          commandPath: ["api", "get"],
          profileName: context.profileName,
          args: [input.path],
          flags: {
            ...(input.fields ? { fields: input.fields } : {}),
            ...(input.params ? { params: input.params } : {}),
            ...(input.limit ? { limit: input.limit } : {}),
            ...(input.pageSize ? { "page-size": input.pageSize } : {}),
            ...(input.followNext ? { "follow-next": true } : {}),
          },
        })
      );
    },
  },
  pause_campaign: {
    name: "pause_campaign",
    classification: "mutation",
    description: "Pause a campaign by id.",
    argumentHelp: "{ campaignId }",
    timeoutMs: 45_000,
    inputSchema: pauseCampaignInputSchema,
    summarizeArgs: (input) => `Pause campaign ${input.campaignId}`,
    execute: async (input, context) => {
      return runToolRequest(
        "pause_campaign",
        "mutation",
        buildRequest({
          commandPath: ["campaign", "pause"],
          profileName: context.profileName,
          flags: { "campaign-id": input.campaignId },
        })
      );
    },
  },
  resume_campaign: {
    name: "resume_campaign",
    classification: "mutation",
    description: "Resume a paused campaign by id.",
    argumentHelp: "{ campaignId }",
    timeoutMs: 45_000,
    inputSchema: resumeCampaignInputSchema,
    summarizeArgs: (input) => `Resume campaign ${input.campaignId}`,
    execute: async (input, context) => {
      return runToolRequest(
        "resume_campaign",
        "mutation",
        buildRequest({
          commandPath: ["campaign", "resume"],
          profileName: context.profileName,
          flags: { "campaign-id": input.campaignId },
        })
      );
    },
  },
  update_campaign_budget: {
    name: "update_campaign_budget",
    classification: "mutation",
    description: "Update the daily and/or lifetime budget for a campaign.",
    argumentHelp: "{ campaignId, dailyBudget?, lifetimeBudget?, confirmBudgetChange? }",
    timeoutMs: 45_000,
    inputSchema: updateCampaignBudgetInputSchema,
    summarizeArgs: (input) => {
      const values = [
        input.dailyBudget !== undefined ? `daily=${input.dailyBudget}` : null,
        input.lifetimeBudget !== undefined ? `lifetime=${input.lifetimeBudget}` : null,
      ].filter(Boolean);
      return `Update campaign ${input.campaignId} budget (${values.join(", ")})`;
    },
    execute: async (input, context) => {
      const params = [
        input.dailyBudget !== undefined ? `daily_budget=${input.dailyBudget}` : null,
        input.lifetimeBudget !== undefined ? `lifetime_budget=${input.lifetimeBudget}` : null,
      ]
        .filter(Boolean)
        .join(",");

      return runToolRequest(
        "update_campaign_budget",
        "mutation",
        buildRequest({
          commandPath: ["campaign", "update"],
          profileName: context.profileName,
          flags: {
            "campaign-id": input.campaignId,
            params,
            ...(input.confirmBudgetChange ? { "confirm-budget-change": true } : {}),
          },
        })
      );
    },
  },
  create_campaign: {
    name: "create_campaign",
    classification: "mutation",
    description: "Create a campaign for the selected account using a JSON payload.",
    argumentHelp: "{ accountId?, json, dryRun?, confirmBudgetChange? }",
    timeoutMs: 60_000,
    inputSchema: createCampaignInputSchema,
    summarizeArgs: (input, context) => {
      const accountId = resolveAccountId(input.accountId, context.accountId);
      return `Create campaign in account ${accountId || "(current account)"}`;
    },
    execute: async (input, context) => {
      const accountId = requireAccountId(resolveAccountId(input.accountId, context.accountId), "create_campaign");
      return runToolRequest(
        "create_campaign",
        "mutation",
        buildRequest({
          commandPath: ["campaign", "create"],
          profileName: context.profileName,
          flags: {
            "account-id": accountId,
            json: JSON.stringify(input.json),
            ...(input.dryRun ? { "dry-run": true } : {}),
            ...(input.confirmBudgetChange ? { "confirm-budget-change": true } : {}),
          },
        })
      );
    },
  },
  pause_ad: {
    name: "pause_ad",
    classification: "mutation",
    description: "Pause an ad by id.",
    argumentHelp: "{ adId }",
    timeoutMs: 45_000,
    inputSchema: pauseAdInputSchema,
    summarizeArgs: (input) => `Pause ad ${input.adId}`,
    execute: async (input, context) => {
      return runToolRequest(
        "pause_ad",
        "mutation",
        buildRequest({
          commandPath: ["ad", "pause"],
          profileName: context.profileName,
          flags: { "ad-id": input.adId },
        })
      );
    },
  },
  resume_ad: {
    name: "resume_ad",
    classification: "mutation",
    description: "Resume an ad by id.",
    argumentHelp: "{ adId }",
    timeoutMs: 45_000,
    inputSchema: resumeAdInputSchema,
    summarizeArgs: (input) => `Resume ad ${input.adId}`,
    execute: async (input, context) => {
      return runToolRequest(
        "resume_ad",
        "mutation",
        buildRequest({
          commandPath: ["ad", "resume"],
          profileName: context.profileName,
          flags: { "ad-id": input.adId },
        })
      );
    },
  },
  create_ad: {
    name: "create_ad",
    classification: "mutation",
    description: "Create an ad for the selected account using a JSON payload.",
    argumentHelp: "{ accountId?, json }",
    timeoutMs: 60_000,
    inputSchema: createAdInputSchema,
    summarizeArgs: (input, context) => {
      const accountId = resolveAccountId(input.accountId, context.accountId);
      return `Create ad in account ${accountId || "(current account)"}`;
    },
    execute: async (input, context) => {
      const accountId = requireAccountId(resolveAccountId(input.accountId, context.accountId), "create_ad");
      return runToolRequest(
        "create_ad",
        "mutation",
        buildRequest({
          commandPath: ["ad", "create"],
          profileName: context.profileName,
          flags: {
            "account-id": accountId,
            json: JSON.stringify(input.json),
          },
        })
      );
    },
  },
} satisfies Record<AIToolName, AIToolDefinition<any>>;

export function getAIToolDefinition(toolName: AIToolName): AIToolDefinition<any> {
  return toolDefinitions[toolName];
}

export function getAIToolCatalogDescriptions(): string[] {
  return Object.values(toolDefinitions).map(
    (tool) =>
      `${tool.name} [${tool.classification}] ${tool.description} Args: ${tool.argumentHelp}`
  );
}

export async function executeAITool(
  toolName: AIToolName,
  args: unknown,
  context: AIToolExecutionContext
): Promise<AIToolExecutionResult> {
  const tool = getAIToolDefinition(toolName);
  const input = tool.inputSchema.parse(args);
  const result = await tool.execute(input, context);

  if (!isCommandSuccess(result.rawResult) && !result.errorMessage) {
    return {
      ...result,
      errorMessage: "Tool execution failed.",
    };
  }

  return result;
}

export function summarizeAIToolArgs(
  toolName: AIToolName,
  args: unknown,
  context: AIToolExecutionContext
): string {
  const tool = getAIToolDefinition(toolName);
  const input = tool.inputSchema.parse(args);
  return tool.summarizeArgs(input, context);
}
