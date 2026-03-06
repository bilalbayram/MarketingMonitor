import { NAV_GROUPS } from "../../shared/commands";
import {
  getAdAccounts,
  getActiveProfile,
  getProfiles,
  getSelectedAdAccountId,
  getUiMode,
  type UiMode,
  setActiveProfile,
  setUiMode,
  selectAdAccount,
  subscribe,
} from "../state/account-context";

export type SidebarCallback = (navGroupId: string) => void;
export type SidebarContextCallbacks = {
  onProfileChange?: (profileName: string | null) => void;
  onModeChange?: (mode: UiMode) => void;
  onAdAccountChange?: (accountId: string | null) => void;
};

let activeId: string | null = null;
let onNavigate: SidebarCallback = () => {};
let onProfileChange: SidebarContextCallbacks["onProfileChange"] = () => {};
let onModeChange: SidebarContextCallbacks["onModeChange"] = () => {};
let onAdAccountChange: SidebarContextCallbacks["onAdAccountChange"] = () => {};

const READ_ONLY_GROUP_IDS = new Set([
  "campaign-explorer",
  "creatives",
  "audiences",
  "instagram",
  "insights",
]);

export function isGroupVisible(groupId: string, mode: UiMode = getUiMode()): boolean {
  return mode === "power-user" || READ_ONLY_GROUP_IDS.has(groupId);
}

export function getFirstVisibleGroupId(mode: UiMode = getUiMode()): string | null {
  return NAV_GROUPS.find((group) => isGroupVisible(group.id, mode))?.id ?? null;
}

export function initSidebar(
  callback: SidebarCallback,
  callbacks: SidebarContextCallbacks = {}
): void {
  onNavigate = callback;
  onProfileChange = callbacks.onProfileChange ?? (() => {});
  onModeChange = callbacks.onModeChange ?? (() => {});
  onAdAccountChange = callbacks.onAdAccountChange ?? (() => {});
  const nav = document.getElementById("sidebar-nav")!;
  nav.innerHTML = "";

  for (const group of NAV_GROUPS) {
    const btn = document.createElement("button");
    btn.className = "nav-item";
    btn.dataset.groupId = group.id;
    btn.innerHTML = `<span class="nav-icon">${group.icon}</span>${group.label}`;
    btn.addEventListener("click", () => navigateTo(group.id));
    nav.appendChild(btn);
  }

  initModeSwitch();
  initProfileSelector();
  initAccountSelector();

  subscribe(refreshSidebarState);
  refreshSidebarState();
}

export function navigateTo(groupId: string): void {
  activeId = groupId;
  document.querySelectorAll(".nav-item").forEach((el) => {
    el.classList.toggle("active", (el as HTMLElement).dataset.groupId === groupId);
  });
  onNavigate(groupId);
}

export function getActiveGroupId(): string | null {
  return activeId;
}

export function clearActive(): void {
  activeId = null;
  document.querySelectorAll(".nav-item").forEach((el) => el.classList.remove("active"));
}

function initModeSwitch(): void {
  const readOnlyBtn = document.getElementById("mode-read-only") as HTMLButtonElement;
  const powerUserBtn = document.getElementById("mode-power-user") as HTMLButtonElement;

  readOnlyBtn.addEventListener("click", () => {
    if (getUiMode() === "read-only") return;
    setUiMode("read-only");
    onModeChange?.("read-only");
  });

  powerUserBtn.addEventListener("click", () => {
    if (getUiMode() === "power-user") return;
    setUiMode("power-user");
    onModeChange?.("power-user");
  });
}

function initProfileSelector(): void {
  const selector = document.getElementById("profile-selector") as HTMLSelectElement;

  selector.addEventListener("change", () => {
    const nextProfile = selector.value || null;
    setActiveProfile(nextProfile);
    onProfileChange?.(nextProfile);
  });
}

function initAccountSelector(): void {
  const selector = document.getElementById("account-selector") as HTMLSelectElement;

  selector.addEventListener("change", () => {
    const nextAccountId = selector.value || null;
    if (nextAccountId) {
      selectAdAccount(nextAccountId);
    }
    onAdAccountChange?.(nextAccountId);
  });
}

function refreshSidebarState(): void {
  refreshNavVisibility();
  refreshModeSwitch();
  refreshProfileSelector();
  refreshAccountSelector();
}

function refreshNavVisibility(): void {
  const mode = getUiMode();
  document.querySelectorAll(".nav-item").forEach((el) => {
    const item = el as HTMLButtonElement;
    const groupId = item.dataset.groupId || "";
    item.style.display = isGroupVisible(groupId, mode) ? "" : "none";
  });
}

function refreshModeSwitch(): void {
  const mode = getUiMode();
  const readOnlyBtn = document.getElementById("mode-read-only") as HTMLButtonElement | null;
  const powerUserBtn = document.getElementById("mode-power-user") as HTMLButtonElement | null;
  readOnlyBtn?.classList.toggle("active", mode === "read-only");
  powerUserBtn?.classList.toggle("active", mode === "power-user");
}

function refreshProfileSelector(): void {
  const selector = document.getElementById("profile-selector") as HTMLSelectElement | null;
  if (!selector) return;

  const profiles = getProfiles();
  const selected = getActiveProfile();
  selector.innerHTML = "";

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = profiles.length === 0 ? "No profiles found" : "Choose profile";
  placeholder.selected = !selected;
  placeholder.disabled = profiles.length === 0;
  selector.appendChild(placeholder);

  for (const profile of profiles) {
    const opt = document.createElement("option");
    opt.value = profile.name;
    opt.textContent = profile.name;
    opt.selected = profile.name === selected;
    selector.appendChild(opt);
  }

  selector.disabled = profiles.length === 0;
}

function refreshAccountSelector(): void {
  const container = document.getElementById("sidebar-account")!;
  const selector = document.getElementById("account-selector") as HTMLSelectElement;
  const accounts = getAdAccounts();
  const selected = getSelectedAdAccountId();

  if (accounts.length === 0) {
    container.style.display = "none";
    return;
  }

  container.style.display = "";
  selector.innerHTML = "";
  for (const acct of accounts) {
    const opt = document.createElement("option");
    opt.value = acct.id;
    opt.textContent = `${acct.name} (${acct.id})`;
    if (acct.id === selected) opt.selected = true;
    selector.appendChild(opt);
  }
}
