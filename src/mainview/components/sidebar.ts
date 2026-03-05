import { NAV_GROUPS } from "../../shared/commands";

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
