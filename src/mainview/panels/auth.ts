import type { CommandRequest, CommandResult } from "../../shared/types";

export function renderAuthPanel(
  container: HTMLElement,
  onExecute: (req: CommandRequest) => Promise<CommandResult>
): void {
  // Auth panel stub - future custom auth-specific UI (profile cards, etc.)
}
