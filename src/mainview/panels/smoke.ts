import type { CommandRequest, CommandResult } from "../../shared/types";
import { renderResult } from "../components/result-panel";
import { getData } from "../components/result-normalizers";

export type PanelExecuteFn = (request: CommandRequest) => Promise<CommandResult>;

// ── Test result types ───────────────────────────────────

interface TestCase {
  name: string;
  status: "pass" | "fail" | "skip";
  duration_ms?: number;
  error?: string;
}

function isTestCaseArray(data: any): data is TestCase[] {
  return (
    Array.isArray(data) &&
    data.length > 0 &&
    typeof data[0] === "object" &&
    "name" in data[0] &&
    "status" in data[0]
  );
}

// ── Styles ──────────────────────────────────────────────

const SUMMARY_BAR_STYLE = `
  display: flex;
  gap: 16px;
  padding: 12px 16px;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 8px;
  margin-bottom: 12px;
  align-items: center;
`;

const SUMMARY_ITEM_STYLE = `
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 600;
`;

const TEST_ROW_STYLE = `
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--border);
`;

const STATUS_ICON_BASE = `
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  font-size: 12px;
  font-weight: 700;
  flex-shrink: 0;
`;

const STATUS_CONFIG: Record<string, { icon: string; bg: string; color: string; textColor: string }> = {
  pass: { icon: "\u2713", bg: "var(--success)", color: "#fff", textColor: "var(--success)" },
  fail: { icon: "\u2717", bg: "var(--error)", color: "#fff", textColor: "var(--error)" },
  skip: { icon: "\u2014", bg: "var(--warning)", color: "#000", textColor: "var(--warning)" },
};

// ── Main entry point ────────────────────────────────────

