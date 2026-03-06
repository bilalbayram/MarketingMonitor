import type { CommandRequest, CommandResult } from "../../shared/types";
import { renderDataTable } from "../components/data-table";
import { renderResult } from "../components/result-panel";
import { getCollectionRows, getData, parseEnvelopeLines } from "../components/result-normalizers";
import { getSelectedAdAccountId } from "../state/account-context";
import { toNumericAccountId } from "../lib/meta-ids";

export type PanelExecuteFn = (request: CommandRequest) => Promise<CommandResult>;
export type ExportFn = (data: string, format: string, name: string) => Promise<void>;

// ── Date preset mapping ───────────────────────────────────

const DATE_PRESETS: { label: string; value: string }[] = [
  { label: "Today", value: "today" },
  { label: "Yesterday", value: "yesterday" },
  { label: "Last 7 Days", value: "last_7d" },
  { label: "Last 14 Days", value: "last_14d" },
  { label: "Last 30 Days", value: "last_30d" },
  { label: "This Month", value: "this_month" },
  { label: "Last Month", value: "last_month" },
  { label: "Maximum", value: "maximum" },
];

const LEVELS: { label: string; value: string }[] = [
  { label: "Account", value: "account" },
  { label: "Campaign", value: "campaign" },
  { label: "Ad Set", value: "adset" },
  { label: "Ad", value: "ad" },
];

const METRIC_PACKS: { label: string; value: string }[] = [
  { label: "Basic", value: "basic" },
  { label: "Quality", value: "quality" },
];

// ── Main render ───────────────────────────────────────────

