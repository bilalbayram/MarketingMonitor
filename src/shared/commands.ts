import type { CommandRoute, NavGroup, FormField } from "./types";

// ── Shared Field Builders ────────────────────────────────

function globalFlag(key: string, label: string, opts: Partial<FormField> = {}): FormField {
  return { key, label, source: "globalFlag", type: "text", required: false, ...opts };
}

function flag(key: string, label: string, opts: Partial<FormField> = {}): FormField {
  return { key, label, source: "flag", type: "text", required: false, ...opts };
}

function arg(key: string, label: string, opts: Partial<FormField> = {}): FormField {
  return { key, label, source: "arg", type: "text", required: true, ...opts };
}

const profileField = globalFlag("profile", "Profile", { placeholder: "default", helpText: "Auth profile name" });
const versionField = flag("version", "API Version", { placeholder: "v25.0", helpText: "Graph API version override" });
const accountIdField = flag("account-id", "Account ID", { placeholder: "123456789", helpText: "Numeric ad account ID" });
const fieldsField = flag("fields", "Fields", { placeholder: "id,name,status", helpText: "Comma-separated Graph fields" });
const limitField = flag("limit", "Limit", { type: "number", placeholder: "25" });
const pageSizeField = flag("page-size", "Page Size", { type: "number", placeholder: "25" });
const followNextField = flag("follow-next", "Follow Pagination", { type: "boolean" });
const nameFilterField = flag("name", "Name Filter", { placeholder: "Filter by name..." });
const statusFilterField = flag("status", "Status Filter", { placeholder: "ACTIVE,PAUSED" });
const effectiveStatusField = flag("effective-status", "Effective Status", { placeholder: "ACTIVE,PAUSED" });
const activeOnlyField = flag("active-only", "Active Only", { type: "boolean" });
const paramsField = flag("params", "Parameters", { placeholder: "key=value,key2=value2", helpText: "Comma-separated k=v params" });
const jsonField = flag("json", "JSON Payload", { type: "json", placeholder: '{"name": "value"}' });
const schemaDirField = flag("schema-dir", "Schema Dir", { helpText: "Schema pack root directory" });
const dryRunField = flag("dry-run", "Dry Run", { type: "boolean", helpText: "Preview without executing" });
const confirmBudgetField = flag("confirm-budget-change", "Confirm Budget", { type: "boolean" });
const domainPolicyField = flag("domain-policy", "Domain Policy", {
  type: "select",
  options: [{ value: "strict", label: "Strict" }, { value: "skip", label: "Skip" }],
  defaultValue: "strict",
});

// ── Route Registry ───────────────────────────────────────

