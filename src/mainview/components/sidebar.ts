import { NAV_GROUPS } from "../../shared/commands";
import {
  getAdAccounts,
  getSelectedAdAccountId,
  selectAdAccount,
  subscribe,
} from "../state/account-context";

export type SidebarCallback = (navGroupId: string) => void;

let activeId: string | null = null;
let onNavigate: SidebarCallback = () => {};

export function initSidebar(callback: SidebarCallback): void {
  onNavigate = callback;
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

export function initAccountSelector(): void {
  const container = document.getElementById("sidebar-account")!;
  const selector = document.getElementById("account-selector") as HTMLSelectElement;

  function refresh(): void {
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

  selector.addEventListener("change", () => {
    selectAdAccount(selector.value);
  });

  subscribe(refresh);
  refresh();
}
