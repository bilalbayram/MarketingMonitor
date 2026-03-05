import type { AppSettings } from "../../shared/types";

export function renderSettingsPanel(
  container: HTMLElement,
  settings: AppSettings,
  onSave: (settings: AppSettings) => Promise<void>
): void {
  // Settings panel: metacli path, default profile, theme toggle
  // Handled inline in index.ts for now
}
