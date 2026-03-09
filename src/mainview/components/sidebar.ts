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
import { Dropdown } from "./dropdown";
import { iconChevronLeft, iconChevronRight } from "../lib/icons";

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
let profileDropdown: Dropdown | null = null;
let accountDropdown: Dropdown | null = null;
let isCollapsed = false;
let onCollapseChange: ((collapsed: boolean) => void) | null = null;

const READ_ONLY_GROUP_IDS = new Set([
  "campaign-explorer",
  "creatives",
  "audiences",
  "instagram",
  "inbox",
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
    btn.innerHTML = `<span class="nav-icon">${group.icon}</span><span class="sidebar-label">${group.label}</span>`;
    btn.addEventListener("click", () => navigateTo(group.id));
    nav.appendChild(btn);
  }

  initModeSwitch();
  initProfileSelector();
  initAccountSelector();
  initCollapseToggle();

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

/** Set initial collapsed state from settings and register the change callback */
export function setSidebarCollapsed(collapsed: boolean, onChange?: (collapsed: boolean) => void): void {
  onCollapseChange = onChange ?? null;
  isCollapsed = collapsed;
  applyCollapsedState();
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
  const anchor = document.getElementById("profile-selector")!;

  profileDropdown = new Dropdown(anchor, {
    placeholder: "Choose profile",
    searchable: false,
    onSelect: (value) => {
      const nextProfile = value || null;
      setActiveProfile(nextProfile);
      onProfileChange?.(nextProfile);
    },
  });
}

function initAccountSelector(): void {
  const anchor = document.getElementById("account-selector")!;

  accountDropdown = new Dropdown(anchor, {
    placeholder: "Select ad account",
    searchable: true,
    onSelect: (value) => {
      const nextAccountId = value || null;
      if (nextAccountId) {
        selectAdAccount(nextAccountId);
      }
      onAdAccountChange?.(nextAccountId);
    },
  });
}

function initCollapseToggle(): void {
  const collapseBtn = document.getElementById("sidebar-collapse-toggle");
  const collapseIcon = document.getElementById("collapse-icon");

  if (collapseBtn && collapseIcon) {
    collapseIcon.innerHTML = iconChevronLeft(14);

    collapseBtn.addEventListener("click", () => {
      isCollapsed = !isCollapsed;
      applyCollapsedState();
      onCollapseChange?.(isCollapsed);
    });
  }
}

function applyCollapsedState(): void {
  const sidebar = document.getElementById("sidebar");
  const collapseIcon = document.getElementById("collapse-icon");

  if (sidebar) {
    sidebar.classList.toggle("collapsed", isCollapsed);
  }
  if (collapseIcon) {
    collapseIcon.innerHTML = isCollapsed ? iconChevronRight(14) : iconChevronLeft(14);
  }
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
  if (!profileDropdown) return;

  const profiles = getProfiles();
  const selected = getActiveProfile();

  profileDropdown.setOptions(
    profiles.map((p) => ({ value: p.name, label: p.name }))
  );
  profileDropdown.setValue(selected);
  profileDropdown.setDisabled(profiles.length === 0);
}

function refreshAccountSelector(): void {
  if (!accountDropdown) return;

  const container = document.getElementById("sidebar-account")!;
  const accounts = getAdAccounts();
  const selected = getSelectedAdAccountId();

  if (accounts.length === 0) {
    container.style.display = "none";
    return;
  }

  container.style.display = "";
  accountDropdown.setOptions(
    accounts.map((acct) => ({
      value: acct.id,
      label: acct.name,
      sublabel: acct.id,
    }))
  );
  accountDropdown.setValue(selected);
}
