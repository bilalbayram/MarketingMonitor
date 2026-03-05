import { getSettings, saveSettings } from "./db";
import type { AppSettings } from "../shared/types";

export function loadSettings(): AppSettings {
  return getSettings();
}

export function persistSettings(settings: AppSettings): void {
  saveSettings(settings);
}
