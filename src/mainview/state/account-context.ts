// ── Account Context ─────────────────────────────────────
// Global pub/sub state for the currently selected ad account and IG accounts.

export type AdAccount = { id: string; name: string; currency?: string; timezone?: string };
export type IgAccount = { id: string; username: string; name?: string };

type Listener = () => void;

let adAccounts: AdAccount[] = [];
let igAccounts: IgAccount[] = [];
let selectedAdAccountId: string | null = null;
let selectedIgUserId: string | null = null;
const listeners: Set<Listener> = new Set();

function notify(): void {
  for (const fn of listeners) fn();
}

// ── Ad Accounts ──────────────────────────────────────────

export function setAdAccounts(accounts: AdAccount[]): void {
  adAccounts = accounts;
  if (accounts.length > 0 && !selectedAdAccountId) {
    selectedAdAccountId = accounts[0].id;
  }
  notify();
}

export function getAdAccounts(): AdAccount[] {
  return adAccounts;
}

export function selectAdAccount(id: string): void {
  selectedAdAccountId = id;
  notify();
}

export function getSelectedAdAccountId(): string | null {
  return selectedAdAccountId;
}

// ── IG Accounts ──────────────────────────────────────────

export function setIgAccounts(accounts: IgAccount[]): void {
  igAccounts = accounts;
  if (accounts.length > 0 && !selectedIgUserId) {
    selectedIgUserId = accounts[0].id;
  }
  notify();
}

export function getIgAccounts(): IgAccount[] {
  return igAccounts;
}

export function selectIgAccount(id: string): void {
  selectedIgUserId = id;
  notify();
}

export function getSelectedIgUserId(): string | null {
  return selectedIgUserId;
}

// ── Subscribe ────────────────────────────────────────────

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
