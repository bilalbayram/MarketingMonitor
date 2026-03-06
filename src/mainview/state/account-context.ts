// ── Account Context ─────────────────────────────────────
// Global pub/sub state for the currently selected ad account and IG accounts.

export type AdAccount = { id: string; name: string; currency?: string; timezone?: string };
export type IgAccount = { id: string; username: string; name?: string };
export type AuthProfileOption = { name: string };
export type UiMode = "read-only" | "power-user";

type Listener = () => void;

let adAccounts: AdAccount[] = [];
let igAccounts: IgAccount[] = [];
let profiles: AuthProfileOption[] = [];
let selectedAdAccountId: string | null = null;
let selectedIgUserId: string | null = null;
let activeProfile: string | null = null;
let uiMode: UiMode = "read-only";
const listeners: Set<Listener> = new Set();

function notify(): void {
  for (const fn of listeners) fn();
}

// ── Ad Accounts ──────────────────────────────────────────

export function setAdAccounts(accounts: AdAccount[], preferredAccountId?: string | null): void {
  adAccounts = accounts;
  selectedAdAccountId = accounts.length === 0
    ? null
    : preferredAccountId && accounts.some((account) => account.id === preferredAccountId)
      ? preferredAccountId
      : accounts.some((account) => account.id === selectedAdAccountId)
      ? selectedAdAccountId
      : accounts[0].id;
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
  selectedIgUserId = accounts.length === 0
    ? null
    : accounts.some((account) => account.id === selectedIgUserId)
      ? selectedIgUserId
      : accounts[0].id;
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

// ── Profiles ────────────────────────────────────────────

export function setProfiles(nextProfiles: AuthProfileOption[], nextActiveProfile: string | null): void {
  profiles = nextProfiles;
  activeProfile =
    nextActiveProfile && nextProfiles.some((profile) => profile.name === nextActiveProfile)
      ? nextActiveProfile
      : null;
  notify();
}

export function getProfiles(): AuthProfileOption[] {
  return profiles;
}

export function setActiveProfile(profileName: string | null): void {
  activeProfile =
    profileName && profiles.some((profile) => profile.name === profileName)
      ? profileName
      : null;
  notify();
}

export function getActiveProfile(): string | null {
  return activeProfile;
}

// ── UI Mode ─────────────────────────────────────────────

export function setUiMode(mode: UiMode): void {
  uiMode = mode;
  notify();
}

export function getUiMode(): UiMode {
  return uiMode;
}

export function isPowerUserMode(): boolean {
  return uiMode === "power-user";
}

// ── Subscribe ────────────────────────────────────────────

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
