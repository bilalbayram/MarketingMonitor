import type { CommandRequest, CommandResult } from "../../shared/types";
import { renderResult } from "../components/result-panel";

export type PanelExecuteFn = (request: CommandRequest) => Promise<CommandResult>;

// ── Main entry point ─────────────────────────────────────

export function renderLintPanel(
  container: HTMLElement,
  executeFn: PanelExecuteFn
): void {
  // Build shell
  container.innerHTML = "";

  const panel = document.createElement("div");
  panel.className = "panel";

  const title = document.createElement("h2");
  title.className = "panel-title";
  title.textContent = "Lint";
  panel.appendChild(title);

  const hint = document.createElement("p");
  hint.className = "text-muted text-sm";
  hint.textContent = "Run lint validation against a file using the configured schema.";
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

  // File Path (required)
  const fileRow = document.createElement("div");
  fileRow.className = "form-row";

  const fileLabel = document.createElement("label");
  fileLabel.className = "form-label";
  fileLabel.textContent = "File Path *";
  fileRow.appendChild(fileLabel);

  const fileInput = document.createElement("input");
  fileInput.className = "form-input";
  fileInput.type = "text";
  fileInput.placeholder = "Path to file (required)";
  fileInput.required = true;
  fileRow.appendChild(fileInput);

  contentArea.appendChild(fileRow);

  // Profile (globalFlag)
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

  // API Version
  const versionRow = document.createElement("div");
  versionRow.className = "form-row";

  const versionLabel = document.createElement("label");
  versionLabel.className = "form-label";
  versionLabel.textContent = "API Version";
  versionRow.appendChild(versionLabel);

  const versionInput = document.createElement("input");
  versionInput.className = "form-input";
  versionInput.type = "text";
  versionInput.placeholder = "e.g. v21.0";
  versionRow.appendChild(versionInput);

  contentArea.appendChild(versionRow);

  // Strict checkbox
  const strictRow = document.createElement("div");
  strictRow.className = "form-checkbox-row";

  const strictCheckbox = document.createElement("input");
  strictCheckbox.className = "form-checkbox";
  strictCheckbox.type = "checkbox";
  strictCheckbox.id = "lint-strict";
  strictRow.appendChild(strictCheckbox);

  const strictLabel = document.createElement("label");
  strictLabel.className = "form-checkbox-label";
  strictLabel.htmlFor = "lint-strict";
  strictLabel.textContent = "Strict mode";
  strictRow.appendChild(strictLabel);

  contentArea.appendChild(strictRow);

  // Schema Dir
  const dirRow = document.createElement("div");
  dirRow.className = "form-row";

  const dirLabel = document.createElement("label");
  dirLabel.className = "form-label";
  dirLabel.textContent = "Schema Dir";
  dirRow.appendChild(dirLabel);

  const dirInput = document.createElement("input");
  dirInput.className = "form-input";
  dirInput.type = "text";
  dirInput.placeholder = "Path to schema directory";
  dirRow.appendChild(dirInput);

  contentArea.appendChild(dirRow);

  // Execute button
  const actions = document.createElement("div");
  actions.className = "form-actions";

  const execBtn = document.createElement("button");
  execBtn.className = "btn btn-primary";
  execBtn.textContent = "Execute";
  execBtn.addEventListener("click", () => executeLint(execBtn));
  actions.appendChild(execBtn);
  contentArea.appendChild(actions);

  // ── Execute handler ────────────────────────────────────

  async function executeLint(btn: HTMLButtonElement): Promise<void> {
    // Validate required field
    const filePath = fileInput.value.trim();
    if (!filePath) {
      fileInput.style.borderColor = "var(--error)";
      fileInput.focus();
      return;
    }
    fileInput.style.borderColor = "";

    btn.disabled = true;
    btn.textContent = "Running...";
    resultArea.innerHTML = "";

    try {
      const flags: Record<string, string | boolean> = {
        file: filePath,
      };

      if (versionInput.value.trim()) {
        flags.version = versionInput.value.trim();
      }
      if (strictCheckbox.checked) {
        flags.strict = true;
      }
      if (dirInput.value.trim()) {
        flags["schema-dir"] = dirInput.value.trim();
      }

      const globalFlags: Record<string, string> = {};
      if (profileInput.value.trim()) {
        globalFlags.profile = profileInput.value.trim();
      }

      const request: CommandRequest = {
        commandPath: ["lint", "request"],
        flags,
      };

      if (Object.keys(globalFlags).length > 0) {
        request.globalFlags = globalFlags;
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
      btn.textContent = "Execute";
    }
  }
}
