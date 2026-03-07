// ── Custom Dropdown Component ─────────────────────────────
// Replaces native <select> with a themed, searchable dropdown
// with keyboard navigation and ARIA support.

import { iconChevronDown, iconSearch } from "../lib/icons";

export type DropdownOption = {
  value: string;
  label: string;
  sublabel?: string;
};

export type DropdownConfig = {
  placeholder?: string;
  searchable?: boolean;
  onSelect?: (value: string | null) => void;
  disabled?: boolean;
};

export class Dropdown {
  private anchor: HTMLElement;
  private config: DropdownConfig;
  private options: DropdownOption[] = [];
  private value: string | null = null;
  private isOpen = false;
  private focusedIndex = -1;

  // DOM elements
  private trigger!: HTMLButtonElement;
  private panel!: HTMLDivElement;
  private searchInput!: HTMLInputElement | null;
  private listEl!: HTMLDivElement;
  private filteredOptions: DropdownOption[] = [];

  // Bound handlers for cleanup
  private boundOnDocClick: (e: MouseEvent) => void;
  private boundOnDocKey: (e: KeyboardEvent) => void;

  constructor(anchor: HTMLElement, config: DropdownConfig = {}) {
    this.anchor = anchor;
    this.config = config;
    this.boundOnDocClick = this.onDocClick.bind(this);
    this.boundOnDocKey = this.onDocKey.bind(this);
    this.build();
  }

  private build(): void {
    this.anchor.classList.add("dropdown-anchor");

    // Trigger button
    this.trigger = document.createElement("button");
    this.trigger.type = "button";
    this.trigger.className = "dropdown-trigger";
    this.trigger.setAttribute("role", "combobox");
    this.trigger.setAttribute("aria-expanded", "false");
    this.trigger.setAttribute("aria-haspopup", "listbox");
    this.trigger.innerHTML = `
      <span class="dropdown-trigger-label">${this.config.placeholder || "Select..."}</span>
      <span class="dropdown-trigger-chevron">${iconChevronDown(14)}</span>
    `;
    this.trigger.addEventListener("click", () => this.toggle());
    this.anchor.appendChild(this.trigger);

    // Floating panel
    this.panel = document.createElement("div");
    this.panel.className = "dropdown-panel";
    this.panel.setAttribute("role", "listbox");
    this.panel.style.display = "none";

    // Search input (optional)
    if (this.config.searchable) {
      const searchWrap = document.createElement("div");
      searchWrap.className = "dropdown-search-wrap";
      searchWrap.innerHTML = `<span class="dropdown-search-icon">${iconSearch(13)}</span>`;
      this.searchInput = document.createElement("input");
      this.searchInput.type = "text";
      this.searchInput.className = "dropdown-search";
      this.searchInput.placeholder = "Search...";
      this.searchInput.addEventListener("input", () => this.filterOptions());
      searchWrap.appendChild(this.searchInput);
      this.panel.appendChild(searchWrap);
    } else {
      this.searchInput = null;
    }

    // Option list
    this.listEl = document.createElement("div");
    this.listEl.className = "dropdown-list";
    this.panel.appendChild(this.listEl);

    this.anchor.appendChild(this.panel);
  }

  setOptions(options: DropdownOption[]): void {
    this.options = options;
    this.filteredOptions = options;
    if (this.searchInput) this.searchInput.value = "";
    this.renderList();

    // If current value isn't in options, clear it
    if (this.value && !options.some((o) => o.value === this.value)) {
      this.value = null;
      this.updateTriggerLabel();
    }
  }

  setValue(value: string | null): void {
    this.value = value;
    this.updateTriggerLabel();
    this.renderList();
  }

  getValue(): string | null {
    return this.value;
  }

  setDisabled(disabled: boolean): void {
    this.config.disabled = disabled;
    this.trigger.disabled = disabled;
    if (disabled && this.isOpen) this.closePanel();
  }

  destroy(): void {
    document.removeEventListener("click", this.boundOnDocClick, true);
    document.removeEventListener("keydown", this.boundOnDocKey, true);
    this.anchor.innerHTML = "";
    this.anchor.classList.remove("dropdown-anchor");
  }

  // ── Internal ──────────────────────────────────────────

  private toggle(): void {
    if (this.config.disabled) return;
    this.isOpen ? this.closePanel() : this.openPanel();
  }

