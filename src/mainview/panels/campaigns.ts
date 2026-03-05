import type { CommandRequest, CommandResult } from "../../shared/types";

export function renderCampaignsPanel(
  container: HTMLElement,
  onExecute: (req: CommandRequest) => Promise<CommandResult>
): void {
  // Campaigns panel: list with filters, CRUD forms, pause/resume, clone
  // Uses the generic family renderer for now
}
