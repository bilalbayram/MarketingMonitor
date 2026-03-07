import { existsSync } from "fs";
import { isAbsolute, join } from "path";
import type {
  CommandRequest,
  CommandResult,
  MetaCLIInfo,
  MetaCLIInstallResult,
  StandardEnvelope,
  StreamLine,
} from "../shared/types";
import { getSettings, saveSettings } from "./db";

const runningProcesses = new Map<string, { proc: ReturnType<typeof Bun.spawn>; aborted: boolean }>();
const DEFAULT_META_PATH = "meta";
const METACLI_INSTALL_TARGET = "github.com/bilalbayram/metacli/cmd/meta@latest";
const METACLI_SCHEMA_SYNC_ARGS = ["schema", "sync", "--remote-failure-policy", "pinned-local", "--output", "json"];

function generateRequestId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
}

function getHomeDir(): string {
  return Bun.env["HOME"] || process.env["HOME"] || "";
}

function normalizeConfiguredPath(rawPath: string | null | undefined): string {
  const value = (rawPath ?? "").trim();
  if (!value) return DEFAULT_META_PATH;
  if (value === "~") return getHomeDir() || value;
  if (value.startsWith("~/")) return join(getHomeDir(), value.slice(2));
  return value;
}

function isDefaultMetaPath(rawPath: string | null | undefined): boolean {
  const value = (rawPath ?? "").trim();
  return value === "" || value === DEFAULT_META_PATH;
}

function uniquePaths(values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const output: string[] = [];

  for (const value of values) {
    const normalized = value?.trim();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    output.push(normalized);
  }

  return output;
}

async function runLoginShell(command: string): Promise<{
  exitCode: number;
  stdout: string;
  stderr: string;
}> {
  const shellPath = Bun.which("zsh") || "/bin/zsh";
  const proc = Bun.spawn([shellPath, "-lc", command], {
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, HOME: getHomeDir() || process.env["HOME"] || "" },
  });

  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  await proc.exited;

  return {
    exitCode: proc.exitCode ?? 1,
    stdout: stdout.trim(),
    stderr: stderr.trim(),
  };
}

async function resolveMetaPathFromShell(): Promise<string | null> {
  const result = await runLoginShell("command -v meta 2>/dev/null || true");
  const path = result.stdout
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean);

  return path || null;
}

async function getGoMetaPathCandidates(): Promise<string[]> {
  const homeDir = getHomeDir();
  const shellMetaPath = await resolveMetaPathFromShell();
  const goEnvResult = await runLoginShell("go env GOBIN GOPATH 2>/dev/null || true");
  const [goBin, goPath] = goEnvResult.stdout
    .split("\n")
    .map((line) => line.trim());

  return uniquePaths([
    shellMetaPath,
    goBin ? join(goBin, "meta") : null,
    goPath ? join(goPath, "bin", "meta") : null,
    homeDir ? join(homeDir, "go", "bin", "meta") : null,
  ]);
}

async function resolveMetaPath(preferredPath?: string): Promise<string> {
  const configuredPath = normalizeConfiguredPath(preferredPath ?? getSettings().metacli_path);

  if (!isDefaultMetaPath(preferredPath ?? getSettings().metacli_path)) {
    return configuredPath;
  }

  const candidates = await getGoMetaPathCandidates();
  const existingCandidate = candidates.find((candidate) => isAbsolute(candidate) && existsSync(candidate));
  return existingCandidate || configuredPath;
}

async function getMetaVersion(metaPath: string): Promise<string | undefined> {
  try {
    const proc = Bun.spawn([metaPath, "-v"], {
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env },
    });
    const [stdout, stderr] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ]);
    await proc.exited;

    if (proc.exitCode !== 0) return undefined;
    return stdout.trim() || stderr.trim() || undefined;
  } catch {
    return undefined;
  }
}

function shouldPersistResolvedMetaPath(currentPath: string | null | undefined, resolvedPath: string): boolean {
  return isAbsolute(resolvedPath) && (isDefaultMetaPath(currentPath) || normalizeConfiguredPath(currentPath) !== resolvedPath);
}

function syncResolvedMetaPath(resolvedPath: string): void {
  const settings = getSettings();
  if (!shouldPersistResolvedMetaPath(settings.metacli_path, resolvedPath)) return;
  saveSettings({ ...settings, metacli_path: resolvedPath });
}

function buildArgv(request: CommandRequest, metaPath: string): string[] {
  const argv = [metaPath, ...request.commandPath];

  // Positional args
  if (request.args) {
    for (const a of request.args) {
      if (a) argv.push(a);
    }
  }

  // Flags
  if (request.flags) {
    for (const [key, value] of Object.entries(request.flags)) {
      if (value === false || value === "" || value === undefined || value === null) continue;
      const f = key.startsWith("--") ? key : `--${key}`;
      if (value === true) {
        argv.push(f);
      } else {
        argv.push(f, String(value));
      }
    }
  }

  // Global flags
  if (request.globalFlags) {
    if (request.globalFlags.profile) {
      argv.push("--profile", request.globalFlags.profile);
    }
    if (request.globalFlags.debug) {
      argv.push("--debug");
    }
    // Output format -- default json unless explicitly set
    argv.push("--output", request.globalFlags.output || "json");
  } else {
    argv.push("--output", "json");
  }

  return argv;
}

