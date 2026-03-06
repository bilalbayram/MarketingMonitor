import type { CommandResult } from "../../shared/types";

export type AuthProfileSummary = {
  name: string;
  appId?: string;
  businessId?: string;
  graphVersion?: string;
  tokenType?: string;
  tokenRef?: string;
  pageId?: string;
  igUserId?: string;
  expiresAt?: string;
  authMode?: string;
  scopes: string[];
  raw: Record<string, any>;
};

function asRecord(value: unknown): Record<string, any> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, any>)
    : null;
}

export function parseAuthProfiles(result: CommandResult): AuthProfileSummary[] {
  if (result.mode !== "envelope" || !result.envelope.success) {
    return [];
  }

  const data = asRecord(result.envelope.data);
  const profiles = asRecord(data?.profiles);
  if (!profiles) return [];

  return Object.entries(profiles)
    .map(([name, rawValue]) => {
      const raw = asRecord(rawValue) ?? {};
      return {
        name,
        appId: raw.AppID || raw.app_id,
        businessId: raw.BusinessID || raw.business_id,
        graphVersion: raw.GraphVersion || raw.graph_version,
        tokenType: raw.TokenType || raw.token_type,
        tokenRef: raw.TokenRef || raw.token_ref,
        pageId: raw.PageID || raw.page_id,
        igUserId: raw.IGUserID || raw.ig_user_id,
        expiresAt: raw.ExpiresAt || raw.expires_at,
        authMode: raw.AuthMode || raw.auth_mode,
        scopes: Array.isArray(raw.Scopes) ? raw.Scopes : Array.isArray(raw.scopes) ? raw.scopes : [],
        raw,
      } satisfies AuthProfileSummary;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function resolveDefaultProfile(
  storedProfile: string | undefined,
  profiles: AuthProfileSummary[]
): string | null {
  const normalized = storedProfile?.trim() ?? "";
  if (normalized && profiles.some((profile) => profile.name === normalized)) {
    return normalized;
  }
  if (profiles.length === 1) {
    return profiles[0].name;
  }
  return null;
}
