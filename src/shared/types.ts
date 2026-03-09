// ── CLI Command Model ────────────────────────────────────

export type CommandPath = string[];

export type CommandRequest = {
  commandPath: CommandPath;
  args?: string[];
  flags?: Record<string, string | boolean | number>;
  globalFlags?: {
    profile?: string;
    debug?: boolean;
    output?: "json" | "jsonl" | "csv" | "table";
  };
};

// ── Envelope Contracts ───────────────────────────────────

export type StandardEnvelope = {
  contract_version: string; // "1.0"
  command: string;
  timestamp: string;
  request_id: string;
  success: boolean;
  data?: any;
  paging?: {
    cursors?: { before?: string; after?: string };
    next?: string;
    previous?: string;
  };
  rate_limit?: any;
  error?: CLIErrorInfo;
};

export type CLIErrorInfo = {
  type: string;
  code: number;
  error_subcode: number;
  status_code?: number;
  message: string;
  fbtrace_id?: string;
  retryable: boolean;
  remediation?: {
    category: string;
    summary: string;
    actions?: string[];
    fields?: string[];
  };
  diagnostics?: Record<string, any>;
};

export type OpsEnvelope = {
  contract_version: string; // "ops.v1"
  command: string;
  success: boolean;
  exit_code: number;
  data?: any;
  error?: { type: string; message: string };
};

export type SmokeEnvelope = {
  contract_version: string; // "smoke.v2"
  command: string;
  success: boolean;
  exit_code: number;
  data?: any;
  error?: { type: string; message: string };
};

export type StreamLine = {
  index: number;
  data: any;
};

// ── Result Types ─────────────────────────────────────────

export type CommandResult =
  | {
      mode: "envelope";
      envelope: StandardEnvelope | OpsEnvelope | SmokeEnvelope;
      rawOutput: string;
      executionTimeMs: number;
    }
  | {
      mode: "stream";
      lines: StreamLine[];
      rawOutput: string;
      executionTimeMs: number;
    };

// ── Route Registry ───────────────────────────────────────

export type FormField = {
  key: string;
  label: string;
  source: "flag" | "arg" | "globalFlag";
  type: "text" | "textarea" | "select" | "boolean" | "number" | "file" | "json";
  required: boolean;
  placeholder?: string;
  helpText?: string;
  options?: { value: string; label: string }[];
  defaultValue?: any;
  dependsOn?: string;
};

export type CommandRoute = {
  routeId: string;
  navGroup: string;
  title: string;
  description?: string;
  breadcrumb: string[];
  commandPath: string[];
  fields: FormField[];
  positionalArgs?: { name: string; placeholder: string; required: boolean }[];
  resultRenderer?: "table" | "json" | "ops-report" | "smoke-report";
  supportsCache?: boolean;
  supportsStreaming?: boolean;
};

export type NavGroup = {
  id: string;
  label: string;
  icon: string;
  routeIds: string[];
};

// ── DB Types ─────────────────────────────────────────────

export type HistoryEntry = {
  id: number;
  command_path: string;
  args: string | null;
  flags: string | null;
  global_flags: string | null;
  raw_output: string | null;
  result_mode: string;
  contract_version: string | null;
  success: number;
  error_message: string | null;
  execution_time_ms: number | null;
  created_at: string;
};

export type SavedQuery = {
  id: number;
  name: string;
  route_id: string;
  command_path: string;
  args: string | null;
  flags: string | null;
  global_flags: string | null;
  pinned: number;
  created_at: string;
  updated_at: string;
};

export type AppSettings = {
  metacli_path: string;
  default_profile: string;
  theme: "auto" | "light" | "dark";
  sidebar_collapsed: boolean;
  last_ad_account_by_profile: Record<string, string>;
  tray_enabled: boolean;
};

export type MetaCLIInfo = {
  path: string;
  available: boolean;
  version?: string;
};

export type MetaCLIInstallResult = {
  success: boolean;
  available: boolean;
  path: string;
  version?: string;
  message: string;
};

export * from "./ai-types";
export * from "./ai-auth-config";
