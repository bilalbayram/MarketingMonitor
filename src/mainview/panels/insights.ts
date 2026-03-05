import type { CommandRequest, CommandResult } from "../../shared/types";

export function renderInsightsPanel(
  container: HTMLElement,
  onExecute: (req: CommandRequest) => Promise<CommandResult>
): void {
  // Insights panel: account selector, query builder, export
}
