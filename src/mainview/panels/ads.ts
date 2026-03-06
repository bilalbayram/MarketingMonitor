import type { CommandRequest, CommandResult } from "../../shared/types";
import { getRoute } from "../../shared/commands";
import { renderCommandForm } from "../components/command-form";
import { renderResult } from "../components/result-panel";
import { getCollectionRows } from "../components/result-normalizers";
import { getSelectedAdAccountId, isPowerUserMode } from "../state/account-context";
import { toGraphAccountId } from "../lib/meta-ids";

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
  const powerUser = isPowerUserMode();
  const visibleTabs = powerUser ? TABS : TABS.filter((tab) => tab.id === "list");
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
    for (const tab of visibleTabs) {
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

    const campaignSelect = createSelect("Campaign", [
      { value: "", label: "All active campaigns" },
    ]);
    campaignSelect.disabled = true;
    const adsetSelect = createSelect("Ad Set", [
      { value: "", label: "All active ad sets" },
    ]);
    adsetSelect.disabled = true;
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

    filterBar.appendChild(labeled("Campaign", campaignSelect));
    filterBar.appendChild(labeled("Ad Set", adsetSelect));
    filterBar.appendChild(labeled("Status", statusSelect));
    filterBar.appendChild(labeled("Name", nameInput));
    filterBar.appendChild(fetchBtn);

    contentArea.appendChild(filterBar);

    // Table container
    const tableContainer = document.createElement("div");
    tableContainer.className = "mt-md";
    contentArea.appendChild(tableContainer);

    let activeAdsets: any[] = [];

    void populateCampaignOptions(campaignSelect);
    void populateAdsetOptions(campaignSelect, adsetSelect, (rows) => {
      activeAdsets = rows;
    });

    campaignSelect.addEventListener("change", () => {
      syncAdsetOptions(adsetSelect, activeAdsets, campaignSelect.value);
    });

    // Fetch handler
    async function doFetch(): Promise<void> {
      const status = statusSelect.value;
      const name = nameInput.value.trim();
      const campaign = campaignSelect.value;
      const adset = adsetSelect.value;
      const accountId = toGraphAccountId(getSelectedAdAccountId());

      if (!accountId) {
        tableContainer.innerHTML = `<div class="text-muted mt-sm">Select an ad account from the sidebar first.</div>`;
        return;
      }

      fetchBtn.disabled = true;
      fetchBtn.textContent = "Fetching...";

      try {
        const result = await executeFn({
          commandPath: ["api", "get"],
          args: [`/${accountId}/ads`],
          flags: {
            fields: "id,name,campaign_id,adset_id,effective_status,created_time",
            "page-size": 100,
            "follow-next": true,
          },
        });

        renderListResult(
          tableContainer,
          getCollectionRows(result, ["data"])
            .filter((row) => matchesCampaign(row, campaign))
            .filter((row) => matchesAdset(row, adset))
            .filter((row) => matchesStatus(row, status))
            .filter((row) => matchesName(row, name))
            .sort(sortByCreatedTimeDesc)
        );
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
    rows: any[]
  ): void {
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
    if (powerUser) {
      const actionTh = document.createElement("th");
      actionTh.textContent = "Actions";
      headerRow.appendChild(actionTh);
    }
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
      if (powerUser) {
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
      }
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

  async function populateCampaignOptions(select: HTMLSelectElement): Promise<void> {
    const accountId = toGraphAccountId(getSelectedAdAccountId());
    if (!accountId) {
      setSelectOptions(select, [{ value: "", label: "Select an ad account first" }]);
      select.disabled = true;
      return;
    }

    setSelectOptions(select, [{ value: "", label: "Loading active campaigns..." }]);
    select.disabled = true;

    try {
      const result = await executeFn({
        commandPath: ["api", "get"],
        args: [`/${accountId}/campaigns`],
        flags: {
          fields: "id,name,effective_status",
          "page-size": 100,
          "follow-next": true,
        },
      });

      const options = getCollectionRows(result, ["data"])
        .filter((row) => String(row.effective_status ?? "").toUpperCase() === "ACTIVE")
        .sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? "")))
        .map((row) => ({
          value: String(row.id),
          label: `${row.name || row.id} (${row.id})`,
        }));

      setSelectOptions(select, [
        { value: "", label: "All active campaigns" },
        ...options,
      ]);
      select.disabled = false;
    } catch {
      setSelectOptions(select, [{ value: "", label: "Unable to load campaigns" }]);
      select.disabled = true;
    }
  }

  async function populateAdsetOptions(
    campaignSelect: HTMLSelectElement,
    adsetSelect: HTMLSelectElement,
    onLoaded: (rows: any[]) => void
  ): Promise<void> {
    const accountId = toGraphAccountId(getSelectedAdAccountId());
    if (!accountId) {
      setSelectOptions(adsetSelect, [{ value: "", label: "Select an ad account first" }]);
      adsetSelect.disabled = true;
      return;
    }

    setSelectOptions(adsetSelect, [{ value: "", label: "Loading active ad sets..." }]);
    adsetSelect.disabled = true;

    try {
      const result = await executeFn({
        commandPath: ["api", "get"],
        args: [`/${accountId}/adsets`],
        flags: {
          fields: "id,name,campaign_id,effective_status",
          "page-size": 100,
          "follow-next": true,
        },
      });

      const rows = getCollectionRows(result, ["data"])
        .filter((row) => String(row.effective_status ?? "").toUpperCase() === "ACTIVE")
        .sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? "")));

      onLoaded(rows);
      syncAdsetOptions(adsetSelect, rows, campaignSelect.value);
      adsetSelect.disabled = false;
    } catch {
      setSelectOptions(adsetSelect, [{ value: "", label: "Unable to load ad sets" }]);
      adsetSelect.disabled = true;
    }
  }

  function syncAdsetOptions(
    select: HTMLSelectElement,
    rows: any[],
    campaignId: string
  ): void {
    const selected = select.value;
    const options = rows
      .filter((row) => matchesCampaign(row, campaignId))
      .map((row) => ({
        value: String(row.id),
        label: `${row.name || row.id} (${row.id})`,
      }));

    setSelectOptions(select, [
      { value: "", label: "All active ad sets" },
      ...options,
    ]);

    if (options.some((option) => option.value === selected)) {
      select.value = selected;
    }
  }

  function setSelectOptions(
    select: HTMLSelectElement,
    options: { value: string; label: string }[]
  ): void {
    select.innerHTML = "";
    for (const option of options) {
      const element = document.createElement("option");
      element.value = option.value;
      element.textContent = option.label;
      select.appendChild(element);
    }
  }

  function matchesCampaign(row: any, campaignId: string): boolean {
    return !campaignId || String(row.campaign_id ?? "") === campaignId;
  }

  function matchesAdset(row: any, adsetId: string): boolean {
    return !adsetId || String(row.adset_id ?? "") === adsetId;
  }

  function matchesStatus(row: any, selectedStatus: string): boolean {
    if (!selectedStatus) return true;
    const status = String(row.effective_status ?? row.status ?? "").toUpperCase();
    return selectedStatus === "PAUSED" ? status.includes("PAUSED") : status === selectedStatus;
  }

  function matchesName(row: any, filterText: string): boolean {
    if (!filterText) return true;
    return String(row.name ?? "").toLowerCase().includes(filterText.toLowerCase());
  }

  function sortByCreatedTimeDesc(a: any, b: any): number {
    const aTime = Date.parse(String(a.created_time ?? "")) || 0;
    const bTime = Date.parse(String(b.created_time ?? "")) || 0;
    return bTime - aTime;
  }

  // ── Init ─────────────────────────────────────────────
  renderTabs();
  renderContent();
}
