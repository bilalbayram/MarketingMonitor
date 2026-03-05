import type { CommandRequest, CommandResult } from "../../shared/types";
import { renderResult } from "../components/result-panel";

export type PanelExecuteFn = (request: CommandRequest) => Promise<CommandResult>;

// ── Tab definitions ──────────────────────────────────────

const TABS = [
  { id: "uploadItems", label: "Upload Items" },
  { id: "batchItems", label: "Batch Items" },
] as const;

type TabId = (typeof TABS)[number]["id"];

// ── Main render ──────────────────────────────────────────

export function renderCatalogsPanel(
  container: HTMLElement,
  executeFn: PanelExecuteFn
): void {
  let activeTab: TabId = "uploadItems";

  // Root structure
  const panel = document.createElement("div");
  panel.className = "panel";

  const title = document.createElement("h2");
  title.className = "panel-title";
  title.textContent = "Catalogs";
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
    for (const tab of TABS) {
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
      case "uploadItems":
        renderUploadItemsTab();
        break;
      case "batchItems":
        renderBatchItemsTab();
        break;
    }
  }

  // ── Upload Items tab ─────────────────────────────────

  function renderUploadItemsTab(): void {
    const form = document.createElement("div");
    form.className = "mt-md";

    const catalogIdInput = createInput("Catalog ID", "Catalog ID (required)");
    const itemTypeInput = createInput("Item Type", "PRODUCT_ITEM");
    const fileInput = createInput("File Path", "/path/to/items-file.csv");
    const jsonInput = createTextarea("JSON Body", '{"items": [...]}');
    const domainPolicySelect = createSelect("Domain Policy", [
      { value: "", label: "-- Select --" },
      { value: "STRICT", label: "Strict" },
      { value: "SKIP", label: "Skip" },
    ]);
    const profileInput = createInput("Profile", "default");

    form.appendChild(labeled("Catalog ID *", catalogIdInput));
    form.appendChild(labeled("Item Type", itemTypeInput));
    form.appendChild(labeled("File Path", fileInput));
    form.appendChild(labeled("JSON Body", jsonInput));
    form.appendChild(labeled("Domain Policy", domainPolicySelect));
    form.appendChild(labeled("Profile", profileInput));

    const helpText = document.createElement("div");
    helpText.className = "form-help text-muted text-sm mt-sm";
    helpText.textContent =
      "Upload items to a catalog. Provide items via a file path or inline JSON body.";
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
      const catalogId = catalogIdInput.value.trim();
      if (!catalogId) {
        catalogIdInput.style.borderColor = "var(--error)";
        catalogIdInput.focus();
        return;
      }
      catalogIdInput.style.borderColor = "";

      const flags: Record<string, string | boolean | number> = {};
      flags["catalog-id"] = catalogId;

      const itemType = itemTypeInput.value.trim();
      if (itemType) flags["item-type"] = itemType;
      const file = fileInput.value.trim();
      if (file) flags["file"] = file;
      const json = jsonInput.value.trim();
      if (json) flags["json"] = json;
      const domainPolicy = domainPolicySelect.value;
      if (domainPolicy) flags["domain-policy"] = domainPolicy;
      const profile = profileInput.value.trim();
      if (profile) flags["profile"] = profile;

      executeBtn.disabled = true;
      executeBtn.textContent = "Uploading...";

      try {
        const result = await executeFn({
          commandPath: ["catalog", "upload-items"],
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

  // ── Batch Items tab ──────────────────────────────────

  function renderBatchItemsTab(): void {
    const form = document.createElement("div");
    form.className = "mt-md";

    const catalogIdInput = createInput("Catalog ID", "Catalog ID (required)");
    const itemTypeInput = createInput("Item Type", "PRODUCT_ITEM");
    const fileInput = createInput("File Path", "/path/to/batch-file.csv");
    const jsonInput = createTextarea("JSON Body", '{"requests": [...]}');
    const domainPolicySelect = createSelect("Domain Policy", [
      { value: "", label: "-- Select --" },
      { value: "STRICT", label: "Strict" },
      { value: "SKIP", label: "Skip" },
    ]);
    const profileInput = createInput("Profile", "default");

    form.appendChild(labeled("Catalog ID *", catalogIdInput));
    form.appendChild(labeled("Item Type", itemTypeInput));
    form.appendChild(labeled("File Path", fileInput));
    form.appendChild(labeled("JSON Body", jsonInput));
    form.appendChild(labeled("Domain Policy", domainPolicySelect));
    form.appendChild(labeled("Profile", profileInput));

    const helpText = document.createElement("div");
    helpText.className = "form-help text-muted text-sm mt-sm";
    helpText.textContent =
      "Batch process catalog items. Provide items via a file path or inline JSON body.";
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
      const catalogId = catalogIdInput.value.trim();
      if (!catalogId) {
        catalogIdInput.style.borderColor = "var(--error)";
        catalogIdInput.focus();
        return;
      }
      catalogIdInput.style.borderColor = "";

      const flags: Record<string, string | boolean | number> = {};
      flags["catalog-id"] = catalogId;

      const itemType = itemTypeInput.value.trim();
      if (itemType) flags["item-type"] = itemType;
      const file = fileInput.value.trim();
      if (file) flags["file"] = file;
      const json = jsonInput.value.trim();
      if (json) flags["json"] = json;
      const domainPolicy = domainPolicySelect.value;
      if (domainPolicy) flags["domain-policy"] = domainPolicy;
      const profile = profileInput.value.trim();
      if (profile) flags["profile"] = profile;

      executeBtn.disabled = true;
      executeBtn.textContent = "Processing...";

      try {
        const result = await executeFn({
          commandPath: ["catalog", "batch-items"],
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

  function createTextarea(
    ariaLabel: string,
    placeholder: string
  ): HTMLTextAreaElement {
    const textarea = document.createElement("textarea");
    textarea.className = "form-textarea";
    textarea.placeholder = placeholder;
    textarea.rows = 5;
    textarea.setAttribute("aria-label", ariaLabel);
    return textarea;
  }

  function createSelect(
    ariaLabel: string,
    options: { value: string; label: string }[]
  ): HTMLSelectElement {
    const select = document.createElement("select");
    select.className = "form-select";
    select.setAttribute("aria-label", ariaLabel);
    for (const opt of options) {
      const option = document.createElement("option");
      option.value = opt.value;
      option.textContent = opt.label;
      select.appendChild(option);
    }
    return select;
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

  // ── Init ─────────────────────────────────────────────
  renderTabs();
  renderContent();
}
