import type { CommandRequest, CommandResult } from "../../shared/types";
import { renderResult } from "../components/result-panel";
import { getData } from "../components/result-normalizers";

export type PanelExecuteFn = (request: CommandRequest) => Promise<CommandResult>;

// ── Tab definitions ─────────────────────────────────────

type OpsTab = "init" | "run" | "cleanup";

const TABS: { id: OpsTab; label: string; description: string }[] = [
  { id: "init", label: "Init Baseline", description: "Initialize ops baseline state." },
  { id: "run", label: "Run Report", description: "Run ops report and surface findings." },
  { id: "cleanup", label: "Cleanup", description: "Remove ops state artifacts." },
];

// ── Finding severity colors ─────────────────────────────

const FINDING_COLORS: Record<string, { bg: string; border: string; label: string }> = {
  blocking: { bg: "rgba(239, 68, 68, 0.1)", border: "#ef4444", label: "Blocking" },
  warning:  { bg: "rgba(234, 179, 8, 0.1)",  border: "#eab308", label: "Warning" },
  info:     { bg: "rgba(59, 130, 246, 0.1)",  border: "#3b82f6", label: "Info" },
};

// ── Card styles ─────────────────────────────────────────

const FINDING_CARD_STYLE = (severity: string): string => {
  const colors = FINDING_COLORS[severity] || FINDING_COLORS.info;
  return `
    background: ${colors.bg};
    border: 1px solid ${colors.border};
    border-radius: 8px;
    padding: 14px 16px;
    margin-bottom: 8px;
  `;
};

const SEVERITY_BADGE_STYLE = (severity: string): string => {
  const colors = FINDING_COLORS[severity] || FINDING_COLORS.info;
  return `
    display: inline-block;
    padding: 2px 8px;
    border-radius: 4px;
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    background: ${colors.border};
    color: #fff;
  `;
};

// ── Main entry point ────────────────────────────────────