export const ROUTES: CommandRoute[] = [
  // ─── Auth ────────────────────────────────────────────
  {
    routeId: "auth.list",
    navGroup: "Auth",
    title: "List Profiles",
    breadcrumb: ["Auth", "List"],
    commandPath: ["auth", "list"],
    fields: [],
    supportsCache: true,
  },
  {
    routeId: "auth.add.systemUser",
    navGroup: "Auth",
    title: "Add System User",
    breadcrumb: ["Auth", "Add System User"],
    commandPath: ["auth", "add", "system-user"],
    fields: [
      profileField,
      flag("business-id", "Business ID", { required: true }),
      flag("app-id", "App ID", { required: true }),
      flag("token", "Access Token", { required: true, placeholder: "EAAx..." }),
      flag("app-secret", "App Secret", { required: true }),
    ],
  },
  {
    routeId: "auth.setup",
    navGroup: "Auth",
    title: "Setup",
    description: "Guided auth setup with browser callback",
    breadcrumb: ["Auth", "Setup"],
    commandPath: ["auth", "setup"],
    fields: [
      profileField,
      flag("app-id", "App ID", { required: true }),
      flag("app-secret", "App Secret", { required: true }),
      flag("mode", "Auth Mode", { type: "select", options: [{ value: "both", label: "Both" }, { value: "facebook", label: "Facebook" }, { value: "instagram", label: "Instagram" }], defaultValue: "both" }),
      flag("scope-pack", "Scope Pack", { type: "select", options: [{ value: "solo_smb", label: "Solo SMB" }, { value: "ads_only", label: "Ads Only" }, { value: "ig_publish", label: "IG Publish" }], defaultValue: "solo_smb" }),
      flag("scopes", "Custom Scopes", { placeholder: "ads_management,ads_read", helpText: "Overrides --scope-pack" }),
      flag("page-id", "Page ID", { helpText: "Optional page binding" }),
      flag("ig-user-id", "IG User ID", { helpText: "Optional Instagram binding" }),
      flag("open-browser", "Open Browser", { type: "boolean", defaultValue: true }),
      flag("non-interactive", "Non-Interactive", { type: "boolean" }),
    ],
  },
  {
    routeId: "auth.login",
    navGroup: "Auth",
    title: "Login (Browser)",
    breadcrumb: ["Auth", "Login"],
    commandPath: ["auth", "login"],
    fields: [
      profileField,
      flag("app-id", "App ID", { required: true }),
      flag("app-secret", "App Secret", { required: true }),
      flag("scopes", "Scopes", { required: true, placeholder: "ads_management,ads_read" }),
      flag("open-browser", "Open Browser", { type: "boolean", defaultValue: true }),
    ],
  },
  {
    routeId: "auth.loginManual",
    navGroup: "Auth",
    title: "Login (Manual)",
    breadcrumb: ["Auth", "Login Manual"],
    commandPath: ["auth", "login-manual"],
    fields: [
      profileField,
      flag("app-id", "App ID", { required: true }),
      flag("app-secret", "App Secret", { required: true }),
      flag("redirect-uri", "Redirect URI", { required: true }),
      flag("scopes", "Scopes", { required: true }),
      flag("code", "Authorization Code", { required: true }),
    ],
  },
  {
    routeId: "auth.discover",
    navGroup: "Auth",
    title: "Discover",
    breadcrumb: ["Auth", "Discover"],
    commandPath: ["auth", "discover"],
    fields: [
      profileField,
      flag("mode", "Discovery Mode", { type: "select", required: true, options: [{ value: "pages", label: "Pages" }, { value: "ig", label: "Instagram" }] }),
    ],
  },
  {
    routeId: "auth.pageToken",
    navGroup: "Auth",
    title: "Page Token",
    breadcrumb: ["Auth", "Page Token"],
    commandPath: ["auth", "page-token"],
    fields: [
      profileField,
      flag("page-id", "Page ID", { required: true }),
      flag("source-profile", "Source Profile", { required: true, helpText: "Profile with user/system token" }),
    ],
  },
  {
    routeId: "auth.appTokenSet",
    navGroup: "Auth",
    title: "App Token Set",
    breadcrumb: ["Auth", "App Token"],
    commandPath: ["auth", "app-token", "set"],
    fields: [
      profileField,
      flag("app-id", "App ID", { required: true }),
      flag("app-secret", "App Secret", { required: true }),
    ],
  },
  {
    routeId: "auth.validate",
    navGroup: "Auth",
    title: "Validate",
    breadcrumb: ["Auth", "Validate"],
    commandPath: ["auth", "validate"],
    fields: [
      profileField,
      flag("min-ttl", "Min TTL", { placeholder: "72h" }),
      flag("require-scopes", "Require Scopes", { placeholder: "ads_management" }),
    ],
  },
  {
    routeId: "auth.rotate",
    navGroup: "Auth",
    title: "Rotate",
    breadcrumb: ["Auth", "Rotate"],
    commandPath: ["auth", "rotate"],
    fields: [profileField],
  },
  {
    routeId: "auth.debugToken",
    navGroup: "Auth",
    title: "Debug Token",
    breadcrumb: ["Auth", "Debug Token"],
    commandPath: ["auth", "debug-token"],
    fields: [
      profileField,
      flag("token", "Token", { helpText: "Token value (optional)" }),
    ],
  },

  // ─── API ─────────────────────────────────────────────
  {
    routeId: "api.get",
    navGroup: "API",
    title: "GET Request",
    breadcrumb: ["API", "GET"],
    commandPath: ["api", "get"],
    positionalArgs: [{ name: "path", placeholder: "/me/adaccounts", required: true }],
    fields: [
      profileField, versionField, fieldsField, paramsField,
      limitField, pageSizeField, followNextField,
      flag("stream", "Stream", { type: "boolean", helpText: "Stream as newline-delimited JSON" }),
    ],
    supportsStreaming: true,
    supportsCache: true,
  },
  {
    routeId: "api.post",
    navGroup: "API",
    title: "POST Request",
    breadcrumb: ["API", "POST"],
    commandPath: ["api", "post"],
    positionalArgs: [{ name: "path", placeholder: "/act_123/campaigns", required: true }],
    fields: [profileField, versionField, paramsField, jsonField],
  },
  {
    routeId: "api.delete",
    navGroup: "API",
    title: "DELETE Request",
    breadcrumb: ["API", "DELETE"],
    commandPath: ["api", "delete"],
    positionalArgs: [{ name: "path", placeholder: "/123456789", required: true }],
    fields: [profileField, versionField, paramsField],
  },
  {
    routeId: "api.batch",
    navGroup: "API",
    title: "Batch Request",
    breadcrumb: ["API", "Batch"],
    commandPath: ["api", "batch"],
    fields: [
      profileField, versionField,
      flag("file", "Batch File", { type: "file", helpText: "Path to batch JSON file" }),
    ],
  },

  // ─── Campaign ────────────────────────────────────────
  {
    routeId: "campaign.list",
    navGroup: "Campaigns",
    title: "List",
    breadcrumb: ["Campaigns", "List"],
    commandPath: ["campaign", "list"],
    fields: [profileField, versionField, accountIdField, fieldsField, nameFilterField, statusFilterField, effectiveStatusField, activeOnlyField, limitField, pageSizeField, followNextField, schemaDirField],
    resultRenderer: "table",
    supportsCache: true,
  },
  {
    routeId: "campaign.create",
    navGroup: "Campaigns",
    title: "Create",
    breadcrumb: ["Campaigns", "Create"],
    commandPath: ["campaign", "create"],
    fields: [profileField, versionField, accountIdField, paramsField, jsonField, schemaDirField, confirmBudgetField, dryRunField],
  },
  {
    routeId: "campaign.update",
    navGroup: "Campaigns",
    title: "Update",
    breadcrumb: ["Campaigns", "Update"],
    commandPath: ["campaign", "update"],
    fields: [profileField, versionField, flag("campaign-id", "Campaign ID", { required: true }), paramsField, jsonField, schemaDirField, confirmBudgetField],
  },
  {
    routeId: "campaign.pause",
    navGroup: "Campaigns",
    title: "Pause",
    breadcrumb: ["Campaigns", "Pause"],
    commandPath: ["campaign", "pause"],
    fields: [profileField, versionField, flag("campaign-id", "Campaign ID", { required: true }), schemaDirField],
  },
  {
    routeId: "campaign.resume",
    navGroup: "Campaigns",
    title: "Resume",
    breadcrumb: ["Campaigns", "Resume"],
    commandPath: ["campaign", "resume"],
    fields: [profileField, versionField, flag("campaign-id", "Campaign ID", { required: true }), schemaDirField],
  },
  {
    routeId: "campaign.clone",
    navGroup: "Campaigns",
    title: "Clone",
    breadcrumb: ["Campaigns", "Clone"],
    commandPath: ["campaign", "clone"],
    fields: [profileField, versionField, flag("source-campaign-id", "Source Campaign ID", { required: true }), accountIdField, fieldsField, paramsField, jsonField, schemaDirField, dryRunField],
  },
  {
    routeId: "campaign.resolveRequirements",
    navGroup: "Campaigns",
    title: "Resolve Requirements",
    breadcrumb: ["Campaigns", "Resolve Reqs"],
    commandPath: ["campaign", "resolve-requirements"],
    fields: [profileField, versionField, accountIdField, paramsField, jsonField, schemaDirField],
  },

  // ─── Ad Set ──────────────────────────────────────────
  {
    routeId: "adset.list",
    navGroup: "Ad Sets",
    title: "List",
    breadcrumb: ["Ad Sets", "List"],
    commandPath: ["adset", "list"],
    fields: [profileField, versionField, accountIdField, flag("campaign-id", "Campaign ID Filter"), fieldsField, nameFilterField, statusFilterField, effectiveStatusField, activeOnlyField, limitField, pageSizeField, followNextField, schemaDirField],
    resultRenderer: "table",
    supportsCache: true,
  },
  {
    routeId: "adset.create",
    navGroup: "Ad Sets",
    title: "Create",
    breadcrumb: ["Ad Sets", "Create"],
    commandPath: ["adset", "create"],
    fields: [profileField, versionField, accountIdField, paramsField, jsonField, schemaDirField, confirmBudgetField],
  },
  {
    routeId: "adset.update",
    navGroup: "Ad Sets",
    title: "Update",
    breadcrumb: ["Ad Sets", "Update"],
    commandPath: ["adset", "update"],
    fields: [profileField, versionField, flag("adset-id", "Ad Set ID", { required: true }), paramsField, jsonField, schemaDirField, confirmBudgetField],
  },
  {
    routeId: "adset.pause",
    navGroup: "Ad Sets",
    title: "Pause",
    breadcrumb: ["Ad Sets", "Pause"],
    commandPath: ["adset", "pause"],
    fields: [profileField, versionField, flag("adset-id", "Ad Set ID", { required: true }), schemaDirField],
  },
  {
    routeId: "adset.resume",
    navGroup: "Ad Sets",
    title: "Resume",
    breadcrumb: ["Ad Sets", "Resume"],
    commandPath: ["adset", "resume"],
    fields: [profileField, versionField, flag("adset-id", "Ad Set ID", { required: true }), schemaDirField],
  },

  // ─── Ad ──────────────────────────────────────────────
  {
    routeId: "ad.list",
    navGroup: "Ads",
    title: "List",
    breadcrumb: ["Ads", "List"],
    commandPath: ["ad", "list"],
    fields: [profileField, versionField, accountIdField, flag("campaign-id", "Campaign ID Filter"), flag("adset-id", "Ad Set ID Filter"), fieldsField, nameFilterField, statusFilterField, effectiveStatusField, activeOnlyField, limitField, pageSizeField, followNextField, schemaDirField],
    resultRenderer: "table",
    supportsCache: true,
  },
  {
    routeId: "ad.create",
    navGroup: "Ads",
    title: "Create",
    breadcrumb: ["Ads", "Create"],
    commandPath: ["ad", "create"],
    fields: [profileField, versionField, accountIdField, paramsField, jsonField, schemaDirField],
  },
  {
    routeId: "ad.update",
    navGroup: "Ads",
    title: "Update",
    breadcrumb: ["Ads", "Update"],
    commandPath: ["ad", "update"],
    fields: [profileField, versionField, flag("ad-id", "Ad ID", { required: true }), paramsField, jsonField, schemaDirField],
  },
  {
    routeId: "ad.pause",
    navGroup: "Ads",
    title: "Pause",
    breadcrumb: ["Ads", "Pause"],
    commandPath: ["ad", "pause"],
    fields: [profileField, versionField, flag("ad-id", "Ad ID", { required: true }), schemaDirField],
  },
  {
    routeId: "ad.resume",
    navGroup: "Ads",
    title: "Resume",
    breadcrumb: ["Ads", "Resume"],
    commandPath: ["ad", "resume"],
    fields: [profileField, versionField, flag("ad-id", "Ad ID", { required: true }), schemaDirField],
  },
  {
    routeId: "ad.clone",
    navGroup: "Ads",
    title: "Clone",
    breadcrumb: ["Ads", "Clone"],
    commandPath: ["ad", "clone"],
    fields: [profileField, versionField, flag("source-ad-id", "Source Ad ID", { required: true }), accountIdField, fieldsField, paramsField, jsonField, schemaDirField],
  },

  // ─── Creative ────────────────────────────────────────
  {
    routeId: "creative.upload",
    navGroup: "Creatives",
    title: "Upload Image",
    breadcrumb: ["Creatives", "Upload Image"],
    commandPath: ["creative", "upload"],
    fields: [profileField, versionField, accountIdField, flag("file", "Image File", { type: "file", required: true }), flag("name", "Name")],
  },
  {
    routeId: "creative.uploadVideo",
    navGroup: "Creatives",
    title: "Upload Video",
    breadcrumb: ["Creatives", "Upload Video"],
    commandPath: ["creative", "upload-video"],
    fields: [
      profileField, versionField, accountIdField,
      flag("file", "Video File", { type: "file", required: true }),
      flag("name", "Name"),
      flag("wait-ready", "Wait for Ready", { type: "boolean" }),
      flag("timeout", "Timeout", { placeholder: "10m" }),
      flag("poll-interval", "Poll Interval", { placeholder: "5s" }),
    ],
  },
  {
    routeId: "creative.create",
    navGroup: "Creatives",
    title: "Create Creative",
    breadcrumb: ["Creatives", "Create"],
    commandPath: ["creative", "create"],
    fields: [profileField, versionField, accountIdField, paramsField, jsonField, schemaDirField],
  },

  // ─── Audience ────────────────────────────────────────
  {
    routeId: "audience.list",
    navGroup: "Audiences",
    title: "List",
    breadcrumb: ["Audiences", "List"],
    commandPath: ["audience", "list"],
    fields: [profileField, versionField, accountIdField, flag("kind", "Kind", { type: "select", options: [{ value: "all", label: "All" }, { value: "custom", label: "Custom" }, { value: "saved", label: "Saved" }], defaultValue: "all" }), fieldsField, limitField, followNextField, domainPolicyField],
    resultRenderer: "table",
    supportsCache: true,
  },
  {
    routeId: "audience.get",
    navGroup: "Audiences",
    title: "Get",
    breadcrumb: ["Audiences", "Get"],
    commandPath: ["audience", "get"],
    fields: [profileField, versionField, flag("audience-id", "Audience ID", { required: true }), fieldsField, domainPolicyField],
  },
  {
    routeId: "audience.create",
    navGroup: "Audiences",
    title: "Create",
    breadcrumb: ["Audiences", "Create"],
    commandPath: ["audience", "create"],
    fields: [profileField, versionField, accountIdField, flag("kind", "Kind", { type: "select", options: [{ value: "custom", label: "Custom" }, { value: "saved", label: "Saved" }], defaultValue: "custom" }), paramsField, jsonField, schemaDirField, domainPolicyField],
  },
  {
    routeId: "audience.update",
    navGroup: "Audiences",
    title: "Update",
    breadcrumb: ["Audiences", "Update"],
    commandPath: ["audience", "update"],
    fields: [profileField, versionField, flag("audience-id", "Audience ID", { required: true }), paramsField, jsonField, schemaDirField, domainPolicyField],
  },
  {
    routeId: "audience.delete",
    navGroup: "Audiences",
    title: "Delete",
    breadcrumb: ["Audiences", "Delete"],
    commandPath: ["audience", "delete"],
    fields: [profileField, versionField, flag("audience-id", "Audience ID", { required: true }), domainPolicyField],
  },

  // ─── Catalog ─────────────────────────────────────────
  {
    routeId: "catalog.uploadItems",
    navGroup: "Catalogs",
    title: "Upload Items",
    breadcrumb: ["Catalogs", "Upload"],
    commandPath: ["catalog", "upload-items"],
    fields: [profileField, versionField, flag("catalog-id", "Catalog ID", { required: true }), flag("item-type", "Item Type", { placeholder: "PRODUCT_ITEM" }), flag("file", "Items File", { type: "file" }), jsonField, domainPolicyField],
  },
  {
    routeId: "catalog.batchItems",
    navGroup: "Catalogs",
    title: "Batch Items",
    breadcrumb: ["Catalogs", "Batch"],
    commandPath: ["catalog", "batch-items"],
    fields: [profileField, versionField, flag("catalog-id", "Catalog ID", { required: true }), flag("item-type", "Item Type"), flag("file", "Batch File", { type: "file" }), jsonField, domainPolicyField],
  },

  // ─── Instagram ───────────────────────────────────────
  {
    routeId: "ig.media.upload",
    navGroup: "Instagram",
    title: "Upload Media",
    breadcrumb: ["Instagram", "Media Upload"],
    commandPath: ["ig", "media", "upload"],
    fields: [
      profileField, versionField,
      flag("ig-user-id", "IG User ID"),
      flag("media-url", "Media URL", { required: true, placeholder: "https://..." }),
      flag("caption", "Caption", { type: "textarea" }),
      flag("media-type", "Media Type", { type: "select", options: [{ value: "IMAGE", label: "Image" }, { value: "VIDEO", label: "Video" }, { value: "REELS", label: "Reel" }, { value: "STORIES", label: "Story" }], defaultValue: "IMAGE" }),
      flag("is-carousel-item", "Carousel Item", { type: "boolean" }),
    ],
  },
  {
    routeId: "ig.media.status",
    navGroup: "Instagram",
    title: "Media Status",
    breadcrumb: ["Instagram", "Media Status"],
    commandPath: ["ig", "media", "status"],
    fields: [profileField, versionField, flag("creation-id", "Creation ID", { required: true })],
  },
  {
    routeId: "ig.caption.validate",
    navGroup: "Instagram",
    title: "Validate Caption",
    breadcrumb: ["Instagram", "Caption Validate"],
    commandPath: ["ig", "caption", "validate"],
    fields: [
      flag("caption", "Caption", { type: "textarea", required: true }),
      flag("strict", "Strict Mode", { type: "boolean" }),
    ],
  },
  {
    routeId: "ig.publish.feed",
    navGroup: "Instagram",
    title: "Publish Feed",
    breadcrumb: ["Instagram", "Publish Feed"],
    commandPath: ["ig", "publish", "feed"],
    fields: [
      profileField, versionField,
      flag("ig-user-id", "IG User ID"),
      flag("media-url", "Media URL", { required: true }),
      flag("caption", "Caption", { type: "textarea", required: true }),
      flag("media-type", "Media Type", { type: "select", options: [{ value: "IMAGE", label: "Image" }, { value: "VIDEO", label: "Video" }], defaultValue: "IMAGE" }),
      flag("publish-at", "Schedule At", { placeholder: "2024-01-15T10:00:00Z" }),
      flag("strict", "Strict Caption", { type: "boolean", defaultValue: true }),
    ],
  },
  {
    routeId: "ig.publish.reel",
    navGroup: "Instagram",
    title: "Publish Reel",
    breadcrumb: ["Instagram", "Publish Reel"],
    commandPath: ["ig", "publish", "reel"],
    fields: [
      profileField, versionField,
      flag("ig-user-id", "IG User ID"),
      flag("media-url", "Video URL", { required: true }),
      flag("caption", "Caption", { type: "textarea", required: true }),
      flag("publish-at", "Schedule At", { placeholder: "2024-01-15T10:00:00Z" }),
      flag("strict", "Strict Caption", { type: "boolean", defaultValue: true }),
    ],
  },
  {
    routeId: "ig.publish.story",
    navGroup: "Instagram",
    title: "Publish Story",
    breadcrumb: ["Instagram", "Publish Story"],
    commandPath: ["ig", "publish", "story"],
    fields: [
      profileField, versionField,
      flag("ig-user-id", "IG User ID"),
      flag("media-url", "Media URL", { required: true }),
      flag("caption", "Caption", { type: "textarea", required: true }),
      flag("publish-at", "Schedule At"),
      flag("strict", "Strict Caption", { type: "boolean", defaultValue: true }),
    ],
  },
  {
    routeId: "ig.publish.schedule.list",
    navGroup: "Instagram",
    title: "Scheduled List",
    breadcrumb: ["Instagram", "Schedule", "List"],
    commandPath: ["ig", "publish", "schedule", "list"],
    fields: [
      flag("status", "Status Filter", { type: "select", options: [{ value: "", label: "All" }, { value: "scheduled", label: "Scheduled" }, { value: "canceled", label: "Canceled" }, { value: "failed", label: "Failed" }] }),
      flag("schedule-state-path", "State Path"),
    ],
  },
  {
    routeId: "ig.publish.schedule.cancel",
    navGroup: "Instagram",
    title: "Cancel Scheduled",
    breadcrumb: ["Instagram", "Schedule", "Cancel"],
    commandPath: ["ig", "publish", "schedule", "cancel"],
    fields: [flag("schedule-id", "Schedule ID", { required: true }), flag("schedule-state-path", "State Path")],
  },
  {
    routeId: "ig.publish.schedule.retry",
    navGroup: "Instagram",
    title: "Retry Scheduled",
    breadcrumb: ["Instagram", "Schedule", "Retry"],
    commandPath: ["ig", "publish", "schedule", "retry"],
    fields: [flag("schedule-id", "Schedule ID", { required: true }), flag("publish-at", "Retry At", { placeholder: "2024-01-15T10:00:00Z" }), flag("schedule-state-path", "State Path")],
  },

  // ─── Insights ────────────────────────────────────────
  {
    routeId: "insights.accounts",
    navGroup: "Insights",
    title: "List Accounts",
    breadcrumb: ["Insights", "Accounts"],
    commandPath: ["insights", "accounts", "list"],
    fields: [profileField, limitField],
    supportsCache: true,
  },
  {
    routeId: "insights.run",
    navGroup: "Insights",
    title: "Run Query",
    breadcrumb: ["Insights", "Run"],
    commandPath: ["insights", "run"],
    fields: [
      profileField, accountIdField, versionField,
      flag("level", "Level", { type: "select", options: [{ value: "account", label: "Account" }, { value: "campaign", label: "Campaign" }, { value: "adset", label: "Ad Set" }, { value: "ad", label: "Ad" }] }),
      flag("date-preset", "Date Preset", { type: "select", options: [
        { value: "today", label: "Today" }, { value: "yesterday", label: "Yesterday" },
        { value: "last_7d", label: "Last 7 Days" }, { value: "last_14d", label: "Last 14 Days" },
        { value: "last_30d", label: "Last 30 Days" }, { value: "this_month", label: "This Month" },
        { value: "last_month", label: "Last Month" }, { value: "maximum", label: "Maximum" },
      ] }),
      flag("metric-pack", "Metric Pack", {
        type: "select",
        options: [
          { value: "basic", label: "Basic" },
          { value: "quality", label: "Quality" },
        ],
        defaultValue: "basic",
      }),
      flag("breakdowns", "Breakdowns", { placeholder: "age,gender" }),
      flag("attribution", "Attribution"),
      limitField,
      flag("async", "Async Mode", { type: "boolean" }),
    ],
    resultRenderer: "table",
  },

  // ─── Schema ──────────────────────────────────────────
  {
    routeId: "schema.list",
    navGroup: "Schema",
    title: "List Packs",
    breadcrumb: ["Schema", "List"],
    commandPath: ["schema", "list"],
    fields: [schemaDirField],
    supportsCache: true,
  },
  {
    routeId: "schema.sync",
    navGroup: "Schema",
    title: "Sync",
    breadcrumb: ["Schema", "Sync"],
    commandPath: ["schema", "sync"],
    fields: [
      flag("channel", "Channel", { type: "select", options: [{ value: "stable", label: "Stable" }, { value: "beta", label: "Beta" }], defaultValue: "stable" }),
      schemaDirField,
      flag("remote-failure-policy", "Failure Policy", { type: "select", options: [{ value: "hard-fail", label: "Hard Fail" }, { value: "pinned-local", label: "Pinned Local" }] }),
    ],
  },

  // ─── Ops ─────────────────────────────────────────────
  {
    routeId: "ops.init",
    navGroup: "Ops",
    title: "Init Baseline",
    breadcrumb: ["Ops", "Init"],
    commandPath: ["ops", "init"],
    fields: [flag("state-path", "State Path")],
    resultRenderer: "ops-report",
  },
  {
    routeId: "ops.run",
    navGroup: "Ops",
    title: "Run Report",
    breadcrumb: ["Ops", "Run"],
    commandPath: ["ops", "run"],
    fields: [flag("state-path", "State Path")],
    resultRenderer: "ops-report",
  },
  {
    routeId: "ops.cleanup",
    navGroup: "Ops",
    title: "Cleanup",
    breadcrumb: ["Ops", "Cleanup"],
    commandPath: ["ops", "cleanup"],
    fields: [],
    resultRenderer: "ops-report",
  },

  // ─── Smoke ───────────────────────────────────────────
  {
    routeId: "smoke.run",
    navGroup: "Smoke",
    title: "Run Smoke Tests",
    breadcrumb: ["Smoke", "Run"],
    commandPath: ["smoke", "run"],
    fields: [profileField, accountIdField],
    resultRenderer: "smoke-report",
  },

  // ─── Enterprise ──────────────────────────────────────
  {
    routeId: "enterprise.context",
    navGroup: "Enterprise",
    title: "Resolve Context",
    breadcrumb: ["Enterprise", "Context"],
    commandPath: ["enterprise", "context"],
    fields: [flag("config", "Config Path"), flag("org", "Organization"), flag("workspace", "Workspace")],
  },
  {
    routeId: "enterprise.authz",
    navGroup: "Enterprise",
    title: "AuthZ Check",
    breadcrumb: ["Enterprise", "AuthZ"],
    commandPath: ["enterprise", "authz"],
    fields: [profileField],
  },
  {
    routeId: "enterprise.execute",
    navGroup: "Enterprise",
    title: "Execute",
    breadcrumb: ["Enterprise", "Execute"],
    commandPath: ["enterprise", "execute"],
    fields: [profileField],
  },
  {
    routeId: "enterprise.mode",
    navGroup: "Enterprise",
    title: "Mode",
    breadcrumb: ["Enterprise", "Mode"],
    commandPath: ["enterprise", "mode"],
    fields: [profileField],
  },
  {
    routeId: "enterprise.approval",
    navGroup: "Enterprise",
    title: "Approval",
    breadcrumb: ["Enterprise", "Approval"],
    commandPath: ["enterprise", "approval"],
    fields: [profileField],
  },
  {
    routeId: "enterprise.policy",
    navGroup: "Enterprise",
    title: "Policy",
    breadcrumb: ["Enterprise", "Policy"],
    commandPath: ["enterprise", "policy"],
    fields: [profileField],
  },

  // ─── Diagnostics (doctor) ────────────────────────────
  {
    routeId: "doctor.run",
    navGroup: "Diagnostics",
    title: "Run Diagnostics",
    breadcrumb: ["Diagnostics", "Run"],
    commandPath: ["doctor"],
    fields: [profileField],
    supportsCache: true,
  },
  {
    routeId: "doctor.tracer",
    navGroup: "Diagnostics",
    title: "Tracer",
    breadcrumb: ["Diagnostics", "Tracer"],
    commandPath: ["doctor", "tracer"],
    fields: [profileField],
  },

  // ─── Plugins ─────────────────────────────────────────
  {
    routeId: "wa.health",
    navGroup: "Plugins",
    title: "WhatsApp Health",
    breadcrumb: ["Plugins", "WA Health"],
    commandPath: ["wa", "health"],
    fields: [profileField],
    supportsCache: true,
  },
  {
    routeId: "wa.capabilities",
    navGroup: "Plugins",
    title: "WhatsApp Capabilities",
    breadcrumb: ["Plugins", "WA Capabilities"],
    commandPath: ["wa", "capabilities"],
    fields: [profileField],
    supportsCache: true,
  },
  {
    routeId: "msgr.health",
    navGroup: "Plugins",
    title: "Messenger Health",
    breadcrumb: ["Plugins", "Msgr Health"],
    commandPath: ["msgr", "health"],
    fields: [profileField],
    supportsCache: true,
  },
  {
    routeId: "msgr.capabilities",
    navGroup: "Plugins",
    title: "Messenger Capabilities",
    breadcrumb: ["Plugins", "Msgr Capabilities"],
    commandPath: ["msgr", "capabilities"],
    fields: [profileField],
    supportsCache: true,
  },
  {
    routeId: "threads.health",
    navGroup: "Plugins",
    title: "Threads Health",
    breadcrumb: ["Plugins", "Threads Health"],
    commandPath: ["threads", "health"],
    fields: [profileField],
    supportsCache: true,
  },
  {
    routeId: "threads.capabilities",
    navGroup: "Plugins",
    title: "Threads Capabilities",
    breadcrumb: ["Plugins", "Threads Capabilities"],
    commandPath: ["threads", "capabilities"],
    fields: [profileField],
    supportsCache: true,
  },
  {
    routeId: "capi.health",
    navGroup: "Plugins",
    title: "CAPI Health",
    breadcrumb: ["Plugins", "CAPI Health"],
    commandPath: ["capi", "health"],
    fields: [profileField],
    supportsCache: true,
  },
  {
    routeId: "capi.capabilities",
    navGroup: "Plugins",
    title: "CAPI Capabilities",
    breadcrumb: ["Plugins", "CAPI Capabilities"],
    commandPath: ["capi", "capabilities"],
    fields: [profileField],
    supportsCache: true,
  },

  // ─── Changelog ───────────────────────────────────────
  {
    routeId: "changelog.check",
    navGroup: "Changelog",
    title: "Version Check",
    breadcrumb: ["Changelog", "Check"],
    commandPath: ["changelog", "check"],
    fields: [profileField],
  },

  // ─── Lint ────────────────────────────────────────────
  {
    routeId: "lint.request",
    navGroup: "Lint",
    title: "Lint Request",
    breadcrumb: ["Lint", "Request"],
    commandPath: ["lint", "request"],
    fields: [
      flag("file", "Spec File", { type: "file", required: true }),
      profileField, versionField,
      flag("strict", "Strict Mode", { type: "boolean" }),
      schemaDirField,
    ],
  },
];

