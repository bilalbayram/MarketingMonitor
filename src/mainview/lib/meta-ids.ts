export function toGraphAccountId(accountId: string | null | undefined): string | null {
  const normalized = accountId?.trim();
  if (!normalized) return null;
  return normalized.startsWith("act_") ? normalized : `act_${normalized}`;
}

export function toNumericAccountId(accountId: string | null | undefined): string | null {
  const normalized = accountId?.trim();
  if (!normalized) return null;
  return normalized.startsWith("act_") ? normalized.slice(4) : normalized;
}
