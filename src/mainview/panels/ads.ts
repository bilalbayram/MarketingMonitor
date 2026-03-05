import type { CommandRequest, CommandResult, CommandRoute } from "../../shared/types";
import { getRoutesForGroup, getRoute } from "../../shared/commands";
import { renderCommandForm } from "../components/command-form";
import { renderResult } from "../components/result-panel";
import { renderDataTable } from "../components/data-table";
import { getData } from "../components/result-normalizers";

export type PanelExecuteFn = (request: CommandRequest) => Promise<CommandResult>;

// ── Tab definitions ──────────────────────────────────────

const TABS = [
  { id: "list", label: "List", routeId: "ad.list" },
  { id: "create", label: "Create", routeId: "ad.create" },
  { id: "update", label: "Update", routeId: "ad.update" },
  { id: "pause", label: "Pause", routeId: "ad.pause" },
  { id: "resume", label: "Resume", routeId: "ad.resume" },
  { id: "clone", label: "Clone", routeId: "ad.clone" },
] as const;

type TabId = (typeof TABS)[number]["id"];

// ── Main render ──────────────────────────────────────────

export function renderAdsPanel(
  container: HTMLElement,
  executeFn: PanelExecuteFn
): void {
  let activeTab: TabId = "list";
  let clonePrefillId: string | null = null;

  // Root structure
  const panel = document.createElement("div");
  panel.className = "panel";

  const title = document.createElement("h2");
  title.className = "panel-title";
  title.textContent = "Ads";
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
    for (const tab of TABS) {
      const btn = document.createElement("button");
      btn.className = `subcmd-tab${activeTab === tab.id ? " active" : ""}`;
      btn.textContent = tab.label;
      btn.addEventListener("click", () => {
        if (activeTab === tab.id) return;
        activeTab = tab.id;
        clonePrefillId = null;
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

    const accountInput = createInput("Account ID", "act_123456789");
    const campaignInput = createInput("Campaign ID", "Campaign ID filter");
    const adsetInput = createInput("Ad Set ID", "Ad Set ID filter");
    const statusSelect = createSelect("Status", [
      { value: "", label: "All" },
      { value: "ACTIVE", label: "Active" },
      { value: "PAUSED", label: "Paused" },
      { value: "DELETED", label: "Deleted" },
      { value: "ARCHIVED", label: "Archived" },
    ]);
    const nameInput = createInput("Name filter", "Filter by name...");

    const fetchBtn = document.createElement("button");
    fetchBtn.className = "btn btn-primary";
    fetchBtn.textContent = "Fetch";

    filterBar.appendChild(labeled("Account ID", accountInput));
    filterBar.appendChild(labeled("Campaign ID", campaignInput));
    filterBar.appendChild(labeled("Ad Set ID", adsetInput));
    filterBar.appendChild(labeled("Status", statusSelect));
    filterBar.appendChild(labeled("Name", nameInput));
    filterBar.appendChild(fetchBtn);

    contentArea.appendChild(filterBar);

    // Table container
    const tableContainer = document.createElement("div");
    tableContainer.className = "mt-md";
    contentArea.appendChild(tableContainer);

    // Fetch handler
    async function doFetch(): Promise<void> {
      const flags: Record<string, string | boolean | number> = {};
      const acct = accountInput.value.trim();
      if (acct) flags["account-id"] = acct;
      const campaign = campaignInput.value.trim();
      if (campaign) flags["campaign-id"] = campaign;
      const adset = adsetInput.value.trim();
      if (adset) flags["adset-id"] = adset;
      const status = statusSelect.value;
      if (status) flags["effective-status"] = status;
      const name = nameInput.value.trim();
      if (name) flags["name"] = name;

      fetchBtn.disabled = true;
      fetchBtn.textContent = "Fetching...";

      try {
        const result = await executeFn({
          commandPath: ["ad", "list"],
          flags: Object.keys(flags).length > 0 ? flags : undefined,
        });

        renderListResult(tableContainer, result, acct);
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
    result: CommandResult,
    accountId: string
  ): void {
    const data = getData(result);
    const rows: any[] = Array.isArray(data) ? data : data ? [data] : [];

    if (rows.length === 0) {
      tableContainer.innerHTML = `<div class="text-muted mt-sm">No ads found.</div>`;
      return;
    }

    // Build a custom table with action column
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
    const priority = ["id", "name", "status", "effective_status", "adset_id", "campaign_id", "created_time"];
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
        if (col === "status" || col === "effective_status") {
          const status = String(val ?? "").toUpperCase();
          const cls = statusClass(status);
          td.innerHTML = `<span class="cell-status ${cls}">${val ?? ""}</span>`;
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

      const effectiveStatus = String(
        row.effective_status ?? row.status ?? ""
      ).toUpperCase();

      if (effectiveStatus === "ACTIVE") {
        actionTd.appendChild(
          actionButton("Pause", "btn-secondary", async () => {
            await executeFn({
              commandPath: ["ad", "pause"],
              flags: { "ad-id": String(row.id) },
            });
            // Refresh the list by clicking Fetch
            const fetchBtn = contentArea.querySelector(".btn-primary") as HTMLButtonElement | null;
            fetchBtn?.click();
          })
        );
      } else if (effectiveStatus === "PAUSED") {
        actionTd.appendChild(
          actionButton("Resume", "btn-secondary", async () => {
            await executeFn({
              commandPath: ["ad", "resume"],
              flags: { "ad-id": String(row.id) },
            });
            const fetchBtn = contentArea.querySelector(".btn-primary") as HTMLButtonElement | null;
            fetchBtn?.click();
          })
        );
      }

      actionTd.appendChild(
        actionButton("Clone", "btn-secondary", () => {
          clonePrefillId = String(row.id);
          activeTab = "clone";
          renderTabs();
          renderContent();
        })
      );

      tr.appendChild(actionTd);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrapper.appendChild(table);

    tableContainer.innerHTML = "";
    tableContainer.appendChild(wrapper);
  }

  // ── Mutation tabs ────────────────────────────────────

  function renderMutationTab(tabId: TabId): void {
    const tabDef = TABS.find((t) => t.id === tabId);
    if (!tabDef) return;

    const route = getRoute(tabDef.routeId);
    if (!route) {
      contentArea.innerHTML = `<div class="text-muted">Route "${tabDef.routeId}" not found.</div>`;
      return;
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

    // Pre-fill clone source-ad-id if navigated from list
    if (tabId === "clone" && clonePrefillId) {
      requestAnimationFrame(() => {
        const input = document.getElementById("field-source-ad-id") as HTMLInputElement | null;
        if (input) {
          input.value = clonePrefillId!;
          clonePrefillId = null;
        }
      });
    }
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

  function statusClass(status: string): string {
    const map: Record<string, string> = {
      ACTIVE: "active",
      PAUSED: "paused",
      DELETED: "deleted",
      ARCHIVED: "deleted",
    };
    return map[status] || "";
  }

  // ── Init ─────────────────────────────────────────────
  renderTabs();
  renderContent();
}
