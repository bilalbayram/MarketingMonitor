import type { CommandRequest, CommandResult } from "../../shared/types";

export function renderApiPanel(
  container: HTMLElement,
  onExecute: (req: CommandRequest) => Promise<CommandResult>
): void {
  // API panel: method tabs (GET/POST/DELETE/BATCH), path input, param editor
  // Uses the generic family renderer for now
}
