import type { CommandRequest, CommandResult, CommandRoute } from "../../shared/types";
import { getRoutesForGroup } from "../../shared/commands";
import { renderCommandForm } from "../components/command-form";
import { renderResult } from "../components/result-panel";

export type PanelExecuteFn = (request: CommandRequest) => Promise<CommandResult>;

// ── Tab definitions (order matters) ──────────────────────

const TAB_ROUTE_IDS = [
  "enterprise.context",
  "enterprise.authz",
  "enterprise.execute",
  "enterprise.mode",
  "enterprise.approval",
  "enterprise.policy",
] as const;

// ── Main entry point ─────────────────────────────────────

export function renderEnterprisePanel(
  container: HTMLElement,
  executeFn: PanelExecuteFn
): void {
  const routes = getRoutesForGroup("Enterprise");
  const routeMap = new Map<string, CommandRoute>();
  for (const r of routes) routeMap.set(r.routeId, r);

  let activeTab: string = "enterprise.context";

  // Build shell
  container.innerHTML = "";

  const panel = document.createElement("div");
  panel.className = "panel";

  const title = document.createElement("h2");
  title.className = "panel-title";
  title.textContent = "Enterprise";
  panel.appendChild(title);

  // Tabs
  const tabBar = document.createElement("div");
  tabBar.className = "subcmd-tabs";
  panel.appendChild(tabBar);

  // Content area (form)
  const contentArea = document.createElement("div");
  panel.appendChild(contentArea);

  // Result area
  const resultArea = document.createElement("div");
  panel.appendChild(resultArea);

  container.appendChild(panel);

  // ── Tab rendering ────────────────────────────────────

  function renderTabs(): void {
    tabBar.innerHTML = "";
    for (const routeId of TAB_ROUTE_IDS) {
      const route = routeMap.get(routeId);
      if (!route) continue;

      const tab = document.createElement("button");
      tab.className = "subcmd-tab" + (activeTab === routeId ? " active" : "");
      tab.textContent = route.title;
      tab.addEventListener("click", () => {
        activeTab = routeId;
        renderTabs();
        renderContent();
      });
      tabBar.appendChild(tab);
    }
  }

  // ── Content rendering ────────────────────────────────

  function renderContent(): void {
    contentArea.innerHTML = "";
    resultArea.innerHTML = "";

    if (activeTab === "enterprise.context") {
      renderContextView();
    } else {
      renderFormView();
    }
  }

  // ── Context tab (custom form with flags) ─────────────

  function renderContextView(): void {
    const route = routeMap.get("enterprise.context");

    if (route?.description) {
      const desc = document.createElement("p");
      desc.className = "text-muted text-sm";
      desc.textContent = route.description;
      contentArea.appendChild(desc);
    }

    const form = document.createElement("div");
    form.className = "form-grid mt-sm";

    // Config Path input
    const configGroup = createFieldGroup("Config Path", "config");
    form.appendChild(configGroup.wrapper);

    // Organization input
    const orgGroup = createFieldGroup("Organization", "org");
    form.appendChild(orgGroup.wrapper);

    // Workspace input
    const wsGroup = createFieldGroup("Workspace", "workspace");
    form.appendChild(wsGroup.wrapper);

    contentArea.appendChild(form);

    // Execute button
    const actions = document.createElement("div");
    actions.className = "form-actions";

    const execBtn = document.createElement("button");
    execBtn.className = "btn btn-primary";
    execBtn.textContent = "Execute";
    execBtn.addEventListener("click", async () => {
      execBtn.disabled = true;
      execBtn.textContent = "Executing...";
      resultArea.innerHTML = "";

      const spinner = document.createElement("div");
      spinner.className = "text-muted text-sm";
      spinner.textContent = "Executing...";
      resultArea.appendChild(spinner);

      const flags: Record<string, string> = {};
      if (configGroup.input.value.trim()) flags.config = configGroup.input.value.trim();
      if (orgGroup.input.value.trim()) flags.org = orgGroup.input.value.trim();
      if (wsGroup.input.value.trim()) flags.workspace = wsGroup.input.value.trim();

      try {
        const result = await executeFn({
          commandPath: ["enterprise", "context"],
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
        execBtn.disabled = false;
        execBtn.textContent = "Execute";
      }
    });

    actions.appendChild(execBtn);
    contentArea.appendChild(actions);
  }

  // ── Form view (non-context tabs via renderCommandForm) ─

  function renderFormView(): void {
    const route = routeMap.get(activeTab);
    if (!route) {
      contentArea.innerHTML = "";
      const msg = document.createElement("p");
      msg.className = "text-muted text-sm";
      msg.textContent = "Route not found.";
      contentArea.appendChild(msg);
      return;
    }

    if (route.description) {
      const desc = document.createElement("p");
      desc.className = "text-muted text-sm";
      desc.textContent = route.description;
      contentArea.appendChild(desc);
    }

    const formContainer = document.createElement("div");
    formContainer.className = "mt-sm";
    contentArea.appendChild(formContainer);

    renderCommandForm(formContainer, route, async (request) => {
      resultArea.innerHTML = "";
      const spinner = document.createElement("div");
      spinner.className = "text-muted text-sm";
      spinner.textContent = "Executing...";
      resultArea.appendChild(spinner);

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
      }
    });
  }

  // ── Helpers ──────────────────────────────────────────

  function createFieldGroup(
    label: string,
    id: string
  ): { wrapper: HTMLElement; input: HTMLInputElement } {
    const wrapper = document.createElement("div");
    wrapper.className = "form-group";

    const labelEl = document.createElement("label");
    labelEl.className = "form-label";
    labelEl.setAttribute("for", `enterprise-${id}`);
    labelEl.textContent = label;
    wrapper.appendChild(labelEl);

    const input = document.createElement("input");
    input.type = "text";
    input.id = `enterprise-${id}`;
    input.className = "form-input";
    input.placeholder = label;
    wrapper.appendChild(input);

    return { wrapper, input };
  }

  // ── Initial render ───────────────────────────────────

  renderTabs();
  renderContent();
}
