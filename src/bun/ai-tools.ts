import { z } from "zod";
import { tool } from "ai";
import type { CommandRequest, CommandResult } from "../shared/types";
import { executeCommand } from "./metacli";
import { getSettings } from "./db";

export type AIToolClassification = "read" | "mutation";

export type AIToolExecutionContext = {
  profileName: string | null;
  accountId: string | null;
};

export type AIToolExecutionResult = {
  toolName: string;
  classification: AIToolClassification;
  summary: string;
  payload: unknown;
  errorMessage: string | null;
  rawResult: CommandResult;
};

// ── Schema primitives ────────────────────────────────────

const limitSchema = z.number().int().min(1).max(100).optional();
const optionalString = z.string().trim().min(1).optional();
const jsonRecordSchema = z.record(z.string(), z.unknown());
const idSchema = z.string().trim().min(1);

// ── Helpers ──────────────────────────────────────────────

export function resolveAIProfileName(profileName: string | null): string | null {
  if (profileName?.trim()) return profileName.trim();
  const fallback = getSettings().default_profile?.trim();
  return fallback || null;
}

export function resolveAIAccountId(explicitAccountId: string | undefined, contextAccountId: string | null): string | null {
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
  const profileName = resolveAIProfileName(params.profileName ?? null);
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
  return { error: result.envelope.error ?? null };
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
    if (keys.length === 0) return "Returned an empty object.";
    return `Returned data with keys: ${keys.slice(0, 6).join(", ")}.`;
  }
  if (typeof payload === "string") {
    return payload.length > 120 ? `${payload.slice(0, 117)}...` : payload;
  }
  return "Tool completed.";
}

export async function runToolRequest(
  toolName: string,
  classification: AIToolClassification,
  request: CommandRequest
): Promise<AIToolExecutionResult> {
  const rawResult = await executeCommand({ request });
  const payload = extractCommandPayload(rawResult);
  const errorMessage = extractCommandError(rawResult);
  const summary = errorMessage ? errorMessage : summarizePayload(payload);

  return { toolName, classification, summary, payload, errorMessage, rawResult };
}

// ── Classification lookup ────────────────────────────────

const toolClassifications: Record<string, AIToolClassification> = {
  list_campaigns: "read",
  list_adsets: "read",
  list_ads: "read",
  get_insights: "read",
  list_audiences: "read",
  list_creatives: "read",
  list_profiles: "read",
  api_get: "read",
  get_audience: "read",
  pause_campaign: "mutation",
  resume_campaign: "mutation",
  update_campaign_budget: "mutation",
  create_campaign: "mutation",
  pause_ad: "mutation",
  resume_ad: "mutation",
  create_ad: "mutation",
  create_adset: "mutation",
  update_adset: "mutation",
  pause_adset: "mutation",
  resume_adset: "mutation",
  clone_campaign: "mutation",
  create_audience: "mutation",
  update_audience: "mutation",
  delete_audience: "mutation",
  create_creative: "mutation",
  ig_publish_feed: "mutation",
  ig_publish_reel: "mutation",
  ig_list_conversations: "read",
  ig_reply_conversation: "mutation",
  msgr_list_conversations: "read",
  msgr_reply_conversation: "mutation",
  msgr_set_auto_reply: "mutation",
};

export function getToolClassification(toolName: string): AIToolClassification {
  return toolClassifications[toolName] ?? "read";
}

export function isMutationTool(toolName: string): boolean {
  return getToolClassification(toolName) === "mutation";
}

// ── Summarize args (for human-readable descriptions) ─────

