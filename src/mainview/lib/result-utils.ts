import type { CommandResult, StandardEnvelope } from "../../shared/types";

function isRecord(value: unknown): value is Record<string, any> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function getResultData(result: CommandResult): any {
  if (result.mode === "stream") {
    return result.lines.map((line) => line.data);
  }
  return result.envelope.data;
}

export function getCollectionRows(
  result: CommandResult,
  nestedKeys: string[] = ["data"]
): any[] {
  return getCollectionRowsFromData(getResultData(result), nestedKeys);
}

export function getCollectionRowsFromData(
  data: any,
  nestedKeys: string[] = ["data"]
): any[] {
  if (Array.isArray(data)) return data;
  if (!isRecord(data)) return data == null ? [] : [data];

  for (const key of nestedKeys) {
    const candidate = data[key];
    if (Array.isArray(candidate)) return candidate;
  }

  if (Array.isArray(data.data)) return data.data;
  return [data];
}

export function parseEnvelopeLines(rawOutput: string): StandardEnvelope[] {
  const trimmed = rawOutput.trim();
  if (!trimmed) return [];

  const parsed = trimmed
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter((line): line is StandardEnvelope => !!line && typeof line.contract_version === "string");

  return parsed;
}
