import type { CommandRequest, CommandResult } from "../../shared/types";
import { getRoute } from "../../shared/commands";
import { renderCommandForm } from "../components/command-form";
import { renderResult } from "../components/result-panel";
import { getData } from "../components/result-normalizers";
import { getSelectedAdAccountId, isPowerUserMode } from "../state/account-context";

export type PanelExecuteFn = (request: CommandRequest) => Promise<CommandResult>;

// ── Tab definitions ──────────────────────────────────────

const TABS = [
  { id: "list", label: "List", routeId: "audience.list" },
  { id: "get", label: "Get", routeId: "audience.get" },
  { id: "create", label: "Create", routeId: "audience.create" },
  { id: "update", label: "Update", routeId: "audience.update" },
  { id: "delete", label: "Delete", routeId: "audience.delete" },
] as const;

type TabId = (typeof TABS)[number]["id"];

// ── Main render ──────────────────────────────────────────

export function renderAudiencesPanel(
  container: HTMLElement,
  executeFn: PanelExecuteFn
): void {
  const powerUser = isPowerUserMode();
  const visibleTabs = powerUser ? TABS : TABS.filter((tab) => tab.id === "list" || tab.id === "get");
  let activeTab: TabId = "list";
  let getPrefillId: string | null = null;

  // Root structure
  const panel = document.createElement("div");
  panel.className = "panel";

  const title = document.createElement("h2");
  title.className = "panel-title";
  title.textContent = "Audiences";
  panel.appendChild(title);

  // Tabs bar
  const tabBar = document.createElement("div");
  tabBar.className = "subcmd-tabs";
  panel.appendChild(tabBar);

  // Content area (filter bar + form area)
  const contentArea = document.createElement("div");
  panel.appendChild(contentArea);

  // Result area
  const resultArea = document.createElement("div");
  resultArea.className = "result-section";
  panel.appendChild(resultArea);

  container.innerHTML = "";
  container.appendChild(panel);

  // ── Tab rendering ────────────────────────────────────

  function renderTabs(): void {
    tabBar.innerHTML = "";
    for (const tab of visibleTabs) {
      const btn = document.createElement("button");
      btn.className = `subcmd-tab${activeTab === tab.id ? " active" : ""}`;
      btn.textContent = tab.label;
      btn.addEventListener("click", () => {
        if (activeTab === tab.id) return;
        activeTab = tab.id;
        getPrefillId = null;
        renderTabs();
        renderContent();
      });
      tabBar.appendChild(btn);
    }
  }

  function renderContent(): void {
    contentArea.innerHTML = "";
    resultArea.innerHTML = "";

    if (activeTab === "list") {
      renderListTab();
    } else if (activeTab === "get") {
      renderGetTab();
    } else {
      renderMutationTab(activeTab);
    }
  }

  // ── List tab ─────────────────────────────────────────

  function renderListTab(): void {
    // Filter bar
    const filterBar = document.createElement("div");
    filterBar.className = "form-row flex items-center gap-sm";
    filterBar.style.flexWrap = "wrap";
    filterBar.style.padding = "8px 0";

    const kindSelect = createSelect("Kind", [
      { value: "", label: "All" },
      { value: "CUSTOM", label: "Custom" },
      { value: "SAVED", label: "Saved" },
    ]);

    const fetchBtn = document.createElement("button");
    fetchBtn.className = "btn btn-primary";
    fetchBtn.textContent = "Fetch";

    filterBar.appendChild(labeled("Kind", kindSelect));
    filterBar.appendChild(fetchBtn);

    contentArea.appendChild(filterBar);

    // Table container
    const tableContainer = document.createElement("div");
    tableContainer.className = "mt-md";
    contentArea.appendChild(tableContainer);

    // Fetch handler
    async function doFetch(): Promise<void> {
      const flags: Record<string, string | boolean | number> = {};
      const acct = getSelectedAdAccountId();
      if (acct) flags["account-id"] = acct;
      const kind = kindSelect.value;
      if (kind) flags["kind"] = kind;

      fetchBtn.disabled = true;
      fetchBtn.textContent = "Fetching...";

      try {
        const result = await executeFn({
          commandPath: ["audience", "list"],
          flags: Object.keys(flags).length > 0 ? flags : undefined,
        });

        renderListResult(tableContainer, result);
        renderResult(resultArea, result);
      } finally {
        fetchBtn.disabled = false;
        fetchBtn.textContent = "Fetch";
      }
    }

    fetchBtn.addEventListener("click", doFetch);
  }

  function renderListResult(
    tableContainer: HTMLElement,
    result: CommandResult
  ): void {
    const payload = getData(result);
    const rows: any[] = Array.isArray(payload?.audiences)
      ? [...payload.audiences].sort(sortByUpdatedDesc)
      : Array.isArray(payload)
        ? payload
        : payload
          ? [payload]
          : [];

    if (rows.length === 0) {
      tableContainer.innerHTML = `<div class="text-muted mt-sm">No audiences found.</div>`;
      return;
    }

    const section = document.createElement("div");

    const summaryBar = document.createElement("div");
    summaryBar.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin:0 0 16px;";
    summaryBar.appendChild(summaryCard("Audiences", String(rows.length)));
    summaryBar.appendChild(summaryCard("Pages Fetched", String(payload?.paging?.pages_fetched ?? 1)));
    summaryBar.appendChild(summaryCard("Items Fetched", String(payload?.paging?.items_fetched ?? rows.length)));
    summaryBar.appendChild(summaryCard("Operation", String(payload?.operation ?? "list")));
    section.appendChild(summaryBar);

    const wrapper = document.createElement("div");
    wrapper.className = "data-table-wrapper";

    const table = document.createElement("table");
    table.className = "data-table";

    // Determine visible columns (prioritised subset + actions)
    const allCols = new Set<string>();
    for (const row of rows) {
      if (typeof row === "object" && row !== null) {
        for (const key of Object.keys(row)) allCols.add(key);
      }
    }
    const priority = ["id", "name", "subtype", "retention_days", "time_updated"];
    const columns = priority.filter((c) => allCols.has(c));
    for (const c of allCols) {
      if (!columns.includes(c)) columns.push(c);
    }

    // Header
    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    for (const col of columns) {
      const th = document.createElement("th");
      th.textContent = col;
      headerRow.appendChild(th);
    }
    const actionTh = document.createElement("th");
    actionTh.textContent = "Actions";
    headerRow.appendChild(actionTh);
    thead.appendChild(headerRow);
    table.appendChild(thead);

    // Body
    const tbody = document.createElement("tbody");
    for (const row of rows) {
      const tr = document.createElement("tr");

      for (const col of columns) {
        const td = document.createElement("td");
        const val = row[col];
        if (col === "time_updated") {
          td.textContent = formatUpdatedTime(val);
        } else if (typeof val === "object" && val !== null) {
          td.textContent = JSON.stringify(val);
          td.title = JSON.stringify(val, null, 2);
        } else {
          td.textContent = val == null ? "" : String(val);
        }
        tr.appendChild(td);
      }

      // Action buttons cell
      const actionTd = document.createElement("td");
      actionTd.className = "flex gap-sm";

      actionTd.appendChild(
        actionButton("View", "btn-secondary", () => {
          getPrefillId = String(row.id);
          activeTab = "get";
          renderTabs();
          renderContent();
        })
      );

      if (powerUser) {
        actionTd.appendChild(
          actionButton("Delete", "btn-danger", async () => {
            await executeFn({
              commandPath: ["audience", "delete"],
              flags: { "audience-id": String(row.id) },
            });
            const fetchBtn = contentArea.querySelector(".btn-primary") as HTMLButtonElement | null;
            fetchBtn?.click();
          })
        );
      }

      tr.appendChild(actionTd);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrapper.appendChild(table);

    tableContainer.innerHTML = "";
    section.appendChild(wrapper);
    tableContainer.appendChild(section);
  }

  // ── Get tab ────────────────────────────────────────────

  function renderGetTab(): void {
    const formRow = document.createElement("div");
    formRow.className = "form-row flex items-center gap-sm";
    formRow.style.padding = "8px 0";

    const audienceIdInput = createInput("Audience ID", "Enter audience ID...");
    if (getPrefillId) {
      audienceIdInput.value = getPrefillId;
      getPrefillId = null;
    }

    const executeBtn = document.createElement("button");
    executeBtn.className = "btn btn-primary";
    executeBtn.textContent = "Execute";

    formRow.appendChild(labeled("Audience ID", audienceIdInput));
    formRow.appendChild(executeBtn);

    contentArea.appendChild(formRow);

    async function doGet(): Promise<void> {
      const id = audienceIdInput.value.trim();
      if (!id) return;

      executeBtn.disabled = true;
      executeBtn.textContent = "Loading...";

      try {
        const result = await executeFn({
          commandPath: ["audience", "get"],
          flags: { "audience-id": id },
        });

        renderResult(resultArea, result);
      } finally {
        executeBtn.disabled = false;
        executeBtn.textContent = "Execute";
      }
    }

    executeBtn.addEventListener("click", doGet);
  }

  // ── Mutation tabs (Create, Update, Delete) ─────────────

  function renderMutationTab(tabId: TabId): void {
    const tabDef = TABS.find((t) => t.id === tabId);
    if (!tabDef) return;

    const route = getRoute(tabDef.routeId);
    if (!route) {
      contentArea.innerHTML = `<div class="text-muted">Route "${tabDef.routeId}" not found.</div>`;
      return;
    }

    // For the Create tab, add a Kind selector above the form
    if (tabId === "create") {
      const kindRow = document.createElement("div");
      kindRow.className = "form-row flex items-center gap-sm";
      kindRow.style.padding = "8px 0";

      const kindSelect = createSelect("Kind", [
        { value: "CUSTOM", label: "Custom" },
        { value: "SAVED", label: "Saved" },
      ]);

      kindRow.appendChild(labeled("Kind", kindSelect));
      contentArea.appendChild(kindRow);
    }

    const formContainer = document.createElement("div");
    contentArea.appendChild(formContainer);

    renderCommandForm(formContainer, route, async (request) => {
      try {
        const result = await executeFn(request);
        renderResult(resultArea, result);
      } catch (err) {
        resultArea.innerHTML = `<div class="result-section"><div class="text-muted">Execution failed: ${String(err)}</div></div>`;
      }
    });
  }

  // ── Helpers ──────────────────────────────────────────

  function createInput(ariaLabel: string, placeholder: string): HTMLInputElement {
    const input = document.createElement("input");
    input.className = "form-input";
    input.type = "text";
    input.placeholder = placeholder;
    input.setAttribute("aria-label", ariaLabel);
    return input;
  }

  function createSelect(
    ariaLabel: string,
    options: { value: string; label: string }[]
  ): HTMLSelectElement {
    const select = document.createElement("select");
    select.className = "form-select";
    select.setAttribute("aria-label", ariaLabel);
    for (const opt of options) {
      const el = document.createElement("option");
      el.value = opt.value;
      el.textContent = opt.label;
      select.appendChild(el);
    }
    return select;
  }

  function labeled(text: string, control: HTMLElement): HTMLElement {
    const wrapper = document.createElement("div");
    const label = document.createElement("label");
    label.className = "form-label";
    label.textContent = text;
    wrapper.appendChild(label);
    wrapper.appendChild(control);
    return wrapper;
  }

  function actionButton(
    text: string,
    cls: string,
    onClick: () => void | Promise<void>
  ): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.className = `btn btn-sm ${cls}`;
    btn.textContent = text;
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      btn.disabled = true;
      try {
        await onClick();
      } finally {
        btn.disabled = false;
      }
    });
    return btn;
  }

  function summaryCard(label: string, value: string): HTMLElement {
    const card = document.createElement("div");
    card.style.cssText = "padding:12px 14px;border:1px solid var(--border-subtle);border-radius:12px;background:var(--bg-tertiary);";

    const valueEl = document.createElement("div");
    valueEl.style.cssText = "font-size:20px;font-weight:700;color:var(--text-primary);";
    valueEl.textContent = value;

    const labelEl = document.createElement("div");
    labelEl.style.cssText = "margin-top:4px;font-size:12px;color:var(--text-secondary);";
    labelEl.textContent = label;

    card.appendChild(valueEl);
    card.appendChild(labelEl);
    return card;
  }

  function formatUpdatedTime(value: unknown): string {
    const timestamp = parseUpdatedTime(value);
    return timestamp ? timestamp.toLocaleString() : value == null ? "" : String(value);
  }

  function parseUpdatedTime(value: unknown): Date | null {
    if (typeof value === "number") {
      const millis = value > 1_000_000_000_000 ? value : value * 1000;
      const date = new Date(millis);
      return Number.isNaN(date.getTime()) ? null : date;
    }

    if (typeof value === "string" && value.trim()) {
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? null : date;
    }

    return null;
  }

  function sortByUpdatedDesc(a: any, b: any): number {
    const aTime = parseUpdatedTime(a.time_updated)?.getTime() ?? 0;
    const bTime = parseUpdatedTime(b.time_updated)?.getTime() ?? 0;
    return bTime - aTime;
  }

  // ── Init ─────────────────────────────────────────────
  renderTabs();
  renderContent();
}