export function renderOpsPanel(
  container: HTMLElement,
  executeFn: PanelExecuteFn
): void {
  let activeTab: OpsTab = "init";

  // Build shell
  container.innerHTML = "";

  const panel = document.createElement("div");
  panel.className = "panel";

  const title = document.createElement("h2");
  title.className = "panel-title";
  title.textContent = "Ops";
  panel.appendChild(title);

  // Tabs
  const tabBar = document.createElement("div");
  tabBar.className = "subcmd-tabs";
  panel.appendChild(tabBar);

  // Content area (form inputs)
  const contentArea = document.createElement("div");
  panel.appendChild(contentArea);

  // Result area
  const resultArea = document.createElement("div");
  panel.appendChild(resultArea);

  container.appendChild(panel);

  // ── Tab rendering ─────────────────────────────────────

  function renderTabs(): void {
    tabBar.innerHTML = "";
    for (const tab of TABS) {
      const btn = document.createElement("button");
      btn.className = "subcmd-tab" + (activeTab === tab.id ? " active" : "");
      btn.textContent = tab.label;
      btn.addEventListener("click", () => {
        activeTab = tab.id;
        renderTabs();
        renderContent();
      });
      tabBar.appendChild(btn);
    }
  }

  // ── Content rendering ─────────────────────────────────

  function renderContent(): void {
    contentArea.innerHTML = "";
    resultArea.innerHTML = "";

    const tabDef = TABS.find((t) => t.id === activeTab)!;

    const desc = document.createElement("p");
    desc.className = "text-muted text-sm";
    desc.textContent = tabDef.description;
    contentArea.appendChild(desc);

    if (activeTab === "init") {
      renderInitTab();
    } else if (activeTab === "run") {
      renderRunTab();
    } else {
      renderCleanupTab();
    }
  }

  // ── Init tab ──────────────────────────────────────────

  function renderInitTab(): void {
    const form = document.createElement("div");
    form.className = "mt-sm";

    // State Path input
    const fieldGroup = createFieldGroup("State Path", "state-path-init", "Optional path to state file");
    form.appendChild(fieldGroup.wrapper);

    // Actions
    const actions = document.createElement("div");
    actions.className = "form-actions";

    const executeBtn = document.createElement("button");
    executeBtn.className = "btn btn-primary";
    executeBtn.textContent = "Execute";
    executeBtn.addEventListener("click", () => {
      const statePath = fieldGroup.input.value.trim();
      const flags: Record<string, string> = {};
      if (statePath) flags["state-path"] = statePath;

      executeCommand(["ops", "init"], flags, executeBtn);
    });
    actions.appendChild(executeBtn);
    form.appendChild(actions);

    contentArea.appendChild(form);
  }

  // ── Run tab ───────────────────────────────────────────

  function renderRunTab(): void {
    const form = document.createElement("div");
    form.className = "mt-sm";

    // State Path input
    const fieldGroup = createFieldGroup("State Path", "state-path-run", "Optional path to state file");
    form.appendChild(fieldGroup.wrapper);

    // Actions
    const actions = document.createElement("div");
    actions.className = "form-actions";

    const executeBtn = document.createElement("button");
    executeBtn.className = "btn btn-primary";
    executeBtn.textContent = "Execute";
    executeBtn.addEventListener("click", () => {
      const statePath = fieldGroup.input.value.trim();
      const flags: Record<string, string> = {};
      if (statePath) flags["state-path"] = statePath;

      executeRunCommand(flags, executeBtn);
    });
    actions.appendChild(executeBtn);
    form.appendChild(actions);

    contentArea.appendChild(form);
  }

  // ── Cleanup tab ───────────────────────────────────────

  function renderCleanupTab(): void {
    const form = document.createElement("div");
    form.className = "mt-sm";

    // Confirmation note
    const note = document.createElement("p");
    note.className = "text-sm";
    note.style.cssText = "color: var(--warning); margin-bottom: 12px;";
    note.textContent = "This will remove all ops state artifacts. This action cannot be undone.";
    form.appendChild(note);

    // Actions
    const actions = document.createElement("div");
    actions.className = "form-actions";

    const executeBtn = document.createElement("button");
    executeBtn.className = "btn btn-primary";
    executeBtn.textContent = "Execute";
    executeBtn.addEventListener("click", () => {
      executeCommand(["ops", "cleanup"], {}, executeBtn);
    });
    actions.appendChild(executeBtn);
    form.appendChild(actions);

    contentArea.appendChild(form);
  }

  // ── Generic command execution ─────────────────────────

  async function executeCommand(
    commandPath: string[],
    flags: Record<string, string>,
    btn: HTMLButtonElement
  ): Promise<void> {
    const origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Executing...";
    resultArea.innerHTML = "";

    const spinner = document.createElement("div");
    spinner.className = "text-muted text-sm";
    spinner.textContent = "Executing...";
    resultArea.appendChild(spinner);

    try {
      const request: CommandRequest = { commandPath };
      if (Object.keys(flags).length > 0) request.flags = flags;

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
      btn.textContent = origText;
    }
  }

  // ── Run command with custom findings rendering ────────

  async function executeRunCommand(
    flags: Record<string, string>,
    btn: HTMLButtonElement
  ): Promise<void> {
    const origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Executing...";
    resultArea.innerHTML = "";

    const spinner = document.createElement("div");
    spinner.className = "text-muted text-sm";
    spinner.textContent = "Executing...";
    resultArea.appendChild(spinner);

    try {
      const request: CommandRequest = { commandPath: ["ops", "run"] };
      if (Object.keys(flags).length > 0) request.flags = flags;

      const result = await executeFn(request);
      const data = getData(result);

      // Attempt custom findings rendering
      if (
        result.mode === "envelope" &&
        result.envelope.success &&
        data &&
        hasFindingsData(data)
      ) {
        resultArea.innerHTML = "";
        renderFindings(resultArea, data);
      } else {
        // Fall back to generic result display
        renderResult(resultArea, result);
      }
    } catch (err: any) {
      resultArea.innerHTML = "";
      const errEl = document.createElement("div");
      errEl.className = "text-sm";
      errEl.style.color = "var(--error)";
      errEl.textContent = `Failed: ${err.message || err}`;
      resultArea.appendChild(errEl);
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
  }

  // ── Findings detection ────────────────────────────────

  function hasFindingsData(data: any): boolean {
    if (!data) return false;
    // Support both array-of-findings and categorized object
    if (Array.isArray(data)) return data.length > 0 && data[0]?.severity;
    if (typeof data === "object") {
      return !!(data.blocking || data.warning || data.info || data.findings);
    }
    return false;
  }

  // ── Findings renderer ─────────────────────────────────

  interface Finding {
    severity: string;
    title?: string;
    message?: string;
    detail?: string;
    [key: string]: any;
  }

  function renderFindings(target: HTMLElement, data: any): void {
    const section = document.createElement("div");
    section.className = "result-section";

    // Header
    const header = document.createElement("div");
    header.className = "result-header";
    const headerTitle = document.createElement("span");
    headerTitle.className = "result-header-title";
    headerTitle.textContent = "Ops Findings";
    header.appendChild(headerTitle);
    section.appendChild(header);

    // Normalize findings into a flat list with severity
    const findings = normalizeFindingsData(data);

    if (findings.length === 0) {
      const empty = document.createElement("p");
      empty.className = "text-muted text-sm";
      empty.style.cssText = "margin-top: 12px;";
      empty.textContent = "No findings reported.";
      section.appendChild(empty);
      target.appendChild(section);
      return;
    }

    // Summary counts
    const counts: Record<string, number> = { blocking: 0, warning: 0, info: 0 };
    for (const f of findings) {
      if (f.severity in counts) counts[f.severity]++;
    }

    const summaryBar = document.createElement("div");
    summaryBar.style.cssText = "display: flex; gap: 12px; margin: 12px 0;";

    for (const [severity, count] of Object.entries(counts)) {
      if (count === 0) continue;
      const badge = document.createElement("span");
      badge.style.cssText = SEVERITY_BADGE_STYLE(severity);
      badge.textContent = `${count} ${FINDING_COLORS[severity]?.label || severity}`;
      summaryBar.appendChild(badge);
    }
    section.appendChild(summaryBar);

    // Render finding cards grouped by severity
    const severityOrder: string[] = ["blocking", "warning", "info"];
    for (const severity of severityOrder) {
      const group = findings.filter((f) => f.severity === severity);
      if (group.length === 0) continue;

      for (const finding of group) {
        section.appendChild(buildFindingCard(finding));
      }
    }

    target.appendChild(section);
  }

  // ── Normalize findings data ───────────────────────────

  function normalizeFindingsData(data: any): Finding[] {
    // Already a flat array with severity
    if (Array.isArray(data)) {
      return data.filter((f: any) => f && f.severity);
    }

    // Nested under a `findings` key
    if (data.findings && Array.isArray(data.findings)) {
      return data.findings.filter((f: any) => f && f.severity);
    }

    // Categorized object: { blocking: [...], warning: [...], info: [...] }
    const results: Finding[] = [];
    for (const severity of ["blocking", "warning", "info"]) {
      const items = data[severity];
      if (Array.isArray(items)) {
        for (const item of items) {
          if (typeof item === "string") {
            results.push({ severity, message: item });
          } else if (typeof item === "object" && item !== null) {
            results.push({ severity, ...item });
          }
        }
      }
    }
    return results;
  }

  // ── Finding card builder ──────────────────────────────

  function buildFindingCard(finding: Finding): HTMLElement {
    const card = document.createElement("div");
    card.style.cssText = FINDING_CARD_STYLE(finding.severity);

    // Top row: severity badge + title
    const topRow = document.createElement("div");
    topRow.style.cssText = "display: flex; align-items: center; gap: 8px; margin-bottom: 6px;";

    const badge = document.createElement("span");
    badge.style.cssText = SEVERITY_BADGE_STYLE(finding.severity);
    badge.textContent = FINDING_COLORS[finding.severity]?.label || finding.severity;
    topRow.appendChild(badge);

    if (finding.title) {
      const titleEl = document.createElement("span");
      titleEl.style.cssText = "font-weight: 600; font-size: 14px; color: var(--text-primary);";
      titleEl.textContent = finding.title;
      topRow.appendChild(titleEl);
    }

    card.appendChild(topRow);

    // Message
    if (finding.message) {
      const msg = document.createElement("div");
      msg.className = "text-sm";
      msg.style.cssText = "color: var(--text-primary); margin-bottom: 4px;";
      msg.textContent = finding.message;
      card.appendChild(msg);
    }

    // Detail
    if (finding.detail) {
      const detail = document.createElement("div");
      detail.className = "text-sm";
      detail.style.color = "var(--text-secondary)";
      detail.textContent = finding.detail;
      card.appendChild(detail);
    }

    // Render any extra keys as small metadata
    const skipKeys = new Set(["severity", "title", "message", "detail"]);
    const extraKeys = Object.keys(finding).filter((k) => !skipKeys.has(k));
    if (extraKeys.length > 0) {
      const meta = document.createElement("div");
      meta.className = "text-sm";
      meta.style.cssText = "color: var(--text-secondary); margin-top: 6px; font-family: monospace; font-size: 11px;";
      const parts = extraKeys.map((k) => {
        const val = typeof finding[k] === "object" ? JSON.stringify(finding[k]) : String(finding[k]);
        return `${k}: ${val}`;
      });
      meta.textContent = parts.join(" | ");
      card.appendChild(meta);
    }

    return card;
  }

  // ── Field group helper ────────────────────────────────

  function createFieldGroup(
    label: string,
    id: string,
    placeholder: string
  ): { wrapper: HTMLElement; input: HTMLInputElement } {
    const wrapper = document.createElement("div");
    wrapper.className = "form-group";

    const labelEl = document.createElement("label");
    labelEl.className = "form-label";
    labelEl.htmlFor = id;
    labelEl.textContent = label;
    wrapper.appendChild(labelEl);

    const input = document.createElement("input");
    input.type = "text";
    input.id = id;
    input.className = "form-input";
    input.placeholder = placeholder;
    wrapper.appendChild(input);

    return { wrapper, input };
  }

  // ── Initial render ────────────────────────────────────

  renderTabs();
  renderContent();
}