export function summarizeAIToolArgs(
  toolName: string,
  args: unknown,
  context: AIToolExecutionContext
): string {
  const input = args as Record<string, unknown>;
  const accountId = resolveAIAccountId(input?.accountId as string | undefined, context.accountId);
  const acctLabel = accountId || "(current account)";

  switch (toolName) {
    case "list_campaigns": return `List campaigns for account ${acctLabel}`;
    case "list_adsets": return `List ad sets for account ${acctLabel}`;
    case "list_ads": return `List ads for account ${acctLabel}`;
    case "get_insights": return `Run ${(input?.level as string) || "account"} insights for account ${acctLabel}`;
    case "list_audiences": return `List audiences for account ${acctLabel}`;
    case "list_creatives": return `List creatives for account ${acctLabel}`;
    case "list_profiles": return "List available auth profiles";
    case "api_get": return `Fetch Graph path ${input?.path || ""}`;
    case "pause_campaign": return `Pause campaign ${input?.campaignId || ""}`;
    case "resume_campaign": return `Resume campaign ${input?.campaignId || ""}`;
    case "update_campaign_budget": {
      const values = [
        input?.dailyBudget !== undefined ? `daily=${input.dailyBudget}` : null,
        input?.lifetimeBudget !== undefined ? `lifetime=${input.lifetimeBudget}` : null,
      ].filter(Boolean);
      return `Update campaign ${input?.campaignId || ""} budget (${values.join(", ")})`;
    }
    case "create_campaign": return `Create campaign in account ${acctLabel}`;
    case "pause_ad": return `Pause ad ${input?.adId || ""}`;
    case "resume_ad": return `Resume ad ${input?.adId || ""}`;
    case "create_ad": return `Create ad in account ${acctLabel}`;
    case "create_adset": return `Create ad set in account ${acctLabel}`;
    case "update_adset": return `Update ad set ${input?.adsetId || ""}`;
    case "pause_adset": return `Pause ad set ${input?.adsetId || ""}`;
    case "resume_adset": return `Resume ad set ${input?.adsetId || ""}`;
    case "clone_campaign": return `Clone campaign ${input?.campaignId || ""}`;
    case "get_audience": return `Get audience ${input?.audienceId || ""}`;
    case "create_audience": return `Create audience in account ${acctLabel}`;
    case "update_audience": return `Update audience ${input?.audienceId || ""}`;
    case "delete_audience": return `Delete audience ${input?.audienceId || ""}`;
    case "create_creative": return `Create creative in account ${acctLabel}`;
    case "ig_publish_feed": return `Publish Instagram feed post`;
    case "ig_publish_reel": return `Publish Instagram reel`;
    case "ig_list_conversations": return "List Instagram DM conversations";
    case "ig_reply_conversation": return `Reply to IG DM recipient ${input?.recipientId || ""}`;
    case "msgr_list_conversations": return "List Messenger conversations";
    case "msgr_reply_conversation": return `Reply to Messenger recipient ${input?.recipientId || ""}`;
    case "msgr_set_auto_reply": return "Set Messenger auto-reply greeting";
    default: return `${toolName}`;
  }
}

// ── AI SDK tool definitions ──────────────────────────────
// These are the "raw" tool definitions without execute functions.
// The execute functions are wired in ai.ts where we have access to
// the approval flow and event emitter.