export function renderSmokePanel(
  container: HTMLElement,
  executeFn: PanelExecuteFn
): void {
  container.innerHTML = "";

  const panel = document.createElement("div");
  panel.className = "panel";

  const title = document.createElement("h2");
  title.className = "panel-title";
  title.textContent = "Smoke Tests";
  panel.appendChild(title);

  const desc = document.createElement("p");
  desc.className = "text-muted text-sm";
  desc.textContent = "Run smoke tests against a Meta Business account.";
  panel.appendChild(desc);

  // ── Form ──────────────────────────────────────────

  const form = document.createElement("div");
  form.className = "mt-sm";

  // Profile input
  const profileGroup = document.createElement("div");
  profileGroup.className = "form-group";

  const profileLabel = document.createElement("label");
  profileLabel.className = "form-label";
  profileLabel.textContent = "Profile";
  profileGroup.appendChild(profileLabel);

  const profileInput = document.createElement("input");
  profileInput.type = "text";
  profileInput.className = "form-input";
  profileInput.placeholder = "Auth profile name";
  profileGroup.appendChild(profileInput);

  form.appendChild(profileGroup);

  // Account ID input
  const accountGroup = document.createElement("div");
  accountGroup.className = "form-group";

  const accountLabel = document.createElement("label");
  accountLabel.className = "form-label";
  accountLabel.textContent = "Account ID";
  accountGroup.appendChild(accountLabel);

  const accountInput = document.createElement("input");
  accountInput.type = "text";
  accountInput.className = "form-input";
  accountInput.placeholder = "Ad account ID (e.g. act_123456)";
  accountGroup.appendChild(accountInput);

  form.appendChild(accountGroup);

  // Run button
  const actions = document.createElement("div");
  actions.className = "form-actions";

  const runBtn = document.createElement("button");
  runBtn.className = "btn btn-primary";
  runBtn.textContent = "Run Smoke Tests";
  runBtn.addEventListener("click", () => executeSmoke(runBtn));
  actions.appendChild(runBtn);

  form.appendChild(actions);
  panel.appendChild(form);

  // Result area
  const resultArea = document.createElement("div");
  panel.appendChild(resultArea);

  container.appendChild(panel);

  // ── Execute ───────────────────────────────────────

  async function executeSmoke(btn: HTMLButtonElement): Promise<void> {
    btn.disabled = true;
    btn.textContent = "Running...";
    resultArea.innerHTML = "";

    const request: CommandRequest = {
      commandPath: ["smoke", "run"],
      flags: {},
      globalFlags: {},
    };

    const profile = profileInput.value.trim();
    if (profile) {
      request.globalFlags!.profile = profile;
    }

    const accountId = accountInput.value.trim();
    if (accountId) {
      request.flags!["account-id"] = accountId;
    }

    try {
      const result = await executeFn(request);

      if (
        result.mode === "envelope" &&
        result.envelope.success &&
        result.envelope.data
      ) {
        const data = getData(result);
        if (isTestCaseArray(data)) {
          renderTestReport(resultArea, data, result);
        } else {
          renderResult(resultArea, result);
        }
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
      btn.textContent = "Run Smoke Tests";
    }
  }
}

// ── Test report renderer ──────────────────────────────────

function renderTestReport(
  container: HTMLElement,
  tests: TestCase[],
  result: CommandResult
): void {
  container.innerHTML = "";

  const section = document.createElement("div");
  section.className = "result-section";

  // Header
  const header = document.createElement("div");
  header.className = "result-header";

  const headerTitle = document.createElement("span");
  headerTitle.className = "result-header-title";
  headerTitle.textContent = "Smoke Test Report";
  header.appendChild(headerTitle);

  // Execution time
  const timeBadge = document.createElement("span");
  timeBadge.className = "text-sm text-muted";
  timeBadge.textContent = `${result.executionTimeMs}ms`;
  header.appendChild(timeBadge);

  section.appendChild(header);

  // Summary bar
  const passed = tests.filter((t) => t.status === "pass").length;
  const failed = tests.filter((t) => t.status === "fail").length;
  const skipped = tests.filter((t) => t.status === "skip").length;

  const summaryBar = document.createElement("div");
  summaryBar.style.cssText = SUMMARY_BAR_STYLE;

  const summaryItems: [number, string, string][] = [
    [passed, "passed", "var(--success)"],
    [failed, "failed", "var(--error)"],
    [skipped, "skipped", "var(--warning)"],
  ];

  for (const [count, label, color] of summaryItems) {
    const item = document.createElement("div");
    item.style.cssText = SUMMARY_ITEM_STYLE;

    const countEl = document.createElement("span");
    countEl.style.color = color;
    countEl.textContent = String(count);

    const labelEl = document.createElement("span");
    labelEl.style.color = "var(--text-secondary)";
    labelEl.style.fontWeight = "400";
    labelEl.textContent = label;

    item.appendChild(countEl);
    item.appendChild(labelEl);
    summaryBar.appendChild(item);
  }

  // Total
  const totalItem = document.createElement("div");
  totalItem.style.cssText = SUMMARY_ITEM_STYLE;
  totalItem.style.marginLeft = "auto";

  const totalCount = document.createElement("span");
  totalCount.style.color = "var(--text-primary)";
  totalCount.textContent = String(tests.length);

  const totalLabel = document.createElement("span");
  totalLabel.style.color = "var(--text-secondary)";
  totalLabel.style.fontWeight = "400";
  totalLabel.textContent = "total";

  totalItem.appendChild(totalCount);
  totalItem.appendChild(totalLabel);
  summaryBar.appendChild(totalItem);

  section.appendChild(summaryBar);

  // Test rows
  const list = document.createElement("div");
  list.style.cssText = `
    background: var(--bg-secondary);
    border: 1px solid var(--border);
    border-radius: 8px;
    overflow: hidden;
  `;

  for (const test of tests) {
    list.appendChild(buildTestRow(test));
  }

  section.appendChild(list);
  container.appendChild(section);
}

function buildTestRow(test: TestCase): HTMLElement {
  const cfg = STATUS_CONFIG[test.status] || STATUS_CONFIG.skip;

  const row = document.createElement("div");
  row.style.cssText = TEST_ROW_STYLE;

  // Status icon
  const icon = document.createElement("span");
  icon.style.cssText = STATUS_ICON_BASE;
  icon.style.background = cfg.bg;
  icon.style.color = cfg.color;
  icon.textContent = cfg.icon;
  row.appendChild(icon);

  // Test name
  const name = document.createElement("span");
  name.style.cssText = "flex: 1; font-size: 13px; color: var(--text-primary);";
  name.textContent = test.name;
  row.appendChild(name);

  // Duration
  if (test.duration_ms != null) {
    const duration = document.createElement("span");
    duration.className = "text-sm text-muted";
    duration.style.cssText = "min-width: 60px; text-align: right;";
    duration.textContent = `${test.duration_ms}ms`;
    row.appendChild(duration);
  }

  // Error message (for failures)
  if (test.error && test.status === "fail") {
    const errorWrap = document.createElement("div");
    errorWrap.style.cssText = `
      width: 100%;
      margin-top: 6px;
      padding: 8px 12px;
      background: color-mix(in srgb, var(--error) 10%, transparent);
      border-radius: 4px;
      font-size: 12px;
      color: var(--error);
      font-family: var(--font-mono, monospace);
      white-space: pre-wrap;
      word-break: break-word;
    `;
    errorWrap.textContent = test.error;

    // Allow error to span full width
    row.style.flexWrap = "wrap";
    row.appendChild(errorWrap);
  }

  return row;
}
