import type { CommandRequest, CommandResult } from "../../shared/types";
import { renderResult } from "../components/result-panel";
import { getData } from "../components/result-normalizers";

export type PanelExecuteFn = (request: CommandRequest) => Promise<CommandResult>;

// ── Diagnostic check types ───────────────────────────────

interface DiagnosticCheck {
  name: string;
  status: "pass" | "fail" | "warning" | string;
  message?: string;
  detail?: string;
  [key: string]: any;
}

// ── Checklist styles ─────────────────────────────────────

const CHECK_ROW_STYLE = `
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border);
`;

const CHECK_ICON_STYLE = `
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  line-height: 1;
  margin-top: 1px;
`;

const CHECK_BODY_STYLE = `
  flex: 1;
  min-width: 0;
`;

const CHECK_NAME_STYLE = `
  font-weight: 600;
  font-size: 13px;
  color: var(--text-primary);
`;

const CHECK_DETAIL_STYLE = `
  font-size: 12px;
  color: var(--text-secondary);
  margin-top: 2px;
`;

// ── Tab config ───────────────────────────────────────────

type TabId = "run" | "tracer";

const TABS: { id: TabId; label: string }[] = [
  { id: "run", label: "Run Diagnostics" },
  { id: "tracer", label: "Tracer" },
];

// ── Main entry point ─────────────────────────────────────

