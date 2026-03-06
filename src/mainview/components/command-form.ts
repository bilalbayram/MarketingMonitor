import type { CommandRoute, CommandRequest, FormField } from "../../shared/types";
import {
  getActiveProfile,
  getAdAccounts,
  getSelectedAdAccountId,
  getIgAccounts,
  getSelectedIgUserId,
} from "../state/account-context";

export type FormSubmitCallback = (request: CommandRequest) => void;

let currentRoute: CommandRoute | null = null;
let onSubmit: FormSubmitCallback = () => {};
let filePaths: Record<string, string> = {};
let pickFileFn: ((key: string) => Promise<string | null>) | null = null;

export function setFilePickerFn(fn: (key: string) => Promise<string | null>): void {
  pickFileFn = fn;
}

export function renderCommandForm(
  container: HTMLElement,
  route: CommandRoute,
  submitCallback: FormSubmitCallback
): void {
  currentRoute = route;
  onSubmit = submitCallback;
  filePaths = {};

  const form = document.createElement("div");
  form.className = "command-form";

  // Positional args
  if (route.positionalArgs) {
    for (const argDef of route.positionalArgs) {
      form.appendChild(createFieldRow({
        key: `__arg_${argDef.name}`,
        label: argDef.name.replace(/-/g, " "),
        source: "arg",
        type: "text",
        required: argDef.required,
        placeholder: argDef.placeholder,
      }));
    }
  }

  // All fields
  for (const field of route.fields) {
    form.appendChild(createFieldRow(field));
  }

  // Actions
  const actions = document.createElement("div");
  actions.className = "form-actions";

  const submitBtn = document.createElement("button");
  submitBtn.className = "btn btn-primary";
  submitBtn.textContent = `Execute ${route.title}`;
  submitBtn.addEventListener("click", handleSubmit);
  actions.appendChild(submitBtn);

  const clearBtn = document.createElement("button");
  clearBtn.className = "btn btn-secondary";
  clearBtn.textContent = "Clear";
  clearBtn.addEventListener("click", () => renderCommandForm(container, route, submitCallback));
  actions.appendChild(clearBtn);

  form.appendChild(actions);
  container.innerHTML = "";
  container.appendChild(form);
}