export function renderInsightsPanel(
  container: HTMLElement,
  executeFn: PanelExecuteFn,
  exportFn?: ExportFn,
): void {
  let activeTab: "accounts" | "query" = "accounts";
  let selectedAccountId = "";
  let lastResultData: any[] | null = null;

  function render() {
    container.innerHTML = "";

    const panel = el("div", "panel");

    // Title
    const title = el("h2", "panel-title");
    title.textContent = "Insights";
    panel.appendChild(title);

    // Tabs
    const tabs = el("div", "subcmd-tabs");
    const accountsTab = el("button", `subcmd-tab${activeTab === "accounts" ? " active" : ""}`);
    accountsTab.textContent = "Accounts";
    accountsTab.addEventListener("click", () => { activeTab = "accounts"; render(); });

    const queryTab = el("button", `subcmd-tab${activeTab === "query" ? " active" : ""}`);
    queryTab.textContent = "Run Query";
    queryTab.addEventListener("click", () => { activeTab = "query"; render(); });

    tabs.appendChild(accountsTab);
    tabs.appendChild(queryTab);
    panel.appendChild(tabs);

    // Content
    if (activeTab === "accounts") {
      panel.appendChild(renderAccountsTab());
    } else {
      panel.appendChild(renderQueryTab());
    }

    container.appendChild(panel);
  }

  // ── Accounts Tab ──────────────────────────────────────

  function renderAccountsTab(): HTMLElement {
    const section = el("div", "mt-md");

    const actions = el("div", "form-actions");
    const discoverBtn = el("button", "btn btn-primary") as HTMLButtonElement;
    discoverBtn.textContent = "Discover Accounts";
    actions.appendChild(discoverBtn);
    section.appendChild(actions);

    const resultsArea = el("div", "mt-md");
    section.appendChild(resultsArea);

    discoverBtn.addEventListener("click", async () => {
      discoverBtn.disabled = true;
      discoverBtn.textContent = "Discovering...";

      try {
        const result = await executeFn({
          commandPath: ["insights", "accounts", "list"],
          globalFlags: { output: "json" },
        });

        const data = getData(result);
        const accounts: any[] = Array.isArray(data) ? data : data ? [data] : [];

        resultsArea.innerHTML = "";

        if (accounts.length === 0) {
          const empty = el("div", "text-muted text-sm");
          empty.textContent = "No accounts found.";
          resultsArea.appendChild(empty);
          return;
        }

        for (const acct of accounts) {
          resultsArea.appendChild(renderAccountCard(acct));
        }
      } catch (err: any) {
        resultsArea.innerHTML = "";
        const errEl = el("div", "text-sm");
        errEl.style.color = "var(--error)";
        errEl.textContent = `Error: ${err.message || String(err)}`;
        resultsArea.appendChild(errEl);
      } finally {
        discoverBtn.disabled = false;
        discoverBtn.textContent = "Discover Accounts";
      }
    });

    return section;
  }

  function renderAccountCard(acct: any): HTMLElement {
    const card = document.createElement("div");
    card.style.cssText = [
      "padding: 12px 16px",
      "margin-bottom: 8px",
      "border-radius: 6px",
      `background: var(--bg-tertiary)`,
      `border: 1px solid var(--border)`,
      "cursor: pointer",
      "transition: border-color 0.15s",
    ].join(";");

    card.addEventListener("mouseenter", () => { card.style.borderColor = "var(--accent)"; });
    card.addEventListener("mouseleave", () => { card.style.borderColor = "var(--border)"; });

    const name = el("div");
    name.style.cssText = `font-weight: 600; color: var(--text-primary); margin-bottom: 4px;`;
    name.textContent = acct.name || "Unnamed Account";

    const id = el("div");
    id.style.cssText = `font-size: 12px; color: var(--text-secondary); font-family: monospace;`;
    id.textContent = `ID: ${acct.account_id || acct.id || "N/A"}`;

    const meta = el("div");
    meta.style.cssText = `font-size: 12px; color: var(--text-secondary); margin-top: 4px;`;
    const parts: string[] = [];
    if (acct.currency) parts.push(acct.currency);
    if (acct.timezone_name) parts.push(acct.timezone_name);
    meta.textContent = parts.join(" \u00B7 ");

    card.appendChild(name);
    card.appendChild(id);
    if (parts.length) card.appendChild(meta);

    card.addEventListener("click", () => {
      selectedAccountId = acct.account_id || acct.id || "";
      activeTab = "query";
      render();
    });

    return card;
  }

  // ── Query Tab ─────────────────────────────────────────

  function renderQueryTab(): HTMLElement {
    const section = el("div", "mt-md");

    // Account ID (pre-filled from global context)
    const ctxAccountId = getSelectedAdAccountId();
    const accountIdInput = inputRow(section, "Account ID", "text", "2263372117253305", ctxAccountId || selectedAccountId);

    // Level
    const levelSelect = selectRow(section, "Level", LEVELS);

    // Date Preset
    const dateSelect = selectRow(section, "Date Preset", DATE_PRESETS);

    // Metric Pack
    const metricPackSelect = selectRow(section, "Metric Pack", METRIC_PACKS);

    // Breakdowns
    const breakdownsInput = inputRow(section, "Breakdowns", "text", "age,gender");

    // Attribution
    const attributionInput = inputRow(section, "Attribution", "text", "");

    // Limit
    const limitInput = inputRow(section, "Limit", "number", "");

    // Async mode
    const asyncRow = el("div", "form-row");
    const asyncCheckboxRow = el("div", "form-checkbox-row");
    const asyncCheckbox = document.createElement("input") as HTMLInputElement;
    asyncCheckbox.type = "checkbox";
    asyncCheckbox.className = "form-checkbox";
    asyncCheckbox.id = "insights-async";
    const asyncLabel = el("label", "form-checkbox-label") as HTMLLabelElement;
    asyncLabel.htmlFor = "insights-async";
    asyncLabel.textContent = "Async mode";
    asyncCheckboxRow.appendChild(asyncCheckbox);
    asyncCheckboxRow.appendChild(asyncLabel);
    asyncRow.appendChild(asyncCheckboxRow);
    section.appendChild(asyncRow);

    // Profile
    // Actions
    const actions = el("div", "form-actions mt-md");
    const executeBtn = el("button", "btn btn-primary") as HTMLButtonElement;
    executeBtn.textContent = "Execute";
    actions.appendChild(executeBtn);

    const exportBtn = el("button", "btn btn-secondary");
    exportBtn.textContent = "Export";
    exportBtn.style.display = "none";
    actions.appendChild(exportBtn);

    section.appendChild(actions);

    // Results area
    const resultsArea = el("div", "mt-md");
    section.appendChild(resultsArea);

    // Execute handler
    executeBtn.addEventListener("click", async () => {
      const accountId = toNumericAccountId(accountIdInput.value.trim());
      if (!accountId) {
        resultsArea.innerHTML = "";
        const warn = el("div", "text-sm");
        warn.style.color = "var(--warning)";
        warn.textContent = "Account ID is required.";
        resultsArea.appendChild(warn);
        return;
      }

      executeBtn.disabled = true;
      executeBtn.textContent = "Running...";
      exportBtn.style.display = "none";
      lastResultData = null;

      const flags: Record<string, string | boolean | number> = {
        "account-id": accountId,
        level: levelSelect.value,
        "date-preset": dateSelect.value,
      };
      accountIdInput.value = accountId;
      flags["metric-pack"] = metricPackSelect.value;

      const bd = breakdownsInput.value.trim();
      if (bd) flags["breakdowns"] = bd;

      const attr = attributionInput.value.trim();
      if (attr) flags["attribution"] = attr;

      const lim = limitInput.value.trim();
      if (lim) flags["limit"] = parseInt(lim, 10);

      if (asyncCheckbox.checked) flags["async"] = true;

      const globalFlags: CommandRequest["globalFlags"] = { output: "json" };

      try {
        const result = await executeFn({
          commandPath: ["insights", "run"],
          flags,
          globalFlags,
        });

        resultsArea.innerHTML = "";

        const rows = normalizeInsightsRows(result);
        lastResultData = rows;

        if (rows.length > 0) {
          renderInsightsResults(resultsArea, rows, {
            accountId,
            level: levelSelect.options[levelSelect.selectedIndex]?.text || levelSelect.value,
            datePreset: dateSelect.options[dateSelect.selectedIndex]?.text || dateSelect.value,
          });
          if (exportFn) exportBtn.style.display = "";
        } else {
          renderResult(resultsArea, result);
        }
      } catch (err: any) {
        resultsArea.innerHTML = "";
        const errEl = el("div", "text-sm");
        errEl.style.color = "var(--error)";
        errEl.textContent = `Error: ${err.message || String(err)}`;
        resultsArea.appendChild(errEl);
      } finally {
        executeBtn.disabled = false;
        executeBtn.textContent = "Execute";
      }
    });

    // Export handler
    exportBtn.addEventListener("click", async () => {
      if (!lastResultData || lastResultData.length === 0 || !exportFn) return;
      const csv = toCsv(lastResultData);
      await exportFn(csv, "csv", "insights-export");
    });

    return section;
  }

  // ── Helpers ───────────────────────────────────────────

  function el(tag: string, className?: string): HTMLElement {
    const e = document.createElement(tag);
    if (className) e.className = className;
    return e;
  }

  function inputRow(
    parent: HTMLElement,
    label: string,
    type: string,
    placeholder: string,
    value?: string,
  ): HTMLInputElement {
    const row = el("div", "form-row");
    const lbl = el("label", "form-label");
    lbl.textContent = label;
    const input = document.createElement("input") as HTMLInputElement;
    input.type = type;
    input.className = "form-input";
    if (placeholder) input.placeholder = placeholder;
    if (value) input.value = value;
    row.appendChild(lbl);
    row.appendChild(input);
    parent.appendChild(row);
    return input;
  }

  function selectRow(
    parent: HTMLElement,
    label: string,
    options: { label: string; value: string }[],
  ): HTMLSelectElement {
    const row = el("div", "form-row");
    const lbl = el("label", "form-label");
    lbl.textContent = label;
    const select = document.createElement("select") as HTMLSelectElement;
    select.className = "form-select";
    for (const opt of options) {
      const o = document.createElement("option");
      o.value = opt.value;
      o.textContent = opt.label;
      select.appendChild(o);
    }
    row.appendChild(lbl);
    row.appendChild(select);
    parent.appendChild(row);
    return select;
  }

  function normalizeInsightsRows(result: CommandResult): any[] {
    const rows = getCollectionRows(result, ["data"]);
    if (rows.length > 0 && rows.every((row) => row && typeof row === "object")) {
      return rows;
    }

    return parseEnvelopeLines(result.rawOutput)
      .filter((env) => env.success && env.data && typeof env.data === "object")
      .map((env) => env.data);
  }

  function renderInsightsResults(
    parent: HTMLElement,
    rows: any[],
    meta: { accountId: string; level: string; datePreset: string }
  ): void {
    const section = el("div");

    const summaryBar = el("div");
    summaryBar.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-bottom:16px;";
    summaryBar.appendChild(summaryCard("Rows", rows.length.toString()));
    summaryBar.appendChild(summaryCard("Account", meta.accountId));
    summaryBar.appendChild(summaryCard("Level", meta.level));
    summaryBar.appendChild(summaryCard("Range", summarizeDateRange(rows) || meta.datePreset));

    const spend = sumMetric(rows, "spend");
    if (spend !== null) {
      summaryBar.appendChild(summaryCard("Spend", spend.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })));
    }

    const impressions = sumMetric(rows, "impressions");
    if (impressions !== null) {
      summaryBar.appendChild(summaryCard("Impressions", impressions.toLocaleString()));
    }

    section.appendChild(summaryBar);

    const tableContainer = el("div");
    renderDataTable(tableContainer, rows);
    section.appendChild(tableContainer);

    parent.appendChild(section);
  }

  function summaryCard(label: string, value: string): HTMLElement {
    const card = el("div");
    card.style.cssText = "padding:12px 14px;border:1px solid var(--border-subtle);border-radius:12px;background:var(--bg-tertiary);";

    const valueEl = el("div");
    valueEl.style.cssText = "font-size:20px;font-weight:700;color:var(--text-primary);";
    valueEl.textContent = value;

    const labelEl = el("div");
    labelEl.style.cssText = "margin-top:4px;font-size:12px;color:var(--text-secondary);";
    labelEl.textContent = label;

    card.appendChild(valueEl);
    card.appendChild(labelEl);
    return card;
  }

  function summarizeDateRange(rows: any[]): string | null {
    const starts = rows.map((row) => row.date_start).filter(Boolean);
    const stops = rows.map((row) => row.date_stop).filter(Boolean);
    if (starts.length === 0 || stops.length === 0) return null;

    const start = starts.reduce((current, value) => String(value) < current ? String(value) : current, String(starts[0]));
    const stop = stops.reduce((current, value) => String(value) > current ? String(value) : current, String(stops[0]));
    return `${start} to ${stop}`;
  }

  function sumMetric(rows: any[], key: string): number | null {
    const values = rows
      .map((row) => {
        const raw = row[key];
        if (raw == null || raw === "") return null;
        const parsed = Number(raw);
        return Number.isFinite(parsed) ? parsed : null;
      })
      .filter((value): value is number => value !== null);

    if (values.length === 0) return null;
    return values.reduce((sum, value) => sum + value, 0);
  }

  render();
}

// ── CSV conversion ────────────────────────────────────────

function toCsv(data: any[]): string {
  if (data.length === 0) return "";

  const colSet = new Set<string>();
  for (const row of data) {
    if (typeof row === "object" && row !== null) {
      for (const key of Object.keys(row)) colSet.add(key);
    }
  }
  const columns = Array.from(colSet);

  const escape = (val: any): string => {
    if (val === null || val === undefined) return "";
    const str = typeof val === "object" ? JSON.stringify(val) : String(val);
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines: string[] = [columns.map(escape).join(",")];
  for (const row of data) {
    lines.push(columns.map((col) => escape(row[col])).join(","));
  }
  return lines.join("\n");
}
