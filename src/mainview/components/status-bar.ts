import type { CommandResult, StandardEnvelope } from "../../shared/types";
import { isStandardEnvelope } from "./result-normalizers";

const statusProfile = () => document.getElementById("status-profile")!;
const statusCliVersion = () => document.getElementById("status-cli-version")!;
const statusExecTime = () => document.getElementById("status-exec-time")!;
const statusRateLimit = () => document.getElementById("status-rate-limit")!;

export function updateStatusProfile(profile: string): void {
  statusProfile().textContent = `Profile: ${profile}`;
}

export function updateStatusCliVersion(version: string | null, available: boolean): void {
  const el = statusCliVersion();
  el.style.color = "";
  if (available && version) {
    el.textContent = `CLI: ${version}`;
  } else if (available) {
    el.textContent = "CLI: available";
  } else {
    el.textContent = "CLI: not found";
    el.style.color = "var(--error)";
  }
}

export function updateStatusFromResult(result: CommandResult): void {
  statusExecTime().textContent = `${result.executionTimeMs}ms`;

  if (result.mode === "envelope" && isStandardEnvelope(result.envelope)) {
    const rl = result.envelope.rate_limit;
    if (rl) {
      const usage = rl.usage_percent ?? rl.call_count ?? null;
      if (usage !== null) {
        statusRateLimit().textContent = `Rate: ${usage}%`;
        statusRateLimit().style.color =
          usage > 80 ? "var(--error)" : usage > 50 ? "var(--warning)" : "var(--success)";
        return;
      }
    }
  }
  statusRateLimit().textContent = "";
}

export function clearStatus(): void {
  statusExecTime().textContent = "";
  statusRateLimit().textContent = "";
}
