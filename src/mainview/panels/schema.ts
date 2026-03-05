import type { CommandRequest, CommandResult } from "../../shared/types";
import { renderResult } from "../components/result-panel";

export type PanelExecuteFn = (request: CommandRequest) => Promise<CommandResult>;

// ── Tab definitions ──────────────────────────────────────

const TABS = [
  { id: "schema.list", label: "List Packs" },
  { id: "schema.sync", label: "Sync" },
] as const;

type TabId = (typeof TABS)[number]["id"];

// ── Main entry point ─────────────────────────────────────

export function renderSchemaPanel(
  container: HTMLElement,
  executeFn: PanelExecuteFn
): void {
  let activeTab: TabId = "schema.list";

  // Build shell
  container.innerHTML = "";

  const panel = document.createElement("div");
  panel.className = "panel";

  const title = document.createElement("h2");
  title.className = "panel-title";
  title.textContent = "Schema";
  panel.appendChild(title);

  // Tabs
  const tabBar = document.createElement("div");
  tabBar.className = "subcmd-tabs";
  panel.appendChild(tabBar);

  // Content area
  const contentArea = document.createElement("div");
  panel.appendChild(contentArea);

  // Result area
  const resultArea = document.createElement("div");
  panel.appendChild(resultArea);

  container.appendChild(panel);

  // ── Tab rendering ──────────────────────────────────────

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

  // ── Content rendering ──────────────────────────────────

  function renderContent(): void {
    contentArea.innerHTML = "";
    resultArea.innerHTML = "";

    if (activeTab === "schema.list") {
      renderListView();
    } else {
      renderSyncView();
    }
  }

  // ── List Packs view ────────────────────────────────────

  function renderListView(): void {
    const hint = document.createElement("p");
    hint.className = "text-muted text-sm";
    hint.textContent = "List available schema packs from a local schema directory.";
    contentArea.appendChild(hint);

    // Schema Dir input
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

    // Fetch button
    const actions = document.createElement("div");
    actions.className = "form-actions";

    const fetchBtn = document.createElement("button");
    fetchBtn.className = "btn btn-primary";
    fetchBtn.textContent = "Fetch";
    fetchBtn.addEventListener("click", () => executeList(dirInput.value, fetchBtn));
    actions.appendChild(fetchBtn);
    contentArea.appendChild(actions);
  }

  async function executeList(schemaDir: string, btn: HTMLButtonElement): Promise<void> {
    btn.disabled = true;
    btn.textContent = "Loading...";
    resultArea.innerHTML = "";

    try {
      const request: CommandRequest = {
        commandPath: ["schema", "list"],
        flags: {},
        supportsCache: true,
      };

      if (schemaDir.trim()) {
        request.flags!["schema-dir"] = schemaDir.trim();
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
      btn.textContent = "Fetch";
    }
  }

  // ── Sync view ──────────────────────────────────────────

  function renderSyncView(): void {
    const hint = document.createElement("p");
    hint.className = "text-muted text-sm";
    hint.textContent = "Sync schema packs from a remote source.";
    contentArea.appendChild(hint);

    // Channel select
    const channelRow = document.createElement("div");
    channelRow.className = "form-row";

    const channelLabel = document.createElement("label");
    channelLabel.className = "form-label";
    channelLabel.textContent = "Channel";
    channelRow.appendChild(channelLabel);

    const channelSelect = document.createElement("select");
    channelSelect.className = "form-select";
    for (const val of ["stable", "beta"]) {
      const opt = document.createElement("option");
      opt.value = val;
      opt.textContent = val;
      channelSelect.appendChild(opt);
    }
    channelRow.appendChild(channelSelect);
    contentArea.appendChild(channelRow);

    // Schema Dir input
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

    // Remote Failure Policy select
    const policyRow = document.createElement("div");
    policyRow.className = "form-row";

    const policyLabel = document.createElement("label");
    policyLabel.className = "form-label";
    policyLabel.textContent = "Remote Failure Policy";
    policyRow.appendChild(policyLabel);

    const policySelect = document.createElement("select");
    policySelect.className = "form-select";
    for (const val of ["hard-fail", "pinned-local"]) {
      const opt = document.createElement("option");
      opt.value = val;
      opt.textContent = val;
      policySelect.appendChild(opt);
    }
    policyRow.appendChild(policySelect);
    contentArea.appendChild(policyRow);

    // Execute button
    const actions = document.createElement("div");
    actions.className = "form-actions";

    const execBtn = document.createElement("button");
    execBtn.className = "btn btn-primary";
    execBtn.textContent = "Execute";
    execBtn.addEventListener("click", () =>
      executeSync(channelSelect.value, dirInput.value, policySelect.value, execBtn)
    );
    actions.appendChild(execBtn);
    contentArea.appendChild(actions);
  }

  async function executeSync(
    channel: string,
    schemaDir: string,
    failurePolicy: string,
    btn: HTMLButtonElement
  ): Promise<void> {
    btn.disabled = true;
    btn.textContent = "Syncing...";
    resultArea.innerHTML = "";

    try {
      const flags: Record<string, string> = {
        channel,
        "remote-failure-policy": failurePolicy,
      };

      if (schemaDir.trim()) {
        flags["schema-dir"] = schemaDir.trim();
      }

      const result = await executeFn({
        commandPath: ["schema", "sync"],
        flags,
      });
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

  // ── Initial render ─────────────────────────────────────

  renderTabs();
  renderContent();
}