export function buildAITools(context: AIToolExecutionContext) {
  return {
    list_campaigns: tool({
      description: "List campaigns for the selected ad account, with optional name/status filters.",
      inputSchema: z.object({
        accountId: optionalString,
        activeOnly: z.boolean().optional(),
        limit: limitSchema,
        name: optionalString,
        status: optionalString,
        effectiveStatus: optionalString,
        fields: optionalString,
      }),
      execute: async (input) => {
        const accountId = requireAccountId(resolveAIAccountId(input.accountId, context.accountId), "list_campaigns");
        const result = await runToolRequest("list_campaigns", "read", buildRequest({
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
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    list_adsets: tool({
      description: "List ad sets for the selected account, optionally filtered by campaign.",
      inputSchema: z.object({
        accountId: optionalString,
        campaignId: optionalString,
        activeOnly: z.boolean().optional(),
        limit: limitSchema,
        fields: optionalString,
      }),
      execute: async (input) => {
        const accountId = requireAccountId(resolveAIAccountId(input.accountId, context.accountId), "list_adsets");
        const result = await runToolRequest("list_adsets", "read", buildRequest({
          commandPath: ["adset", "list"],
          profileName: context.profileName,
          flags: {
            "account-id": accountId,
            fields: input.fields || "id,name,status,effective_status,campaign_id",
            ...(input.campaignId ? { "campaign-id": input.campaignId } : {}),
            ...(input.activeOnly ? { "active-only": true } : {}),
            ...(input.limit ? { limit: input.limit } : {}),
          },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    list_ads: tool({
      description: "List ads for the selected account, optionally filtered by campaign or ad set.",
      inputSchema: z.object({
        accountId: optionalString,
        campaignId: optionalString,
        adsetId: optionalString,
        activeOnly: z.boolean().optional(),
        limit: limitSchema,
        fields: optionalString,
      }),
      execute: async (input) => {
        const accountId = requireAccountId(resolveAIAccountId(input.accountId, context.accountId), "list_ads");
        const result = await runToolRequest("list_ads", "read", buildRequest({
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
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    get_insights: tool({
      description: "Run an insights query for the selected account at account, campaign, ad set, or ad level.",
      inputSchema: z.object({
        accountId: optionalString,
        level: z.enum(["account", "campaign", "adset", "ad"]).optional(),
        datePreset: z.enum(["today", "yesterday", "last_7d", "last_14d", "last_30d", "this_month", "last_month", "maximum"]).optional(),
        metricPack: z.enum(["basic", "quality"]).optional(),
        breakdowns: optionalString,
        limit: limitSchema,
      }),
      execute: async (input) => {
        const accountId = requireAccountId(resolveAIAccountId(input.accountId, context.accountId), "get_insights");
        const result = await runToolRequest("get_insights", "read", buildRequest({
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
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    list_audiences: tool({
      description: "List audiences for the selected account.",
      inputSchema: z.object({
        accountId: optionalString,
        kind: z.enum(["all", "custom", "saved"]).optional(),
        limit: limitSchema,
        fields: optionalString,
      }),
      execute: async (input) => {
        const accountId = requireAccountId(resolveAIAccountId(input.accountId, context.accountId), "list_audiences");
        const result = await runToolRequest("list_audiences", "read", buildRequest({
          commandPath: ["audience", "list"],
          profileName: context.profileName,
          flags: {
            "account-id": accountId,
            kind: input.kind || "all",
            fields: input.fields || "id,name,subtype,delivery_status,approximate_count_lower_bound",
            ...(input.limit ? { limit: input.limit } : {}),
          },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    list_creatives: tool({
      description: "List ad creatives for the selected account via Graph API.",
      inputSchema: z.object({
        accountId: optionalString,
        limit: limitSchema,
        fields: optionalString,
      }),
      execute: async (input) => {
        const accountId = requireAccountId(resolveAIAccountId(input.accountId, context.accountId), "list_creatives");
        const result = await runToolRequest("list_creatives", "read", buildRequest({
          commandPath: ["api", "get"],
          profileName: context.profileName,
          args: [`/${toGraphAccountId(accountId)}/adcreatives`],
          flags: {
            fields: input.fields || "id,name,title,body,status,image_hash,thumbnail_url,object_type",
            ...(input.limit ? { limit: input.limit } : { "page-size": 100, "follow-next": true }),
          },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    list_profiles: tool({
      description: "List available metacli auth profiles on this machine.",
      inputSchema: z.object({}),
      execute: async () => {
        const result = await runToolRequest("list_profiles", "read", buildRequest({
          commandPath: ["auth", "list"],
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    api_get: tool({
      description: "Fetch a specific Graph API path when the dedicated tools are too narrow.",
      inputSchema: z.object({
        path: z.string().trim().min(1),
        fields: optionalString,
        params: optionalString,
        limit: limitSchema,
        pageSize: limitSchema,
        followNext: z.boolean().optional(),
      }),
      execute: async (input) => {
        const result = await runToolRequest("api_get", "read", buildRequest({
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
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    // ── Mutation tools (existing) ────────────────────────────

    pause_campaign: tool({
      description: "Pause a campaign by id.",
      inputSchema: z.object({ campaignId: idSchema }),
      execute: async (input) => {
        const result = await runToolRequest("pause_campaign", "mutation", buildRequest({
          commandPath: ["campaign", "pause"],
          profileName: context.profileName,
          flags: { "campaign-id": input.campaignId },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    resume_campaign: tool({
      description: "Resume a paused campaign by id.",
      inputSchema: z.object({ campaignId: idSchema }),
      execute: async (input) => {
        const result = await runToolRequest("resume_campaign", "mutation", buildRequest({
          commandPath: ["campaign", "resume"],
          profileName: context.profileName,
          flags: { "campaign-id": input.campaignId },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    update_campaign_budget: tool({
      description: "Update the daily and/or lifetime budget for a campaign. Provide at least one budget field.",
      inputSchema: z.object({
        campaignId: idSchema,
        dailyBudget: z.number().positive().optional(),
        lifetimeBudget: z.number().positive().optional(),
        confirmBudgetChange: z.boolean().optional(),
      }),
      execute: async (input) => {
        const params = [
          input.dailyBudget !== undefined ? `daily_budget=${input.dailyBudget}` : null,
          input.lifetimeBudget !== undefined ? `lifetime_budget=${input.lifetimeBudget}` : null,
        ].filter(Boolean).join(",");
        const result = await runToolRequest("update_campaign_budget", "mutation", buildRequest({
          commandPath: ["campaign", "update"],
          profileName: context.profileName,
          flags: {
            "campaign-id": input.campaignId,
            params,
            ...(input.confirmBudgetChange ? { "confirm-budget-change": true } : {}),
          },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    create_campaign: tool({
      description: "Create a campaign for the selected account using a JSON payload.",
      inputSchema: z.object({
        accountId: optionalString,
        json: jsonRecordSchema,
        dryRun: z.boolean().optional(),
        confirmBudgetChange: z.boolean().optional(),
      }),
      execute: async (input) => {
        const accountId = requireAccountId(resolveAIAccountId(input.accountId, context.accountId), "create_campaign");
        const result = await runToolRequest("create_campaign", "mutation", buildRequest({
          commandPath: ["campaign", "create"],
          profileName: context.profileName,
          flags: {
            "account-id": accountId,
            json: JSON.stringify(input.json),
            ...(input.dryRun ? { "dry-run": true } : {}),
            ...(input.confirmBudgetChange ? { "confirm-budget-change": true } : {}),
          },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    pause_ad: tool({
      description: "Pause an ad by id.",
      inputSchema: z.object({ adId: idSchema }),
      execute: async (input) => {
        const result = await runToolRequest("pause_ad", "mutation", buildRequest({
          commandPath: ["ad", "pause"],
          profileName: context.profileName,
          flags: { "ad-id": input.adId },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    resume_ad: tool({
      description: "Resume an ad by id.",
      inputSchema: z.object({ adId: idSchema }),
      execute: async (input) => {
        const result = await runToolRequest("resume_ad", "mutation", buildRequest({
          commandPath: ["ad", "resume"],
          profileName: context.profileName,
          flags: { "ad-id": input.adId },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    create_ad: tool({
      description: "Create an ad for the selected account using a JSON payload.",
      inputSchema: z.object({
        accountId: optionalString,
        json: jsonRecordSchema,
      }),
      execute: async (input) => {
        const accountId = requireAccountId(resolveAIAccountId(input.accountId, context.accountId), "create_ad");
        const result = await runToolRequest("create_ad", "mutation", buildRequest({
          commandPath: ["ad", "create"],
          profileName: context.profileName,
          flags: {
            "account-id": accountId,
            json: JSON.stringify(input.json),
          },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    // ── New tools (Phase 2) ──────────────────────────────────

    create_adset: tool({
      description: "Create an ad set for the selected account using a JSON payload.",
      inputSchema: z.object({
        accountId: optionalString,
        json: jsonRecordSchema,
      }),
      execute: async (input) => {
        const accountId = requireAccountId(resolveAIAccountId(input.accountId, context.accountId), "create_adset");
        const result = await runToolRequest("create_adset", "mutation", buildRequest({
          commandPath: ["adset", "create"],
          profileName: context.profileName,
          flags: {
            "account-id": accountId,
            json: JSON.stringify(input.json),
          },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    update_adset: tool({
      description: "Update an ad set by id using parameters.",
      inputSchema: z.object({
        adsetId: idSchema,
        params: z.string().trim().min(1).describe("Comma-separated key=value pairs"),
      }),
      execute: async (input) => {
        const result = await runToolRequest("update_adset", "mutation", buildRequest({
          commandPath: ["adset", "update"],
          profileName: context.profileName,
          flags: {
            "adset-id": input.adsetId,
            params: input.params,
          },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    pause_adset: tool({
      description: "Pause an ad set by id.",
      inputSchema: z.object({ adsetId: idSchema }),
      execute: async (input) => {
        const result = await runToolRequest("pause_adset", "mutation", buildRequest({
          commandPath: ["adset", "pause"],
          profileName: context.profileName,
          flags: { "adset-id": input.adsetId },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    resume_adset: tool({
      description: "Resume an ad set by id.",
      inputSchema: z.object({ adsetId: idSchema }),
      execute: async (input) => {
        const result = await runToolRequest("resume_adset", "mutation", buildRequest({
          commandPath: ["adset", "resume"],
          profileName: context.profileName,
          flags: { "adset-id": input.adsetId },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    clone_campaign: tool({
      description: "Clone an existing campaign by id.",
      inputSchema: z.object({ campaignId: idSchema }),
      execute: async (input) => {
        const result = await runToolRequest("clone_campaign", "mutation", buildRequest({
          commandPath: ["campaign", "clone"],
          profileName: context.profileName,
          flags: { "campaign-id": input.campaignId },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    get_audience: tool({
      description: "Get details for a specific audience by id.",
      inputSchema: z.object({
        audienceId: idSchema,
        fields: optionalString,
      }),
      execute: async (input) => {
        const result = await runToolRequest("get_audience", "read", buildRequest({
          commandPath: ["audience", "get"],
          profileName: context.profileName,
          flags: {
            "audience-id": input.audienceId,
            ...(input.fields ? { fields: input.fields } : {}),
          },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    create_audience: tool({
      description: "Create a custom audience for the selected account using a JSON payload.",
      inputSchema: z.object({
        accountId: optionalString,
        json: jsonRecordSchema,
      }),
      execute: async (input) => {
        const accountId = requireAccountId(resolveAIAccountId(input.accountId, context.accountId), "create_audience");
        const result = await runToolRequest("create_audience", "mutation", buildRequest({
          commandPath: ["audience", "create"],
          profileName: context.profileName,
          flags: {
            "account-id": accountId,
            json: JSON.stringify(input.json),
          },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    update_audience: tool({
      description: "Update an audience by id using parameters.",
      inputSchema: z.object({
        audienceId: idSchema,
        params: z.string().trim().min(1).describe("Comma-separated key=value pairs"),
      }),
      execute: async (input) => {
        const result = await runToolRequest("update_audience", "mutation", buildRequest({
          commandPath: ["audience", "update"],
          profileName: context.profileName,
          flags: {
            "audience-id": input.audienceId,
            params: input.params,
          },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    delete_audience: tool({
      description: "Delete an audience by id.",
      inputSchema: z.object({ audienceId: idSchema }),
      execute: async (input) => {
        const result = await runToolRequest("delete_audience", "mutation", buildRequest({
          commandPath: ["audience", "delete"],
          profileName: context.profileName,
          flags: { "audience-id": input.audienceId },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    create_creative: tool({
      description: "Create an ad creative for the selected account using a JSON payload.",
      inputSchema: z.object({
        accountId: optionalString,
        json: jsonRecordSchema,
      }),
      execute: async (input) => {
        const accountId = requireAccountId(resolveAIAccountId(input.accountId, context.accountId), "create_creative");
        const result = await runToolRequest("create_creative", "mutation", buildRequest({
          commandPath: ["creative", "create"],
          profileName: context.profileName,
          flags: {
            "account-id": accountId,
            json: JSON.stringify(input.json),
          },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    ig_publish_feed: tool({
      description: "Publish a feed post to Instagram. Requires an IG user id and media URL.",
      inputSchema: z.object({
        igUserId: idSchema.describe("Instagram user ID"),
        imageUrl: z.string().url().describe("Public URL of the image"),
        caption: optionalString,
      }),
      execute: async (input) => {
        const result = await runToolRequest("ig_publish_feed", "mutation", buildRequest({
          commandPath: ["ig", "publish", "feed"],
          profileName: context.profileName,
          flags: {
            "ig-user-id": input.igUserId,
            "image-url": input.imageUrl,
            ...(input.caption ? { caption: input.caption } : {}),
          },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    ig_publish_reel: tool({
      description: "Publish a reel to Instagram. Requires an IG user id and video URL.",
      inputSchema: z.object({
        igUserId: idSchema.describe("Instagram user ID"),
        videoUrl: z.string().url().describe("Public URL of the video"),
        caption: optionalString,
      }),
      execute: async (input) => {
        const result = await runToolRequest("ig_publish_reel", "mutation", buildRequest({
          commandPath: ["ig", "publish", "reel"],
          profileName: context.profileName,
          flags: {
            "ig-user-id": input.igUserId,
            "video-url": input.videoUrl,
            ...(input.caption ? { caption: input.caption } : {}),
          },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    // ── IG & Messenger Conversation tools ────────────────────

    ig_list_conversations: tool({
      description: "List Instagram DM conversations for an IG user. Optionally filter by platform (ig or messenger).",
      inputSchema: z.object({
        igUserId: idSchema.describe("Instagram user ID"),
        platform: z.enum(["ig", "messenger"]).optional(),
        limit: limitSchema,
      }),
      execute: async (input) => {
        const result = await runToolRequest("ig_list_conversations", "read", buildRequest({
          commandPath: ["ig", "conversations", "list"],
          profileName: context.profileName,
          flags: {
            "ig-user-id": input.igUserId,
            ...(input.platform ? { platform: input.platform } : {}),
            ...(input.limit ? { limit: input.limit } : {}),
          },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    ig_reply_conversation: tool({
      description: "Reply to an Instagram DM conversation. Requires IG user id, recipient id, and message text.",
      inputSchema: z.object({
        igUserId: idSchema.describe("Instagram user ID"),
        recipientId: idSchema.describe("Recipient user ID"),
        message: z.string().trim().min(1).describe("Message text to send"),
      }),
      execute: async (input) => {
        const result = await runToolRequest("ig_reply_conversation", "mutation", buildRequest({
          commandPath: ["ig", "conversations", "reply"],
          profileName: context.profileName,
          flags: {
            "ig-user-id": input.igUserId,
            "recipient-id": input.recipientId,
            message: input.message,
          },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    msgr_list_conversations: tool({
      description: "List Messenger conversations for a Facebook page.",
      inputSchema: z.object({
        pageId: idSchema.describe("Facebook Page ID"),
        limit: limitSchema,
      }),
      execute: async (input) => {
        const result = await runToolRequest("msgr_list_conversations", "read", buildRequest({
          commandPath: ["msgr", "conversations", "list"],
          profileName: context.profileName,
          flags: {
            "page-id": input.pageId,
            ...(input.limit ? { limit: input.limit } : {}),
          },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    msgr_reply_conversation: tool({
      description: "Reply to a Messenger conversation. Requires recipient id and message text.",
      inputSchema: z.object({
        recipientId: idSchema.describe("Recipient user ID"),
        message: z.string().trim().min(1).describe("Message text to send"),
      }),
      execute: async (input) => {
        const result = await runToolRequest("msgr_reply_conversation", "mutation", buildRequest({
          commandPath: ["msgr", "conversations", "reply"],
          profileName: context.profileName,
          flags: {
            "recipient-id": input.recipientId,
            message: input.message,
          },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),

    msgr_set_auto_reply: tool({
      description: "Set Messenger auto-reply greeting text for a Facebook page.",
      inputSchema: z.object({
        pageId: idSchema.describe("Facebook Page ID"),
        message: z.string().trim().min(1).describe("Greeting message text"),
        locale: optionalString.describe("Locale code, e.g. en_US"),
      }),
      execute: async (input) => {
        const result = await runToolRequest("msgr_set_auto_reply", "mutation", buildRequest({
          commandPath: ["msgr", "auto-reply", "set"],
          profileName: context.profileName,
          flags: {
            "page-id": input.pageId,
            message: input.message,
            ...(input.locale ? { locale: input.locale } : {}),
          },
        }));
        return { summary: result.summary, payload: result.payload, errorMessage: result.errorMessage };
      },
    }),
  };
}

export type AIToolSet = ReturnType<typeof buildAITools>;
export type AIToolName = keyof AIToolSet;
