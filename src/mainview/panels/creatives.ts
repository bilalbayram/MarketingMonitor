import type { CommandRequest, CommandResult, CommandRoute } from "../../shared/types";
import { getRoute } from "../../shared/commands";
import { renderCommandForm } from "../components/command-form";
import { renderResult } from "../components/result-panel";
import { renderDataTable } from "../components/data-table";
import { getCollectionRows } from "../components/result-normalizers";
import { getSelectedAdAccountId, isPowerUserMode } from "../state/account-context";
import { toGraphAccountId } from "../lib/meta-ids";

export type PanelExecuteFn = (request: CommandRequest) => Promise<CommandResult>;

// ── Tab definitions ──────────────────────────────────────

const TABS = [
  { id: "list", label: "List", routeId: "api.get" },
  { id: "upload", label: "Upload Image", routeId: "creative.upload" },
  { id: "uploadVideo", label: "Upload Video", routeId: "creative.uploadVideo" },
  { id: "create", label: "Create Creative", routeId: "creative.create" },
] as const;

type TabId = (typeof TABS)[number]["id"];

// ── Main render ──────────────────────────────────────────

export function renderCreativesPanel(
  container: HTMLElement,
  executeFn: PanelExecuteFn
): void {
  const powerUser = isPowerUserMode();
  const visibleTabs = powerUser ? TABS : TABS.filter((tab) => tab.id === "list");
  let activeTab: TabId = "list";

  // Root structure
  const panel = document.createElement("div");
  panel.className = "panel";

  const title = document.createElement("h2");
  title.className = "panel-title";
  title.textContent = "Creatives";
  panel.appendChild(title);

  // Tabs bar
  const tabBar = document.createElement("div");
  tabBar.className = "subcmd-tabs";
  panel.appendChild(tabBar);

  // Content area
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
        renderTabs();
        renderContent();
      });
      tabBar.appendChild(btn);
    }
  }

  function renderContent(): void {
    contentArea.innerHTML = "";
    resultArea.innerHTML = "";

    switch (activeTab) {
      case "list":
        renderListTab();
        break;
      case "upload":
        renderUploadImageTab();
        break;
      case "uploadVideo":
        renderUploadVideoTab();
        break;
      case "create":
        renderCreateTab();
        break;
    }
  }

  // ── Upload Image tab ───────────────────────────────────

  function renderListTab(): void {
    const filterBar = document.createElement("div");
    filterBar.className = "form-row flex items-center gap-sm";
    filterBar.style.flexWrap = "wrap";
    filterBar.style.padding = "8px 0";

    const fetchBtn = document.createElement("button");
    fetchBtn.className = "btn btn-primary";
    fetchBtn.textContent = "Fetch Creatives";
    filterBar.appendChild(fetchBtn);
    contentArea.appendChild(filterBar);

    const tableContainer = document.createElement("div");
    tableContainer.className = "mt-md";
    contentArea.appendChild(tableContainer);

    fetchBtn.addEventListener("click", async () => {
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
          args: [`/${accountId}/adcreatives`],
          flags: {
            fields: "id,name,title,body,status,image_hash,thumbnail_url,object_type,object_story_spec,asset_feed_spec",
            "page-size": 100,
            "follow-next": true,
          },
        });

        renderCreativeListResult(tableContainer, result);
        renderResult(resultArea, result);
      } finally {
        fetchBtn.disabled = false;
        fetchBtn.textContent = "Fetch Creatives";
      }
    });
  }

  function renderUploadImageTab(): void {
    const form = document.createElement("div");
    form.className = "mt-md";

    const fileInput = createInput("File path", "/path/to/image.png");
    const nameInput = createInput("Name", "My Creative");

    form.appendChild(labeled("File Path", fileInput));
    form.appendChild(labeled("Name", nameInput));

    const helpText = document.createElement("div");
    helpText.className = "form-help text-muted text-sm mt-sm";
    helpText.textContent =
      "Enter or paste the full file path to the image you want to upload.";
    form.appendChild(helpText);

    // Actions
    const actions = document.createElement("div");
    actions.className = "form-actions mt-md";

    const executeBtn = document.createElement("button");
    executeBtn.className = "btn btn-primary";
    executeBtn.textContent = "Execute";
    actions.appendChild(executeBtn);
    form.appendChild(actions);

    contentArea.appendChild(form);

    executeBtn.addEventListener("click", async () => {
      const flags: Record<string, string | boolean | number> = {};
      const acct = getSelectedAdAccountId();
      if (acct) flags["account-id"] = acct;
      const file = fileInput.value.trim();
      if (file) flags["file"] = file;
      const name = nameInput.value.trim();
      if (name) flags["name"] = name;

      executeBtn.disabled = true;
      executeBtn.textContent = "Uploading...";

      try {
        const result = await executeFn({
          commandPath: ["creative", "upload"],
          flags: Object.keys(flags).length > 0 ? flags : undefined,
        });
        renderResult(resultArea, result);
      } catch (err) {
        resultArea.innerHTML = `<div class="result-section"><div class="text-muted">Execution failed: ${String(err)}</div></div>`;
      } finally {
        executeBtn.disabled = false;
        executeBtn.textContent = "Execute";
      }
    });
  }

  // ── Upload Video tab ───────────────────────────────────

  function renderUploadVideoTab(): void {
    const form = document.createElement("div");
    form.className = "mt-md";

    const fileInput = createInput("File path", "/path/to/video.mp4");
    const nameInput = createInput("Name", "My Video Creative");
    const timeoutInput = createInput("Timeout", "10m");
    const pollIntervalInput = createInput("Poll Interval", "5s");

    form.appendChild(labeled("File Path", fileInput));
    form.appendChild(labeled("Name", nameInput));

    // Wait for Ready checkbox
    const checkboxRow = document.createElement("div");
    checkboxRow.className = "form-checkbox-row mt-sm";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "form-checkbox";
    checkbox.id = "field-wait-for-ready";

    const checkboxLabel = document.createElement("label");
    checkboxLabel.className = "form-checkbox-label";
    checkboxLabel.htmlFor = "field-wait-for-ready";
    checkboxLabel.textContent = "Wait for Ready";

    checkboxRow.appendChild(checkbox);
    checkboxRow.appendChild(checkboxLabel);
    form.appendChild(checkboxRow);

    // Timeout & Poll Interval row
    const timeoutRow = document.createElement("div");
    timeoutRow.className = "form-row mt-sm";
    timeoutRow.style.display = "flex";
    timeoutRow.style.gap = "16px";
    timeoutRow.appendChild(labeled("Timeout", timeoutInput));
    timeoutRow.appendChild(labeled("Poll Interval", pollIntervalInput));
    form.appendChild(timeoutRow);

    // Note about long-running command
    const note = document.createElement("div");
    note.className = "form-help text-sm mt-sm";
    note.style.display = "none";
    note.style.color = "var(--warning)";
    note.textContent =
      'Note: This command may take several minutes when "Wait for Ready" is checked.';
    form.appendChild(note);

    // Toggle note visibility based on checkbox
    checkbox.addEventListener("change", () => {
      note.style.display = checkbox.checked ? "block" : "none";
    });

    // Actions
    const actions = document.createElement("div");
    actions.className = "form-actions mt-md";

    const executeBtn = document.createElement("button");
    executeBtn.className = "btn btn-primary";
    executeBtn.textContent = "Execute";
    actions.appendChild(executeBtn);
    form.appendChild(actions);

    contentArea.appendChild(form);

    executeBtn.addEventListener("click", async () => {
      const flags: Record<string, string | boolean | number> = {};
      const acct = getSelectedAdAccountId();
      if (acct) flags["account-id"] = acct;
      const file = fileInput.value.trim();
      if (file) flags["file"] = file;
      const name = nameInput.value.trim();
      if (name) flags["name"] = name;
      if (checkbox.checked) {
        flags["wait-ready"] = true;
        const timeout = timeoutInput.value.trim();
        if (timeout) flags["timeout"] = timeout;
        const pollInterval = pollIntervalInput.value.trim();
        if (pollInterval) flags["poll-interval"] = pollInterval;
      }

      executeBtn.disabled = true;
      executeBtn.textContent = "Uploading...";

      try {
        const result = await executeFn({
          commandPath: ["creative", "upload-video"],
          flags: Object.keys(flags).length > 0 ? flags : undefined,
        });
        renderResult(resultArea, result);
      } catch (err) {
        resultArea.innerHTML = `<div class="result-section"><div class="text-muted">Execution failed: ${String(err)}</div></div>`;
      } finally {
        executeBtn.disabled = false;
        executeBtn.textContent = "Execute";
      }
    });
  }

  // ── Create Creative tab ────────────────────────────────

  function renderCreateTab(): void {
    const route = getRoute("creative.create");
    if (!route) {
      contentArea.innerHTML = `<div class="text-muted">Route "creative.create" not found.</div>`;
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
  }

  // ── Helpers ──────────────────────────────────────────

  function createInput(
    ariaLabel: string,
    placeholder: string
  ): HTMLInputElement {
    const input = document.createElement("input");
    input.className = "form-input";
    input.type = "text";
    input.placeholder = placeholder;
    input.setAttribute("aria-label", ariaLabel);
    return input;
  }

  function labeled(text: string, control: HTMLElement): HTMLElement {
    const wrapper = document.createElement("div");
    wrapper.className = "form-row";
    const label = document.createElement("label");
    label.className = "form-label";
    label.textContent = text;
    wrapper.appendChild(label);
    wrapper.appendChild(control);
    return wrapper;
  }

  function renderCreativeListResult(
    tableContainer: HTMLElement,
    result: CommandResult
  ): void {
    const rows = getCollectionRows(result, ["data"]);

    if (rows.length === 0) {
      tableContainer.innerHTML = `<div class="text-muted mt-sm">No creatives found.</div>`;
      return;
    }

    renderDataTable(tableContainer, rows);
  }

  // ── Init ─────────────────────────────────────────────
  renderTabs();
  renderContent();
}