function detectContractVersion(parsed: any): string | null {
  if (typeof parsed?.contract_version === "string") return parsed.contract_version;
  return null;
}

function parseStandardEnvelopeText(text: string): StandardEnvelope | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  try {
    const parsed = JSON.parse(trimmed);
    if (!detectContractVersion(parsed)) return null;
    return parsed as StandardEnvelope;
  } catch {
    return null;
  }
}

function summarizeCommandOutput(stdoutText: string, stderrText: string): string {
  const envelope = parseStandardEnvelopeText(stderrText) || parseStandardEnvelopeText(stdoutText);
  const envelopeMessage = envelope?.error?.message?.trim();
  if (envelopeMessage) return envelopeMessage;

  for (const text of [stderrText, stdoutText]) {
    const lastLine = text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .at(-1);
    if (lastLine) return lastLine;
  }

  return "Command failed with no output";
}

function parseEnvelopeLines(stdoutText: string): StandardEnvelope[] | null {
  const lines = stdoutText
    .trim()
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length <= 1) return null;

  const envelopes: StandardEnvelope[] = [];
  for (const line of lines) {
    try {
      const parsed = JSON.parse(line);
      if (!detectContractVersion(parsed)) return null;
      envelopes.push(parsed as StandardEnvelope);
    } catch {
      return null;
    }
  }

  return envelopes;
}

export type ExecuteOptions = {
  request: CommandRequest;
  stream?: boolean;
};

export async function executeCommand(opts: ExecuteOptions): Promise<CommandResult> {
  const { request, stream } = opts;
  const settings = getSettings();
  const metaPath = await resolveMetaPath(settings.metacli_path);
  const requestId = generateRequestId();
  const argv = buildArgv(request, metaPath);

  const startTime = performance.now();

  const proc = Bun.spawn(argv, {
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env },
  });

  runningProcesses.set(requestId, { proc, aborted: false });

  try {
    const [stdoutText, stderrText] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ]);
    await proc.exited;

    const executionTimeMs = Math.round(performance.now() - startTime);
    const entry = runningProcesses.get(requestId);
    runningProcesses.delete(requestId);

    if (entry?.aborted) {
      return {
        mode: "envelope",
        envelope: {
          contract_version: "1.0",
          command: request.commandPath.join(" "),
          timestamp: new Date().toISOString(),
          request_id: requestId,
          success: false,
          error: {
            type: "CancelledError",
            code: -1,
            error_subcode: 0,
            message: "Command was cancelled",
            retryable: false,
          },
        },
        rawOutput: "",
        executionTimeMs,
      };
    }

    const rawOutput = stdoutText || stderrText;

    const envelopeLines = parseEnvelopeLines(stdoutText);
    if (envelopeLines && envelopeLines.every((line) => line.success)) {
      return {
        mode: "stream",
        lines: envelopeLines.map((line, index) => ({
          index,
          data: line.data,
        })),
        rawOutput,
        executionTimeMs,
      };
    }

    // Try streaming mode: multiple JSON lines
    if (stream || (request.flags && request.flags["stream"] === true)) {
      const lines = stdoutText.trim().split("\n").filter(Boolean);
      if (lines.length > 0) {
        const streamLines: StreamLine[] = [];
        let isStreamResult = true;
        for (let i = 0; i < lines.length; i++) {
          try {
            const parsed = JSON.parse(lines[i]);
            // If first line has contract_version, it's an envelope, not stream
            if (i === 0 && parsed.contract_version) {
              isStreamResult = false;
              break;
            }
            streamLines.push({ index: i, data: parsed });
          } catch {
            isStreamResult = false;
            break;
          }
        }
        if (isStreamResult && streamLines.length > 0) {
          return { mode: "stream", lines: streamLines, rawOutput, executionTimeMs };
        }
      }
    }

    // Try parsing as single JSON envelope
    try {
      const parsed = JSON.parse(stdoutText.trim());
      return { mode: "envelope", envelope: parsed, rawOutput, executionTimeMs };
    } catch {
      // Build synthetic envelope
      const cmdLabel = request.commandPath.join(" ");
      if (proc.exitCode !== 0) {
        return {
          mode: "envelope",
          envelope: {
            contract_version: "1.0",
            command: cmdLabel,
            timestamp: new Date().toISOString(),
            request_id: requestId,
            success: false,
            error: {
              type: "ExecutionError",
              code: proc.exitCode ?? -1,
              error_subcode: 0,
              message: stderrText.trim() || stdoutText.trim() || "Command failed with no output",
              retryable: false,
            },
          },
          rawOutput,
          executionTimeMs,
        };
      }
      return {
        mode: "envelope",
        envelope: {
          contract_version: "1.0",
          command: cmdLabel,
          timestamp: new Date().toISOString(),
          request_id: requestId,
          success: true,
          data: stdoutText.trim(),
        },
        rawOutput,
        executionTimeMs,
      };
    }
  } catch (err: any) {
    runningProcesses.delete(requestId);
    const executionTimeMs = Math.round(performance.now() - startTime);
    return {
      mode: "envelope",
      envelope: {
        contract_version: "1.0",
        command: request.commandPath.join(" "),
        timestamp: new Date().toISOString(),
        request_id: requestId,
        success: false,
        error: {
          type: "SpawnError",
          code: -1,
          error_subcode: 0,
          message: err.message || "Failed to spawn meta CLI process",
          retryable: false,
        },
      },
      rawOutput: "",
      executionTimeMs,
    };
  }
}