export function renderDoctorPanel(
  container: HTMLElement,
  executeFn: PanelExecuteFn
): void {
  let activeTab: TabId = "run";

  // Build shell
  container.innerHTML = "";

  const panel = document.createElement("div");
  panel.className = "panel";

  const title = document.createElement("h2");
  title.className = "panel-title";
  title.textContent = "Doctor";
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

  // ── Tab rendering ────────────────────────────────────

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

  // ── Content rendering ────────────────────────────────

  function renderContent(): void {
    contentArea.innerHTML = "";
    resultArea.innerHTML = "";

    if (activeTab === "run") {
      renderRunView();
    } else {
      renderTracerView();
    }
  }

  // ── Run Diagnostics view ─────────────────────────────

  function renderRunView(): void {
    const hint = document.createElement("p");
    hint.className = "text-muted text-sm";
    hint.textContent = "Run diagnostic checks to verify your environment and configuration.";
    contentArea.appendChild(hint);

    // Profile input
    const profileRow = document.createElement("div");
    profileRow.className = "form-row mt-sm";

    const profileLabel = document.createElement("label");
    profileLabel.className = "form-label";
    profileLabel.textContent = "Profile";

    const profileInput = document.createElement("input");
    profileInput.className = "form-input";
    profileInput.type = "text";
    profileInput.placeholder = "default";

    profileRow.appendChild(profileLabel);
    profileRow.appendChild(profileInput);
    contentArea.appendChild(profileRow);

    // Actions
    const actions = document.createElement("div");
    actions.className = "form-actions mt-md";

    const runBtn = document.createElement("button");
    runBtn.className = "btn btn-primary";
    runBtn.textContent = "Run Doctor";
    runBtn.addEventListener("click", () => executeDoctor(profileInput.value, runBtn));
    actions.appendChild(runBtn);
    contentArea.appendChild(actions);
  }

  async function executeDoctor(profile: string, btn: HTMLButtonElement): Promise<void> {
    btn.disabled = true;
    btn.textContent = "Running...";
    resultArea.innerHTML = "";

    const request: CommandRequest = {
      commandPath: ["doctor"],
      supportsCache: true,
    };
    if (profile.trim()) {
      request.globalFlags = { profile: profile.trim() };
    }

    try {
      const result = await executeFn(request);
      const data = getData(result);

      if (data && tryRenderChecklist(data)) {
        // Successfully rendered as checklist
      } else {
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
      btn.textContent = "Run Doctor";
    }
  }

  // ── Checklist renderer ───────────────────────────────

  function tryRenderChecklist(data: any): boolean {
    // Expect an array of diagnostic check objects, or an object with a checks/results key
    const checks: DiagnosticCheck[] | null = Array.isArray(data)
      ? data
      : data?.checks && Array.isArray(data.checks)
        ? data.checks
        : data?.results && Array.isArray(data.results)
          ? data.results
          : null;

    if (!checks || checks.length === 0) return false;

    // Validate that items look like diagnostic checks
    const looksLikeChecks = checks.every(
      (c) => typeof c === "object" && c !== null && (c.name || c.status)
    );
    if (!looksLikeChecks) return false;

    resultArea.innerHTML = "";

    // Summary header
    const passCount = checks.filter((c) => c.status === "pass").length;
    const failCount = checks.filter((c) => c.status === "fail").length;
    const warnCount = checks.filter((c) => c.status === "warning").length;

    const header = document.createElement("div");
    header.className = "result-header";
    header.textContent = `${checks.length} check${checks.length !== 1 ? "s" : ""}: ${passCount} passed, ${failCount} failed, ${warnCount} warning${warnCount !== 1 ? "s" : ""}`;
    resultArea.appendChild(header);

    // Checklist container
    const list = document.createElement("div");
    list.style.cssText = `
      border: 1px solid var(--border);
      border-radius: 8px;
      overflow: hidden;
      margin-top: 12px;
      background: var(--bg-secondary);
    `;

    for (const check of checks) {
      list.appendChild(buildCheckRow(check));
    }

    resultArea.appendChild(list);
    return true;
  }

  function buildCheckRow(check: DiagnosticCheck): HTMLElement {
    const row = document.createElement("div");
    row.style.cssText = CHECK_ROW_STYLE;

    // Icon
    const icon = document.createElement("span");
    icon.style.cssText = CHECK_ICON_STYLE;

    const status = (check.status || "").toLowerCase();
    if (status === "pass") {
      icon.textContent = "\u2713";
      icon.style.color = "var(--success, #22c55e)";
    } else if (status === "fail") {
      icon.textContent = "\u2717";
      icon.style.color = "var(--error, #ef4444)";
    } else if (status === "warning") {
      icon.textContent = "\u26A0";
      icon.style.color = "var(--warning, #f59e0b)";
    } else {
      icon.textContent = "\u2014";
      icon.style.color = "var(--text-secondary)";
    }

    row.appendChild(icon);

    // Body
    const body = document.createElement("div");
    body.style.cssText = CHECK_BODY_STYLE;

    const nameEl = document.createElement("div");
    nameEl.style.cssText = CHECK_NAME_STYLE;
    nameEl.textContent = check.name || "Unknown check";
    body.appendChild(nameEl);

    const detail = check.message || check.detail;
    if (detail) {
      const detailEl = document.createElement("div");
      detailEl.style.cssText = CHECK_DETAIL_STYLE;
      detailEl.textContent = detail;
      body.appendChild(detailEl);
    }

    row.appendChild(body);
    return row;
  }

  // ── Tracer view ──────────────────────────────────────

  function renderTracerView(): void {
    const hint = document.createElement("p");
    hint.className = "text-muted text-sm";
    hint.textContent = "Run tracer discovery to inspect resolution paths and timing.";
    contentArea.appendChild(hint);

    // Profile input
    const profileRow = document.createElement("div");
    profileRow.className = "form-row mt-sm";

    const profileLabel = document.createElement("label");
    profileLabel.className = "form-label";
    profileLabel.textContent = "Profile";

    const profileInput = document.createElement("input");
    profileInput.className = "form-input";
    profileInput.type = "text";
    profileInput.placeholder = "default";

    profileRow.appendChild(profileLabel);
    profileRow.appendChild(profileInput);
    contentArea.appendChild(profileRow);

    // Actions
    const actions = document.createElement("div");
    actions.className = "form-actions mt-md";

    const execBtn = document.createElement("button");
    execBtn.className = "btn btn-primary";
    execBtn.textContent = "Execute";
    execBtn.addEventListener("click", () => executeTracer(profileInput.value, execBtn));
    actions.appendChild(execBtn);
    contentArea.appendChild(actions);
  }

  async function executeTracer(profile: string, btn: HTMLButtonElement): Promise<void> {
    btn.disabled = true;
    btn.textContent = "Running...";
    resultArea.innerHTML = "";

    const request: CommandRequest = {
      commandPath: ["doctor", "tracer"],
    };
    if (profile.trim()) {
      request.globalFlags = { profile: profile.trim() };
    }

    try {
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

  // ── Initial render ───────────────────────────────────

  renderTabs();
  renderContent();
}
