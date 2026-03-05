import type { CommandRequest, CommandResult, StandardEnvelope, StreamLine } from "../shared/types";
import { getSettings } from "./db";

const runningProcesses = new Map<string, { proc: ReturnType<typeof Bun.spawn>; aborted: boolean }>();

function generateRequestId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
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

export type ExecuteOptions = {
  request: CommandRequest;
  stream?: boolean;
};

export async function executeCommand(opts: ExecuteOptions): Promise<CommandResult> {
  const { request, stream } = opts;
  const settings = getSettings();
  const metaPath = settings.metacli_path || "meta";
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

export async function getMetaCLIInfo(): Promise<{
  path: string;
  available: boolean;
  version?: string;
}> {
  const settings = getSettings();
  const metaPath = settings.metacli_path || "meta";

  try {
    const proc = Bun.spawn([metaPath, "version", "--output", "json"], {
      stdout: "pipe",
      stderr: "pipe",
    });
    const stdout = await new Response(proc.stdout).text();
    await proc.exited;

    if (proc.exitCode === 0) {
      try {
        const envelope = JSON.parse(stdout.trim());
        return { path: metaPath, available: true, version: envelope.data?.version ?? stdout.trim() };
      } catch {
        return { path: metaPath, available: true, version: stdout.trim() };
      }
    }
    return { path: metaPath, available: false };
  } catch {
    return { path: metaPath, available: false };
  }
}