  private openPanel(): void {
    this.isOpen = true;
    this.panel.style.display = "";
    this.trigger.setAttribute("aria-expanded", "true");
    this.focusedIndex = this.filteredOptions.findIndex((o) => o.value === this.value);
    this.highlightFocused();

    document.addEventListener("click", this.boundOnDocClick, true);
    document.addEventListener("keydown", this.boundOnDocKey, true);

    if (this.searchInput) {
      requestAnimationFrame(() => this.searchInput!.focus());
    }
  }

  private closePanel(): void {
    this.isOpen = false;
    this.panel.style.display = "none";
    this.trigger.setAttribute("aria-expanded", "false");
    this.focusedIndex = -1;

    document.removeEventListener("click", this.boundOnDocClick, true);
    document.removeEventListener("keydown", this.boundOnDocKey, true);
  }

  private onDocClick(e: MouseEvent): void {
    if (!this.anchor.contains(e.target as Node)) {
      this.closePanel();
    }
  }

  private onDocKey(e: KeyboardEvent): void {
    if (!this.isOpen) return;

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        this.focusedIndex = Math.min(this.focusedIndex + 1, this.filteredOptions.length - 1);
        this.highlightFocused();
        break;
      case "ArrowUp":
        e.preventDefault();
        this.focusedIndex = Math.max(this.focusedIndex - 1, 0);
        this.highlightFocused();
        break;
      case "Enter":
        e.preventDefault();
        if (this.focusedIndex >= 0 && this.focusedIndex < this.filteredOptions.length) {
          this.selectOption(this.filteredOptions[this.focusedIndex].value);
        }
        break;
      case "Escape":
        e.preventDefault();
        this.closePanel();
        this.trigger.focus();
        break;
    }
  }

  private selectOption(value: string): void {
    this.value = value;
    this.updateTriggerLabel();
    this.renderList();
    this.closePanel();
    this.trigger.focus();
    this.config.onSelect?.(value);
  }

  private updateTriggerLabel(): void {
    const labelEl = this.trigger.querySelector(".dropdown-trigger-label");
    if (!labelEl) return;

    const selected = this.options.find((o) => o.value === this.value);
    labelEl.textContent = selected?.label || this.config.placeholder || "Select...";
  }

  private filterOptions(): void {
    const query = this.searchInput?.value.toLowerCase().trim() || "";
    this.filteredOptions = query
      ? this.options.filter(
          (o) =>
            o.label.toLowerCase().includes(query) ||
            (o.sublabel && o.sublabel.toLowerCase().includes(query))
        )
      : this.options;
    this.focusedIndex = this.filteredOptions.length > 0 ? 0 : -1;
    this.renderList();
  }

  private renderList(): void {
    this.listEl.innerHTML = "";
    if (this.filteredOptions.length === 0) {
      const empty = document.createElement("div");
      empty.className = "dropdown-empty";
      empty.textContent = "No matches";
      this.listEl.appendChild(empty);
      return;
    }

    for (let i = 0; i < this.filteredOptions.length; i++) {
      const opt = this.filteredOptions[i];
      const item = document.createElement("button");
      item.type = "button";
      item.className = "dropdown-option";
      item.setAttribute("role", "option");
      item.dataset.value = opt.value;

      if (opt.value === this.value) {
        item.classList.add("selected");
        item.setAttribute("aria-selected", "true");
      }
      if (i === this.focusedIndex) {
        item.classList.add("focused");
      }

      let html = `<span class="dropdown-option-label">${escapeHtml(opt.label)}</span>`;
      if (opt.sublabel) {
        html += `<span class="dropdown-option-sublabel">${escapeHtml(opt.sublabel)}</span>`;
      }
      item.innerHTML = html;
      item.addEventListener("click", (e) => {
        e.stopPropagation();
        this.selectOption(opt.value);
      });
      this.listEl.appendChild(item);
    }
  }

  private highlightFocused(): void {
    const items = this.listEl.querySelectorAll(".dropdown-option");
    items.forEach((el, i) => {
      el.classList.toggle("focused", i === this.focusedIndex);
    });

    // Scroll focused into view
    const focused = items[this.focusedIndex] as HTMLElement | undefined;
    if (focused) {
      focused.scrollIntoView({ block: "nearest" });
    }
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
