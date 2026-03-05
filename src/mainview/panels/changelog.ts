import type { CommandRequest, CommandResult } from "../../shared/types";
import { renderResult } from "../components/result-panel";

export type PanelExecuteFn = (request: CommandRequest) => Promise<CommandResult>;

// ── Main entry point ─────────────────────────────────────

export function renderChangelogPanel(
  container: HTMLElement,
  executeFn: PanelExecuteFn
): void {
  // Build shell
  container.innerHTML = "";

  const panel = document.createElement("div");
  panel.className = "panel";

  const title = document.createElement("h2");
  title.className = "panel-title";
  title.textContent = "Changelog";
  panel.appendChild(title);

  const hint = document.createElement("p");
  hint.className = "text-muted text-sm";
  hint.textContent =
    "Check for API version updates, deprecations, and breaking changes. " +
    "This command queries the platform changelog for any entries relevant to your current integration.";
  panel.appendChild(hint);

  // Content area
  const contentArea = document.createElement("div");
  contentArea.className = "mt-sm";
  panel.appendChild(contentArea);

  // Result area
  const resultArea = document.createElement("div");
  panel.appendChild(resultArea);

  container.appendChild(panel);

  // ── Form rendering ─────────────────────────────────────

  // Profile input (globalFlag)
  const profileRow = document.createElement("div");
  profileRow.className = "form-row";

  const profileLabel = document.createElement("label");
  profileLabel.className = "form-label";
  profileLabel.textContent = "Profile";
  profileRow.appendChild(profileLabel);

  const profileInput = document.createElement("input");
  profileInput.className = "form-input";
  profileInput.type = "text";
  profileInput.placeholder = "Auth profile name";
  profileRow.appendChild(profileInput);

  contentArea.appendChild(profileRow);

  // Check button
  const actions = document.createElement("div");
  actions.className = "form-actions";

  const checkBtn = document.createElement("button");
  checkBtn.className = "btn btn-primary";
  checkBtn.textContent = "Check for Updates";
  checkBtn.addEventListener("click", () => executeCheck(checkBtn));
  actions.appendChild(checkBtn);
  contentArea.appendChild(actions);

  // Help note
  const note = document.createElement("p");
  note.className = "form-help text-muted text-sm mt-md";
  note.textContent =
    "Returns version history, deprecation notices, and migration guidance for the API endpoints used by the selected profile.";
  contentArea.appendChild(note);

  // ── Execute handler ────────────────────────────────────

  async function executeCheck(btn: HTMLButtonElement): Promise<void> {
    btn.disabled = true;
    btn.textContent = "Checking...";
    resultArea.innerHTML = "";

    try {
      const request: CommandRequest = {
        commandPath: ["changelog", "check"],
      };

      if (profileInput.value.trim()) {
        request.globalFlags = { profile: profileInput.value.trim() };
      }

      const result = await executeFn(request);
      renderResult(resultArea, result);
    } catch (err: any) {
      resultArea.innerHTML = "";
      const errEl = document.createElement("div");
      errEl.className = "text-sm";
      errEl.style.color = "var(--error)";
      errEl.textContent = `Failed: ${err.message || err}`;
      resultArea.appendChild(errEl);
    } finally {
      btn.disabled = false;
      btn.textContent = "Check for Updates";
    }
  }
}
