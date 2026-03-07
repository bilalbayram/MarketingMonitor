import type { AIChatMessage, AIConversation } from "../shared/types";
import type { AIToolExecutionContext } from "./ai-tools";
import { resolveAIProfileName, runToolRequest } from "./ai-tools";

const MAX_TOOL_PAYLOAD_CHARS = 8000;

function truncateText(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value;
  return `${value.slice(0, maxChars)}\n...[truncated]`;
}

function stringifyPayload(payload: unknown): string {
  if (payload == null) return "null";
  if (typeof payload === "string") return payload;

  try {
    return JSON.stringify(payload, null, 2);
  } catch {
    return String(payload);
  }
}

export function formatMessage(message: AIChatMessage): string {
  const label = `${message.role}/${message.kind}/${message.status}`;

  if (message.kind === "tool_call" || message.kind === "tool_result" || message.kind === "approval") {
    const payload = truncateText(stringifyPayload(message.jsonPayload), MAX_TOOL_PAYLOAD_CHARS);
    const prefix = message.text ? `${message.text}\n` : "";
    return `[${label}] ${prefix}${payload}`;
  }

  if (!message.text) {
    return `[${label}]`;
  }

  return `[${label}] ${message.text}`;
}

export function buildSystemPrompt(params: {
  conversation: AIConversation;
  profileName: string | null;
  accountId: string | null;
  accountSnapshot?: string | null;
}): string {
  const sections = [
    "You are the built-in AI assistant for Marketing Monitor.",
    "Be concise, grounded, and explicit about uncertainty.",
    "If tool data is present, rely on it instead of guessing.",
    "If a tool failed, explain the failure plainly and suggest the smallest sensible next step.",
    "Do not claim a mutation succeeded unless the tool result confirms it.",
    "Never invent ids, budgets, campaign state, or results.",
    "Use read tools when a grounded fetch can answer the question.",
    "Use mutation tools only when the user explicitly wants a change and all required identifiers are available.",
    "If the request is ambiguous or under-specified, ask a concise follow-up question.",
    "You can call multiple tools in sequence to fulfill complex requests (e.g. create a campaign then create an ad set for it).",
    "",
    "Context:",
    `Conversation title: ${params.conversation.title}`,
    `Profile: ${params.profileName || "(none selected)"}`,
    `Ad account: ${params.accountId || "(none selected)"}`,
    `Provider: ${params.conversation.providerName || "(unknown provider)"}`,
    `Model: ${params.conversation.model || "(no model selected)"}`,
  ];

  if (params.accountSnapshot) {
    sections.push("");
    sections.push(params.accountSnapshot);
  }

  return sections.join("\n");
}

export function buildConversationMessages(recentMessages: AIChatMessage[]): string {
  if (recentMessages.length === 0) return "(no prior messages)";
  return recentMessages.map(formatMessage).join("\n");
}

export function buildConversationTitle(sourceText: string): string {
  const sanitized = sourceText.replace(/\s+/g, " ").trim();
  if (!sanitized) return "New conversation";

  const words = sanitized.split(" ").slice(0, 7).join(" ");
  return words.length > 60 ? `${words.slice(0, 57)}...` : words;
}

// ── Account Snapshot (Phase 3) ───────────────────────────

export type AccountSnapshot = {
  campaigns: unknown[];
  insights: unknown;
  fetchedAt: string;
};

export async function buildAccountSnapshot(
  context: AIToolExecutionContext
): Promise<{ snapshot: AccountSnapshot; text: string } | null> {
  if (!context.accountId) return null;
  const profileName = resolveAIProfileName(context.profileName);

  try {
    const [campaignResult, insightsResult] = await Promise.all([
      runToolRequest("list_campaigns", "read", {
        commandPath: ["campaign", "list"],
        flags: {
          "account-id": context.accountId,
          "active-only": false,
          limit: 25,
          fields: "id,name,status,effective_status,objective",
        },
        globalFlags: {
          output: "json",
          ...(profileName ? { profile: profileName } : {}),
        },
      }),
      runToolRequest("get_insights", "read", {
        commandPath: ["insights", "run"],
        flags: {
          "account-id": context.accountId,
          level: "account",
          "date-preset": "last_7d",
          "metric-pack": "basic",
        },
        globalFlags: {
          output: "json",
          ...(profileName ? { profile: profileName } : {}),
        },
      }),
    ]);

    const campaigns = Array.isArray(campaignResult.payload) ? campaignResult.payload : [];
    const insights = insightsResult.payload;

    const activeCampaigns = campaigns.filter((c: any) => c?.effective_status === "ACTIVE" || c?.status === "ACTIVE");
    const pausedCampaigns = campaigns.filter((c: any) => c?.effective_status === "PAUSED" || c?.status === "PAUSED");

    const lines: string[] = [
      `Account snapshot (last 7 days):`,
      `${campaigns.length} campaigns (${activeCampaigns.length} active, ${pausedCampaigns.length} paused)`,
    ];

    if (insights && typeof insights === "object" && !Array.isArray(insights)) {
      const i = insights as Record<string, unknown>;
      const parts: string[] = [];
      if (i.spend !== undefined) parts.push(`Spend: $${i.spend}`);
      if (i.impressions !== undefined) parts.push(`${i.impressions} impressions`);
      if (i.clicks !== undefined) parts.push(`${i.clicks} clicks`);
      if (i.ctr !== undefined) parts.push(`CTR ${i.ctr}%`);
      if (parts.length > 0) lines.push(parts.join(" | "));
    } else if (Array.isArray(insights) && insights.length > 0) {
      const i = insights[0] as Record<string, unknown>;
      const parts: string[] = [];
      if (i.spend !== undefined) parts.push(`Spend: $${i.spend}`);
      if (i.impressions !== undefined) parts.push(`${i.impressions} impressions`);
      if (i.clicks !== undefined) parts.push(`${i.clicks} clicks`);
      if (i.ctr !== undefined) parts.push(`CTR ${i.ctr}%`);
      if (parts.length > 0) lines.push(parts.join(" | "));
    }

    if (activeCampaigns.length > 0) {
      lines.push("Active campaigns:");
      for (const c of activeCampaigns.slice(0, 10)) {
        const campaign = c as Record<string, unknown>;
        lines.push(`- ${campaign.name || "Untitled"} (ID: ${campaign.id}) — ${campaign.objective || "unknown objective"}`);
      }
      if (activeCampaigns.length > 10) {
        lines.push(`  ... and ${activeCampaigns.length - 10} more`);
      }
    }

    const snapshot: AccountSnapshot = {
      campaigns,
      insights,
      fetchedAt: new Date().toISOString(),
    };

    return { snapshot, text: lines.join("\n") };
  } catch {
    return null;
  }
}

export function isSnapshotStale(fetchedAt: string, maxAgeMinutes: number = 15): boolean {
  const age = Date.now() - new Date(fetchedAt).getTime();
  return age > maxAgeMinutes * 60_000;
}
