import type { CommandResult, StandardEnvelope } from "../../shared/types";
import { isStandardEnvelope, isOpsEnvelope, isSmokeEnvelope, getData } from "./result-normalizers";
import { renderDataTable } from "./data-table";

type ViewMode = "table" | "json" | "raw";
let currentMode: ViewMode = "table";
let currentResult: CommandResult | null = null;
let container: HTMLElement | null = null;

export function renderResult(targetContainer: HTMLElement, result: CommandResult): void {
  currentResult = result;
  container = targetContainer;

  // Auto-select best view
  const data = getData(result);
  const hasError = result.mode === "envelope" && !result.envelope.success;

  if (hasError) {
    currentMode = "json";
  } else if (Array.isArray(data)) {
    currentMode = "table";
  } else {
    currentMode = "json";
  }

  render();
}

export function setViewMode(mode: ViewMode): void {
  currentMode = mode;
  if (container && currentResult) render();
}

function render(): void {
  if (!container || !currentResult) return;
  const result = currentResult;
  const section = document.createElement("div");
  section.className = "result-section";

  // Header
  const header = document.createElement("div");
  header.className = "result-header";

  const title = document.createElement("span");
  title.className = "result-header-title";
  const hasError = result.mode === "envelope" && !result.envelope.success;
  title.textContent = hasError ? "Error" : "Results";

  // Contract badge
  if (result.mode === "envelope") {
    const cv = result.envelope.contract_version;
    if (cv && cv !== "1.0") {
      title.textContent += ` (${cv})`;
    }
  } else {
    title.textContent = `Stream (${result.lines.length} lines)`;
  }
  header.appendChild(title);

  if (!hasError) {
    const toggle = document.createElement("div");
    toggle.className = "result-toggle";
    for (const mode of ["table", "json", "raw"] as ViewMode[]) {
      const btn = document.createElement("button");
      btn.className = `result-toggle-btn${currentMode === mode ? " active" : ""}`;
      btn.textContent = mode.charAt(0).toUpperCase() + mode.slice(1);
      btn.addEventListener("click", () => { currentMode = mode; render(); });
      toggle.appendChild(btn);
    }
    header.appendChild(toggle);
  }

  section.appendChild(header);

  // Content
  if (hasError && result.mode === "envelope") {
    section.appendChild(renderError(result));
  } else if (currentMode === "table") {
    const tableContainer = document.createElement("div");
    const data = getData(result);
    renderDataTable(tableContainer, Array.isArray(data) ? data : data ? [data] : []);
    section.appendChild(tableContainer);
  } else if (currentMode === "json") {
    section.appendChild(renderJSON(getData(result)));
  } else {
    section.appendChild(renderRaw(result.rawOutput));
  }

  container.innerHTML = "";
  container.appendChild(section);
}

function renderError(result: CommandResult): HTMLElement {
  if (result.mode !== "envelope") return document.createElement("div");
  const env = result.envelope;
  const card = document.createElement("div");
  card.className = "error-card";

  // Standard envelope error
  if (isStandardEnvelope(env) && env.error) {
    const err = env.error;
    let html = `
      <div class="error-card-header">
        <span class="error-card-icon">\u26A0</span>
        <span class="error-card-type">${esc(err.type)}</span>
        <span class="error-card-code">Code: ${err.code}${err.error_subcode ? ` / ${err.error_subcode}` : ""}</span>
      </div>
      <div class="error-card-message">${esc(err.message)}</div>
    `;

    if (err.remediation) {
      html += `<div class="error-card-remediation">
        <div class="error-card-remediation-title">${esc(err.remediation.category)}</div>
        <div class="error-card-remediation-summary">${esc(err.remediation.summary)}</div>`;
      if (err.remediation.actions?.length) {
        html += `<ul class="error-card-remediation-actions">`;
        for (const action of err.remediation.actions) html += `<li>${esc(action)}</li>`;
        html += `</ul>`;
      }
      html += `</div>`;
    }

    const meta: string[] = [];
    if (err.fbtrace_id) meta.push(`trace: ${err.fbtrace_id}`);
    if (err.status_code) meta.push(`HTTP ${err.status_code}`);
    if (err.retryable) meta.push("retryable");
    if (meta.length) html += `<div class="error-card-meta">${meta.map(esc).join(" \u00B7 ")}</div>`;

    card.innerHTML = html;
  } else {
    // Ops/Smoke error
    const err = (env as any).error;
    card.innerHTML = `
      <div class="error-card-header">
        <span class="error-card-icon">\u26A0</span>
        <span class="error-card-type">${esc(err?.type || "Error")}</span>
      </div>
      <div class="error-card-message">${esc(err?.message || "Command failed")}</div>
    `;
  }

  return card;
}

function renderJSON(data: any): HTMLElement {
  const viewer = document.createElement("div");
  viewer.className = "json-viewer";
  viewer.innerHTML = syntaxHighlight(JSON.stringify(data, null, 2));
  return viewer;
}

function renderRaw(raw: string): HTMLElement {
  const viewer = document.createElement("div");
  viewer.className = "json-viewer";
  const pre = document.createElement("pre");
  pre.textContent = raw;
  pre.style.margin = "0";
  viewer.appendChild(pre);
  return viewer;
}

function syntaxHighlight(json: string): string {
  return json.replace(
    /("(\\u[\da-fA-F]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g,
    (match) => {
      let cls = "json-number";
      if (match.startsWith('"')) {
        if (match.endsWith(":")) {
          return `<span class="json-key">${match.slice(0, -1)}</span>:`;
        }
        cls = "json-string";
      } else if (/true|false/.test(match)) {
        cls = "json-boolean";
      } else if (match === "null") {
        cls = "json-null";
      }
      return `<span class="${cls}">${match}</span>`;
    }
  );
}

function esc(str: string): string {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}