function createFieldRow(field: FormField): HTMLElement {
  if (field.type === "boolean") {
    const row = document.createElement("div");
    row.className = "form-checkbox-row";
    row.dataset.key = field.key;

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "form-checkbox";
    checkbox.id = `field-${field.key}`;
    if (field.defaultValue) checkbox.checked = true;

    const label = document.createElement("label");
    label.className = "form-checkbox-label";
    label.htmlFor = checkbox.id;
    label.textContent = field.label;

    row.appendChild(checkbox);
    row.appendChild(label);
    if (field.helpText) {
      const help = document.createElement("div");
      help.className = "form-help";
      help.textContent = field.helpText;
      row.appendChild(help);
    }
    return row;
  }

  const row = document.createElement("div");
  row.className = "form-row";
  row.dataset.key = field.key;

  const label = document.createElement("label");
  label.className = "form-label";
  label.htmlFor = `field-${field.key}`;
  label.innerHTML = field.label + (field.required ? ' <span class="required">*</span>' : "");
  row.appendChild(label);

  if (field.type === "select" && field.options) {
    const select = document.createElement("select");
    select.className = "form-select";
    select.id = `field-${field.key}`;
    if (!field.required) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "-- Select --";
      select.appendChild(opt);
    }
    for (const o of field.options) {
      const opt = document.createElement("option");
      opt.value = o.value;
      opt.textContent = o.label;
      if (o.value === field.defaultValue) opt.selected = true;
      select.appendChild(opt);
    }
    row.appendChild(select);
  } else if (field.type === "textarea" || field.type === "json") {
    const textarea = document.createElement("textarea");
    textarea.className = "form-textarea";
    textarea.id = `field-${field.key}`;
    textarea.placeholder = field.placeholder || "";
    if (field.defaultValue) textarea.value = String(field.defaultValue);
    row.appendChild(textarea);
  } else if (field.type === "file") {
    const fileBtn = document.createElement("button");
    fileBtn.className = "form-file-btn";
    fileBtn.textContent = "Choose File...";
    fileBtn.addEventListener("click", async () => {
      if (pickFileFn) {
        const path = await pickFileFn(field.key);
        if (path) {
          filePaths[field.key] = path;
          const pathEl = row.querySelector(".form-file-path");
          if (pathEl) pathEl.textContent = path;
        }
      }
    });
    row.appendChild(fileBtn);
    const pathDisplay = document.createElement("div");
    pathDisplay.className = "form-file-path";
    row.appendChild(pathDisplay);
  } else if (field.key === "account-id" && getAdAccounts().length > 0) {
    const accounts = getAdAccounts();
    const selected = getSelectedAdAccountId();
    const select = document.createElement("select");
    select.className = "form-select";
    select.id = `field-${field.key}`;
    for (const acct of accounts) {
      const opt = document.createElement("option");
      opt.value = acct.id;
      opt.textContent = `${acct.name} (${acct.id})`;
      if (acct.id === selected) opt.selected = true;
      select.appendChild(opt);
    }
    row.appendChild(select);
  } else if (field.key === "ig-user-id" && getIgAccounts().length > 0) {
    const igAccounts = getIgAccounts();
    const selected = getSelectedIgUserId();
    const select = document.createElement("select");
    select.className = "form-select";
    select.id = `field-${field.key}`;
    for (const acct of igAccounts) {
      const opt = document.createElement("option");
      opt.value = acct.id;
      opt.textContent = `@${acct.username || acct.name || acct.id} (${acct.id})`;
      if (acct.id === selected) opt.selected = true;
      select.appendChild(opt);
    }
    row.appendChild(select);
  } else {
    const input = document.createElement("input");
    input.className = "form-input";
    input.id = `field-${field.key}`;
    input.type = field.type === "number" ? "number" : "text";
    input.placeholder = field.placeholder || "";
    if (field.defaultValue !== undefined) {
      input.value = String(field.defaultValue);
    } else if (field.source === "globalFlag" && field.key === "profile") {
      const activeProfile = getActiveProfile();
      if (activeProfile) input.value = activeProfile;
    }
    row.appendChild(input);
  }

  if (field.helpText) {
    const help = document.createElement("div");
    help.className = "form-help";
    help.textContent = field.helpText;
    row.appendChild(help);
  }

  return row;
}

function handleSubmit(): void {
  if (!currentRoute) return;

  const flags: Record<string, string | boolean | number> = {};
  const globalFlags: Record<string, any> = {};
  const args: string[] = [];

  // Positional args
  if (currentRoute.positionalArgs) {
    for (const argDef of currentRoute.positionalArgs) {
      const input = document.getElementById(`field-__arg_${argDef.name}`) as HTMLInputElement | null;
      const val = input?.value.trim() || "";
      if (argDef.required && !val) { input?.focus(); return; }
      if (val) args.push(val);
    }
  }

  // Collect field values
  for (const field of currentRoute.fields) {
    const val = getFieldValue(field);
    if (field.required && (val === null || val === "" || val === undefined)) {
      const el = document.getElementById(`field-${field.key}`);
      el?.focus();
      return;
    }
    if (val === null || val === "" || val === false) continue;

    if (field.source === "globalFlag") {
      globalFlags[field.key] = val;
    } else if (field.source === "arg") {
      if (typeof val === "string") args.push(val);
    } else {
      flags[field.key] = val;
    }
  }

  onSubmit({
    commandPath: currentRoute.commandPath,
    args: args.length > 0 ? args : undefined,
    flags: Object.keys(flags).length > 0 ? flags : undefined,
    globalFlags: Object.keys(globalFlags).length > 0 ? globalFlags : undefined,
  });
}

function getFieldValue(field: FormField): string | boolean | number | null {
  if (field.type === "boolean") {
    const checkbox = document.getElementById(`field-${field.key}`) as HTMLInputElement | null;
    return checkbox?.checked || false;
  }
  if (field.type === "file") {
    return filePaths[field.key] || null;
  }
  const el = document.getElementById(`field-${field.key}`) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
  const val = el?.value.trim() || "";
  if (!val) return null;
  if (field.type === "number") return Number(val);
  return val;
}

export function getCurrentRoute(): CommandRoute | null {
  return currentRoute;
}
