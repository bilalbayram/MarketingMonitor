import type { CommandResult, StandardEnvelope, OpsEnvelope, SmokeEnvelope, StreamLine } from "../../shared/types";
import { getCollectionRows, getCollectionRowsFromData, getResultData, parseEnvelopeLines } from "../lib/result-utils";

export function isStandardEnvelope(env: any): env is StandardEnvelope {
  return env?.contract_version === "1.0";
}

export function isOpsEnvelope(env: any): env is OpsEnvelope {
  return typeof env?.contract_version === "string" && env.contract_version.startsWith("ops.");
}

export function isSmokeEnvelope(env: any): env is SmokeEnvelope {
  return typeof env?.contract_version === "string" && env.contract_version.startsWith("smoke.");
}

export function isSuccess(result: CommandResult): boolean {
  if (result.mode === "stream") return result.lines.length > 0;
  return result.envelope.success;
}

export function getErrorMessage(result: CommandResult): string | null {
  if (result.mode === "stream") return null;
  const env = result.envelope;
  if ("error" in env && env.error) {
    if (isStandardEnvelope(env)) return env.error?.message ?? null;
    return (env.error as any)?.message ?? null;
  }
  return null;
}

export function getData(result: CommandResult): any {
  return getResultData(result);
}

export function getContractVersion(result: CommandResult): string | null {
  if (result.mode === "stream") return null;
  return result.envelope.contract_version;
}

export { getCollectionRows, getCollectionRowsFromData, parseEnvelopeLines };
