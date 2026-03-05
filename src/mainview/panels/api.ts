import type { CommandRequest, CommandResult } from "../../shared/types";
import { renderResult } from "../components/result-panel";

export type PanelExecuteFn = (request: CommandRequest) => Promise<CommandResult>;

type HttpMethod = "GET" | "POST" | "DELETE" | "BATCH";

const METHOD_COLORS: Record<HttpMethod, string> = {
  GET: "var(--success)",
  POST: "var(--accent)",
  DELETE: "var(--error)",
  BATCH: "var(--warning)",
};

type ParamRow = { key: string; value: string; id: number };

export function renderApiPanel(
  container: HTMLElement,
  executeFn: PanelExecuteFn
): void {
  let activeMethod: HttpMethod = "GET";
  let params: ParamRow[] = [makeRow()];
  let nextRowId = 1;
  let executing = false;

  function makeRow(): ParamRow {
    return { key: "", value: "", id: nextRowId++ };
  }

  // ── Root ───────────────────────────────────────────────
  container.innerHTML = "";
  const panel = el("div", "panel");
  container.appendChild(panel);

  // ── Title row with profile selector ────────────────────
  const titleRow = el("div", "flex items-center");
  titleRow.style.justifyContent = "space-between";

  const title = el("h2", "panel-title");
  title.textContent = "API Request Builder";
  titleRow.appendChild(title);

  const profileWrap = el("div", "flex items-center gap-sm");
  const profileLabel = el("label", "form-label text-sm");
  profileLabel.textContent = "Profile";
  profileLabel.style.marginBottom = "0";
  const profileInput = el("input", "form-input") as HTMLInputElement;
  profileInput.type = "text";
  profileInput.placeholder = "default";
  profileInput.style.width = "140px";
  profileWrap.appendChild(profileLabel);
  profileWrap.appendChild(profileInput);
  titleRow.appendChild(profileWrap);

  panel.appendChild(titleRow);

  // ── Method tabs ────────────────────────────────────────
  const tabs = el("div", "subcmd-tabs");
  tabs.style.marginTop = "12px";
  const methodButtons: Record<HttpMethod, HTMLButtonElement> = {} as any;

  for (const method of ["GET", "POST", "DELETE", "BATCH"] as HttpMethod[]) {
    const btn = el("button", "subcmd-tab") as HTMLButtonElement;
    btn.textContent = method;
    btn.style.fontWeight = "600";
    btn.addEventListener("click", () => {
      activeMethod = method;
      syncTabs();
      syncMethodSections();
    });
    methodButtons[method] = btn;
    tabs.appendChild(btn);
  }
  panel.appendChild(tabs);

  function syncTabs(): void {
    for (const m of Object.keys(methodButtons) as HttpMethod[]) {
      const btn = methodButtons[m];
      const isActive = m === activeMethod;
      btn.className = isActive ? "subcmd-tab active" : "subcmd-tab";
      btn.style.borderBottom = isActive ? `2px solid ${METHOD_COLORS[m]}` : "";
      btn.style.color = isActive ? METHOD_COLORS[m] : "";
    }
  }

  // ── Path input ─────────────────────────────────────────
  const pathRow = el("div", "form-row mt-md");
  const pathLabel = el("label", "form-label");
  pathLabel.textContent = "Path";
  const pathInput = el("input", "form-input") as HTMLInputElement;
  pathInput.type = "text";
  pathInput.placeholder = "/me/adaccounts  or  /act_123/campaigns";
  pathInput.style.fontSize = "15px";
  pathInput.style.fontFamily = "monospace";
  pathRow.appendChild(pathLabel);
  pathRow.appendChild(pathInput);
  panel.appendChild(pathRow);

  // ── Key-Value parameter editor ─────────────────────────
  const paramSection = el("div", "mt-md");
  const paramHeader = el("div", "flex items-center");
  paramHeader.style.justifyContent = "space-between";
  paramHeader.style.marginBottom = "6px";

  const paramTitle = el("label", "form-label");
  paramTitle.textContent = "Parameters";
  paramTitle.style.marginBottom = "0";

  const addBtn = el("button", "btn btn-sm btn-secondary") as HTMLButtonElement;
  addBtn.textContent = "+ Add";
  addBtn.addEventListener("click", () => {
    params.push(makeRow());
    renderParams();
  });

  paramHeader.appendChild(paramTitle);
  paramHeader.appendChild(addBtn);
  paramSection.appendChild(paramHeader);

  const paramList = el("div", "");
  paramSection.appendChild(paramList);
  panel.appendChild(paramSection);

  function renderParams(): void {
    paramList.innerHTML = "";
    for (const row of params) {
      const rowEl = el("div", "flex items-center gap-sm");
      rowEl.style.marginBottom = "4px";

      const keyInput = el("input", "form-input") as HTMLInputElement;
      keyInput.type = "text";
      keyInput.placeholder = "key";
      keyInput.value = row.key;
      keyInput.style.flex = "1";
      keyInput.style.fontFamily = "monospace";
      keyInput.style.fontSize = "13px";
      keyInput.addEventListener("input", () => {
        row.key = keyInput.value;
      });

      const valueInput = el("input", "form-input") as HTMLInputElement;
      valueInput.type = "text";
      valueInput.placeholder = "value";
      valueInput.value = row.value;
      valueInput.style.flex = "2";
      valueInput.style.fontFamily = "monospace";
      valueInput.style.fontSize = "13px";
      valueInput.addEventListener("input", () => {
        row.value = valueInput.value;
      });

      const removeBtn = el("button", "btn btn-sm") as HTMLButtonElement;
      removeBtn.textContent = "\u00D7";
      removeBtn.style.color = "var(--error)";
      removeBtn.style.minWidth = "28px";
      removeBtn.style.padding = "2px 6px";
      removeBtn.addEventListener("click", () => {
        params = params.filter((r) => r.id !== row.id);
        if (params.length === 0) params.push(makeRow());
        renderParams();
      });

      rowEl.appendChild(keyInput);
      rowEl.appendChild(valueInput);
      rowEl.appendChild(removeBtn);
      paramList.appendChild(rowEl);
    }
  }

  // ── Fields selector ────────────────────────────────────
  const fieldsRow = el("div", "form-row mt-sm");
  const fieldsLabel = el("label", "form-label");
  fieldsLabel.textContent = "Fields";
  const fieldsInput = el("input", "form-input") as HTMLInputElement;
  fieldsInput.type = "text";
  fieldsInput.placeholder = "id,name,status,effective_status,...";
  fieldsInput.style.fontFamily = "monospace";
  fieldsRow.appendChild(fieldsLabel);
  fieldsRow.appendChild(fieldsInput);
  panel.appendChild(fieldsRow);

  // ── Method-specific sections ───────────────────────────

  // POST: JSON body editor
  const postSection = el("div", "form-row mt-sm");
  const bodyLabel = el("label", "form-label");
  bodyLabel.textContent = "JSON Body";
  const bodyTextarea = el("textarea", "form-textarea") as HTMLTextAreaElement;
  bodyTextarea.placeholder = '{\n  "name": "My Campaign",\n  "status": "PAUSED"\n}';
  bodyTextarea.rows = 6;
  bodyTextarea.style.fontFamily = "monospace";
  bodyTextarea.style.fontSize = "13px";
  postSection.appendChild(bodyLabel);
  postSection.appendChild(bodyTextarea);
  panel.appendChild(postSection);

  // GET: pagination controls + stream toggle
  const getSection = el("div", "mt-sm");

  const pagRow = el("div", "flex items-center gap-sm");
  const limitLabel = el("label", "form-label text-sm");
  limitLabel.textContent = "Limit";
  limitLabel.style.marginBottom = "0";
  const limitInput = el("input", "form-input") as HTMLInputElement;
  limitInput.type = "number";
  limitInput.placeholder = "25";
  limitInput.style.width = "80px";

  const pageSizeLabel = el("label", "form-label text-sm");
  pageSizeLabel.textContent = "Page size";
  pageSizeLabel.style.marginBottom = "0";
  const pageSizeInput = el("input", "form-input") as HTMLInputElement;
  pageSizeInput.type = "number";
  pageSizeInput.placeholder = "100";
  pageSizeInput.style.width = "80px";

  const followWrap = el("label", "flex items-center gap-sm text-sm");
  const followCheck = el("input", "form-checkbox") as HTMLInputElement;
  followCheck.type = "checkbox";
  const followText = document.createTextNode("Follow pagination");
  followWrap.appendChild(followCheck);
  followWrap.appendChild(followText);

  const streamWrap = el("label", "flex items-center gap-sm text-sm");
  streamWrap.style.marginLeft = "16px";
  const streamCheck = el("input", "form-checkbox") as HTMLInputElement;
  streamCheck.type = "checkbox";
  const streamText = document.createTextNode("Stream");
  streamWrap.appendChild(streamCheck);
  streamWrap.appendChild(streamText);

  pagRow.appendChild(limitLabel);
  pagRow.appendChild(limitInput);
  pagRow.appendChild(pageSizeLabel);
  pagRow.appendChild(pageSizeInput);
  pagRow.appendChild(followWrap);
  pagRow.appendChild(streamWrap);
  getSection.appendChild(pagRow);
  panel.appendChild(getSection);

  // BATCH: file picker
  const batchSection = el("div", "form-row mt-sm");
  const batchLabel = el("label", "form-label");
  batchLabel.textContent = "Batch File";
  const batchWrap = el("div", "flex items-center gap-sm");
  const batchPathInput = el("input", "form-input") as HTMLInputElement;
  batchPathInput.type = "text";
  batchPathInput.placeholder = "/path/to/batch.json";
  batchPathInput.style.flex = "1";
  batchPathInput.style.fontFamily = "monospace";
  const batchPickBtn = el("button", "btn btn-sm btn-secondary") as HTMLButtonElement;
  batchPickBtn.textContent = "Browse...";
  batchPickBtn.addEventListener("click", () => {
    // Trigger a hidden file input
    const fi = document.createElement("input");
    fi.type = "file";
    fi.accept = ".json,.jsonl";
    fi.addEventListener("change", () => {
      if (fi.files && fi.files[0]) {
        batchPathInput.value = fi.files[0].name;
      }
    });
    fi.click();
  });
  batchWrap.appendChild(batchPathInput);
  batchWrap.appendChild(batchPickBtn);
  batchSection.appendChild(batchLabel);
  batchSection.appendChild(batchWrap);
  panel.appendChild(batchSection);

  function syncMethodSections(): void {
    postSection.style.display = activeMethod === "POST" ? "" : "none";
    getSection.style.display = activeMethod === "GET" ? "" : "none";
    batchSection.style.display = activeMethod === "BATCH" ? "" : "none";
  }

  // ── Execute button ─────────────────────────────────────
  const actions = el("div", "form-actions mt-md");
  const execBtn = el("button", "btn btn-primary") as HTMLButtonElement;
  execBtn.textContent = "Execute";
  execBtn.addEventListener("click", handleExecute);
  actions.appendChild(execBtn);
  panel.appendChild(actions);

  // ── Result area ────────────────────────────────────────
  const resultContainer = el("div", "mt-lg");
  panel.appendChild(resultContainer);

  // ── Initial render ─────────────────────────────────────
  syncTabs();
  syncMethodSections();
  renderParams();

  // ── Execute handler ────────────────────────────────────
  async function handleExecute(): Promise<void> {
    if (executing) return;

    const path = pathInput.value.trim();
    if (!path) {
      pathInput.style.outline = "2px solid var(--error)";
      setTimeout(() => (pathInput.style.outline = ""), 1500);
      return;
    }

    // Build command path
    const commandPath = ["api", activeMethod.toLowerCase()];

    // Build args — the path is the positional arg
    const args = [path];

    // Build flags
    const flags: Record<string, string | boolean | number> = {};

    // Params -> --params key=val,key2=val2
    const filledParams = params.filter((r) => r.key.trim());
    if (filledParams.length > 0) {
      flags.params = filledParams
        .map((r) => `${r.key.trim()}=${r.value}`)
        .join(",");
    }

    // Fields
    const fields = fieldsInput.value.trim();
    if (fields) {
      flags.fields = fields;
    }

    // Method-specific flags
    if (activeMethod === "POST") {
      const body = bodyTextarea.value.trim();
      if (body) {
        flags.json = body;
      }
    }

    if (activeMethod === "GET") {
      const limit = limitInput.value.trim();
      if (limit) flags.limit = parseInt(limit, 10);
      const pageSize = pageSizeInput.value.trim();
      if (pageSize) flags["page-size"] = parseInt(pageSize, 10);
      if (followCheck.checked) flags["follow-next"] = true;
      if (streamCheck.checked) flags.stream = true;
    }

    if (activeMethod === "BATCH") {
      const batchFile = batchPathInput.value.trim();
      if (batchFile) {
        flags.file = batchFile;
      }
    }

    // Global flags
    const globalFlags: CommandRequest["globalFlags"] = { output: "json" };
    const profile = profileInput.value.trim();
    if (profile) globalFlags.profile = profile;

    const request: CommandRequest = { commandPath, args, flags, globalFlags };

    // Execute
    executing = true;
    execBtn.disabled = true;
    execBtn.textContent = "Executing...";
    resultContainer.innerHTML = "";

    const spinner = el("div", "text-muted text-sm");
    spinner.textContent = "Running request...";
    resultContainer.appendChild(spinner);

    try {
      const result = await executeFn(request);
      resultContainer.innerHTML = "";
      renderResult(resultContainer, result);
    } catch (err: any) {
      resultContainer.innerHTML = "";
      const errEl = el("div", "text-sm");
      errEl.style.color = "var(--error)";
      errEl.textContent = `Error: ${err.message || String(err)}`;
      resultContainer.appendChild(errEl);
    } finally {
      executing = false;
      execBtn.disabled = false;
      execBtn.textContent = "Execute";
    }
  }
}

// ── Helpers ────────────────────────────────────────────────

function el(tag: string, className: string): HTMLElement {
  const e = document.createElement(tag);
  if (className) e.className = className;
  return e;
}