export function cancelCommand(requestId: string): boolean {
  const entry = runningProcesses.get(requestId);
  if (!entry) return false;
  entry.aborted = true;
  entry.proc.kill("SIGTERM");
  return true;
}

export async function getMetaCLIInfo(): Promise<MetaCLIInfo> {
  const settings = getSettings();
  const metaPath = await resolveMetaPath(settings.metacli_path);
  const version = await getMetaVersion(metaPath);

  if (version) {
    syncResolvedMetaPath(metaPath);
    return { path: metaPath, available: true, version };
  }

  return { path: metaPath, available: false };
}

async function syncMetaSchemaPacks(metaPath: string): Promise<
  | { success: true; source: string | null }
  | { success: false; message: string }
> {
  try {
    const proc = Bun.spawn([metaPath, ...METACLI_SCHEMA_SYNC_ARGS], {
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env },
    });
    const [stdout, stderr] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ]);
    await proc.exited;

    if (proc.exitCode !== 0) {
      return {
        success: false,
        message: summarizeCommandOutput(stdout, stderr),
      };
    }

    const envelope = parseStandardEnvelopeText(stdout);
    const source =
      envelope?.success === true && envelope.data && typeof envelope.data === "object"
        ? typeof envelope.data.source === "string"
          ? envelope.data.source
          : null
        : null;

    return { success: true, source };
  } catch (err: any) {
    return {
      success: false,
      message: err.message || "Failed to sync schema packs",
    };
  }
}

export async function installMetaCLI(): Promise<MetaCLIInstallResult> {
  const configuredPath = normalizeConfiguredPath(getSettings().metacli_path);
  const goBinaryCheck = await runLoginShell("command -v go >/dev/null 2>&1");

  if (goBinaryCheck.exitCode !== 0) {
    return {
      success: false,
      available: false,
      path: configuredPath,
      message: "Go is required to install metacli. Install Go on this Mac, then retry.",
    };
  }

  const installResult = await runLoginShell(`go install ${METACLI_INSTALL_TARGET}`);
  if (installResult.exitCode !== 0) {
    return {
      success: false,
      available: false,
      path: configuredPath,
      message:
        installResult.stderr ||
        installResult.stdout ||
        `Failed to install metacli with "go install ${METACLI_INSTALL_TARGET}".`,
    };
  }

  const cliInfo = await getMetaCLIInfo();
  if (!cliInfo.available) {
    return {
      success: false,
      available: false,
      path: cliInfo.path,
      message: "metacli installed, but Marketing Monitor could not resolve the binary path automatically.",
    };
  }

  const schemaSync = await syncMetaSchemaPacks(cliInfo.path);
  if (!schemaSync.success) {
    return {
      success: false,
      available: true,
      path: cliInfo.path,
      version: cliInfo.version,
      message: cliInfo.version
        ? `metacli ${cliInfo.version} is installed at ${cliInfo.path}, but schema sync failed: ${schemaSync.message}`
        : `metacli is installed at ${cliInfo.path}, but schema sync failed: ${schemaSync.message}`,
    };
  }

  const schemaStatusMessage =
    schemaSync.source === "pinned_local"
      ? "Using existing local schema packs."
      : "Schema packs synced.";

  return {
    success: true,
    available: true,
    path: cliInfo.path,
    version: cliInfo.version,
    message: cliInfo.version
      ? `metacli ${cliInfo.version} is ready at ${cliInfo.path}. ${schemaStatusMessage}`
      : `metacli is ready at ${cliInfo.path}. ${schemaStatusMessage}`,
  };
}

export async function listMetaProfiles(metaPath?: string): Promise<string[]> {
  try {
    const resolvedMetaPath = await resolveMetaPath(metaPath);
    const proc = Bun.spawn([resolvedMetaPath, "auth", "list", "--output", "json"], {
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env },
    });
    const stdout = await new Response(proc.stdout).text();
    await proc.exited;

    if (proc.exitCode !== 0) return [];

    const parsed = JSON.parse(stdout.trim());
    const profiles = parsed?.data?.profiles;
    if (!profiles || typeof profiles !== "object") return [];

    return Object.keys(profiles).filter(Boolean).sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}