// ── Navigation Groups ────────────────────────────────────

const ICONS: Record<string, string> = {
  Auth: "\u{1F512}",
  API: "\u{1F4E1}",
  "Campaign Explorer": "\u{1F9ED}",
  Campaigns: "\u{1F4E3}",
  "Ad Sets": "\u{1F4CB}",
  Ads: "\u{1F5BC}",
  Creatives: "\u{1F3A8}",
  Audiences: "\u{1F465}",
  Catalogs: "\u{1F6CD}",
  Instagram: "\u{1F4F7}",
  Insights: "\u{1F4CA}",
  Schema: "\u{1F5C4}",
  Ops: "\u{2699}",
  Smoke: "\u{1F6A8}",
  Enterprise: "\u{1F3E2}",
  Diagnostics: "\u{1FA7A}",
  Plugins: "\u{1F9E9}",
  Changelog: "\u{1F4C3}",
  Lint: "\u{2705}",
};

// Build nav groups from routes
const groupOrder = [
  "Auth", "API", "Campaign Explorer", "Campaigns", "Ad Sets", "Ads", "Creatives", "Audiences",
  "Catalogs", "Instagram", "Insights", "Schema", "Ops", "Smoke",
  "Enterprise", "Diagnostics", "Plugins", "Changelog", "Lint",
];

const EXTRA_NAV_GROUPS: Record<string, string[]> = {
  "Campaign Explorer": ["campaign-explorer.view"],
};

export const NAV_GROUPS: NavGroup[] = groupOrder.map((label) => {
  const routeIds = ROUTES.filter((r) => r.navGroup === label).map((r) => r.routeId);
  return {
    id: label.toLowerCase().replace(/\s+/g, "-"),
    label,
    icon: ICONS[label] || "\u{25CF}",
    routeIds: routeIds.length > 0 ? routeIds : (EXTRA_NAV_GROUPS[label] ?? []),
  };
}).filter((g) => g.routeIds.length > 0);

// ── Lookup Helpers ───────────────────────────────────────

export function getRoute(routeId: string): CommandRoute | undefined {
  return ROUTES.find((r) => r.routeId === routeId);
}

export function getRoutesForGroup(navGroupLabel: string): CommandRoute[] {
  return ROUTES.filter((r) => r.navGroup === navGroupLabel);
}

export function getNavGroup(id: string): NavGroup | undefined {
  return NAV_GROUPS.find((g) => g.id === id);
}
