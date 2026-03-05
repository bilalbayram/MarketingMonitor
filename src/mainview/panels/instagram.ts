import type { CommandRequest, CommandResult, CommandRoute } from "../../shared/types";
import { getRoute } from "../../shared/commands";
import { renderCommandForm } from "../components/command-form";
import { renderResult } from "../components/result-panel";
import { renderDataTable } from "../components/data-table";
import { getData } from "../components/result-normalizers";

export type PanelExecuteFn = (request: CommandRequest) => Promise<CommandResult>;

// ── Tab definitions ──────────────────────────────────────

const TABS = [
  { id: "upload", label: "Upload Media" },
  { id: "status", label: "Media Status" },
  { id: "publish", label: "Publish" },
  { id: "schedule", label: "Schedule" },
  { id: "caption", label: "Caption Validate" },
] as const;

type TabId = (typeof TABS)[number]["id"];

const PUBLISH_SUBTABS = [
  { id: "feed", label: "Feed", routeId: "ig.publish.feed" },
  { id: "reel", label: "Reel", routeId: "ig.publish.reel" },
  { id: "story", label: "Story", routeId: "ig.publish.story" },
] as const;

type PublishSubTabId = (typeof PUBLISH_SUBTABS)[number]["id"];

// ── Main render ──────────────────────────────────────────

export function renderInstagramPanel(
  container: HTMLElement,
  executeFn: PanelExecuteFn
): void {
  let activeTab: TabId = "upload";
  let activePublishSubTab: PublishSubTabId = "feed";

  // Root structure
  const panel = document.createElement("div");
  panel.className = "panel";

  const title = document.createElement("h2");
  title.className = "panel-title";
  title.textContent = "Instagram";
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
      case "upload":
        renderUploadTab();
        break;
      case "status":
        renderStatusTab();
        break;
      case "publish":
        renderPublishTab();
        break;
      case "schedule":
        renderScheduleTab();
        break;
      case "caption":
        renderCaptionTab();
        break;
    }
  }

  // ── Upload Media tab ───────────────────────────────────

  function renderUploadTab(): void {
    const form = document.createElement("div");
    form.className = "command-form";

    const igUserIdInput = createInput("IG User ID", "IG User ID");
    form.appendChild(labeled("IG User ID", igUserIdInput));

    const mediaUrlInput = createInput("Media URL", "https://...");
    form.appendChild(labeled("Media URL", mediaUrlInput, true));

    const captionArea = createTextarea("Caption", "Write your caption...");
    form.appendChild(labeled("Caption", captionArea));

    const mediaTypeSelect = createSelect("Media Type", [
      { value: "IMAGE", label: "Image" },
      { value: "VIDEO", label: "Video" },
      { value: "REELS", label: "Reel" },
      { value: "STORIES", label: "Story" },
    ]);
    form.appendChild(labeled("Media Type", mediaTypeSelect));

    const carouselRow = document.createElement("div");
    carouselRow.className = "form-checkbox-row";
    const carouselCheckbox = document.createElement("input");
    carouselCheckbox.type = "checkbox";
    carouselCheckbox.className = "form-checkbox";
    carouselCheckbox.id = "field-is-carousel-item";
    const carouselLabel = document.createElement("label");
    carouselLabel.className = "form-checkbox-label";
    carouselLabel.htmlFor = "field-is-carousel-item";
    carouselLabel.textContent = "Carousel Item";
    carouselRow.appendChild(carouselCheckbox);
    carouselRow.appendChild(carouselLabel);
    form.appendChild(carouselRow);

    // Actions
    const actions = document.createElement("div");
    actions.className = "form-actions";
    const executeBtn = document.createElement("button");
    executeBtn.className = "btn btn-primary";
    executeBtn.textContent = "Upload";
    actions.appendChild(executeBtn);
    form.appendChild(actions);

    contentArea.appendChild(form);

    executeBtn.addEventListener("click", async () => {
      const flags: Record<string, string | boolean> = {};
      const igUserId = igUserIdInput.value.trim();
      if (igUserId) flags["ig-user-id"] = igUserId;
      const mediaUrl = mediaUrlInput.value.trim();
      if (mediaUrl) flags["media-url"] = mediaUrl;
      const caption = captionArea.value.trim();
      if (caption) flags["caption"] = caption;
      flags["media-type"] = mediaTypeSelect.value;
      if (carouselCheckbox.checked) flags["is-carousel-item"] = true;

      executeBtn.disabled = true;
      executeBtn.textContent = "Uploading...";
      try {
        const result = await executeFn({
          commandPath: ["ig", "media", "upload"],
          flags,
        });
        renderResult(resultArea, result);
      } finally {
        executeBtn.disabled = false;
        executeBtn.textContent = "Upload";
      }
    });
  }

  // ── Media Status tab ───────────────────────────────────

  function renderStatusTab(): void {
    const form = document.createElement("div");
    form.className = "command-form";

    const creationIdInput = createInput("Creation ID", "Enter creation ID...");
    form.appendChild(labeled("Creation ID", creationIdInput, true));

    const actions = document.createElement("div");
    actions.className = "form-actions";
    const checkBtn = document.createElement("button");
    checkBtn.className = "btn btn-primary";
    checkBtn.textContent = "Check Status";
    actions.appendChild(checkBtn);
    form.appendChild(actions);

    contentArea.appendChild(form);

    checkBtn.addEventListener("click", async () => {
      const creationId = creationIdInput.value.trim();
      if (!creationId) return;

      checkBtn.disabled = true;
      checkBtn.textContent = "Checking...";
      try {
        const result = await executeFn({
          commandPath: ["ig", "media", "status"],
          flags: { "creation-id": creationId },
        });
        renderResult(resultArea, result);
      } finally {
        checkBtn.disabled = false;
        checkBtn.textContent = "Check Status";
      }
    });
  }

  // ── Publish tab ────────────────────────────────────────

  function renderPublishTab(): void {
    // Sub-tab bar for Feed / Reel / Story
    const subTabBar = document.createElement("div");
    subTabBar.className = "subcmd-tabs mt-sm";
    contentArea.appendChild(subTabBar);

    const publishContent = document.createElement("div");
    publishContent.className = "mt-sm";
    contentArea.appendChild(publishContent);

    function renderPublishSubTabs(): void {
      subTabBar.innerHTML = "";
      for (const sub of PUBLISH_SUBTABS) {
        const btn = document.createElement("button");
        btn.className = `subcmd-tab${activePublishSubTab === sub.id ? " active" : ""}`;
        btn.textContent = sub.label;
        btn.addEventListener("click", () => {
          if (activePublishSubTab === sub.id) return;
          activePublishSubTab = sub.id;
          renderPublishSubTabs();
          renderPublishForm(publishContent);
        });
        subTabBar.appendChild(btn);
      }
    }

    function renderPublishForm(target: HTMLElement): void {
      target.innerHTML = "";
      resultArea.innerHTML = "";

      const subDef = PUBLISH_SUBTABS.find((s) => s.id === activePublishSubTab);
      if (!subDef) return;

      const form = document.createElement("div");
      form.className = "command-form";

      const igUserIdInput = createInput("IG User ID", "IG User ID");
      form.appendChild(labeled("IG User ID", igUserIdInput));

      const mediaUrlLabel = activePublishSubTab === "reel" ? "Video URL" : "Media URL";
      const mediaUrlInput = createInput(mediaUrlLabel, "https://...");
      form.appendChild(labeled(mediaUrlLabel, mediaUrlInput, true));

      // Media type select only for Feed
      let mediaTypeSelect: HTMLSelectElement | null = null;
      if (activePublishSubTab === "feed") {
        mediaTypeSelect = createSelect("Media Type", [
          { value: "IMAGE", label: "Image" },
          { value: "VIDEO", label: "Video" },
        ]);
        form.appendChild(labeled("Media Type", mediaTypeSelect));
      }

      const captionArea = createTextarea("Caption", "Write your caption...");
      form.appendChild(labeled("Caption", captionArea, true));

      // Schedule At (optional datetime)
      const scheduleInput = document.createElement("input");
      scheduleInput.className = "form-input";
      scheduleInput.type = "datetime-local";
      scheduleInput.setAttribute("aria-label", "Schedule At");
      const scheduleRow = labeled("Schedule At", scheduleInput);
      const scheduleHelp = document.createElement("div");
      scheduleHelp.className = "form-help text-sm text-muted";
      scheduleHelp.textContent = "Optional. Leave empty to publish immediately.";
      scheduleRow.appendChild(scheduleHelp);
      form.appendChild(scheduleRow);

      // Strict caption checkbox
      const strictRow = document.createElement("div");
      strictRow.className = "form-checkbox-row";
      const strictCheckbox = document.createElement("input");
      strictCheckbox.type = "checkbox";
      strictCheckbox.className = "form-checkbox";
      strictCheckbox.id = `field-strict-${activePublishSubTab}`;
      strictCheckbox.checked = true;
      const strictLabel = document.createElement("label");
      strictLabel.className = "form-checkbox-label";
      strictLabel.htmlFor = `field-strict-${activePublishSubTab}`;
      strictLabel.textContent = "Strict Caption";
      strictRow.appendChild(strictCheckbox);
      strictRow.appendChild(strictLabel);
      form.appendChild(strictRow);

      // Actions
      const actions = document.createElement("div");
      actions.className = "form-actions";
      const publishBtn = document.createElement("button");
      publishBtn.className = "btn btn-primary";
      publishBtn.textContent = `Publish ${subDef.label}`;
      actions.appendChild(publishBtn);
      form.appendChild(actions);

      target.appendChild(form);

      publishBtn.addEventListener("click", async () => {
        const flags: Record<string, string | boolean> = {};
        const igUserId = igUserIdInput.value.trim();
        if (igUserId) flags["ig-user-id"] = igUserId;
        const mediaUrl = mediaUrlInput.value.trim();
        if (mediaUrl) flags["media-url"] = mediaUrl;
        const caption = captionArea.value.trim();
        if (caption) flags["caption"] = caption;
        if (mediaTypeSelect) flags["media-type"] = mediaTypeSelect.value;
        const scheduleAt = scheduleInput.value.trim();
        if (scheduleAt) flags["publish-at"] = scheduleAt;
        if (strictCheckbox.checked) flags["strict"] = true;

        const commandPathMap: Record<PublishSubTabId, string[]> = {
          feed: ["ig", "publish", "feed"],
          reel: ["ig", "publish", "reel"],
          story: ["ig", "publish", "story"],
        };

        publishBtn.disabled = true;
        publishBtn.textContent = "Publishing...";
        try {
          const result = await executeFn({
            commandPath: commandPathMap[activePublishSubTab],
            flags,
          });
          renderResult(resultArea, result);
        } finally {
          publishBtn.disabled = false;
          publishBtn.textContent = `Publish ${subDef.label}`;
        }
      });
    }

    renderPublishSubTabs();
    renderPublishForm(publishContent);
  }

  // ── Schedule tab ───────────────────────────────────────

  function renderScheduleTab(): void {
    const schedSections = document.createElement("div");

    // ── List section ──
    const listSection = document.createElement("div");
    listSection.className = "mt-sm";

    const listHeader = document.createElement("h3");
    listHeader.className = "text-sm";
    listHeader.style.color = "var(--text-primary)";
    listHeader.textContent = "Scheduled Posts";
    listSection.appendChild(listHeader);

    const listActions = document.createElement("div");
    listActions.className = "form-actions";
    const listBtn = document.createElement("button");
    listBtn.className = "btn btn-primary";
    listBtn.textContent = "Fetch Scheduled";
    listActions.appendChild(listBtn);
    listSection.appendChild(listActions);

    const tableContainer = document.createElement("div");
    tableContainer.className = "mt-sm";
    listSection.appendChild(tableContainer);

    schedSections.appendChild(listSection);

    // ── Divider ──
    const divider1 = document.createElement("hr");
    divider1.style.borderColor = "var(--border)";
    divider1.style.margin = "16px 0";
    schedSections.appendChild(divider1);

    // ── Cancel section ──
    const cancelSection = document.createElement("div");

    const cancelHeader = document.createElement("h3");
    cancelHeader.className = "text-sm";
    cancelHeader.style.color = "var(--text-primary)";
    cancelHeader.textContent = "Cancel Scheduled Post";
    cancelSection.appendChild(cancelHeader);

    const cancelIdInput = createInput("Schedule ID", "Enter schedule ID...");
    cancelSection.appendChild(labeled("Schedule ID", cancelIdInput, true));

    const cancelActions = document.createElement("div");
    cancelActions.className = "form-actions";
    const cancelBtn = document.createElement("button");
    cancelBtn.className = "btn btn-secondary";
    cancelBtn.textContent = "Cancel Post";
    cancelActions.appendChild(cancelBtn);
    cancelSection.appendChild(cancelActions);

    schedSections.appendChild(cancelSection);

    // ── Divider ──
    const divider2 = document.createElement("hr");
    divider2.style.borderColor = "var(--border)";
    divider2.style.margin = "16px 0";
    schedSections.appendChild(divider2);

    // ── Retry section ──
    const retrySection = document.createElement("div");

    const retryHeader = document.createElement("h3");
    retryHeader.className = "text-sm";
    retryHeader.style.color = "var(--text-primary)";
    retryHeader.textContent = "Retry Scheduled Post";
    retrySection.appendChild(retryHeader);

    const retryIdInput = createInput("Schedule ID", "Enter schedule ID...");
    retrySection.appendChild(labeled("Schedule ID", retryIdInput, true));

    const retryAtInput = document.createElement("input");
    retryAtInput.className = "form-input";
    retryAtInput.type = "datetime-local";
    retryAtInput.setAttribute("aria-label", "Retry At");
    const retryAtRow = labeled("Retry At", retryAtInput);
    const retryAtHelp = document.createElement("div");
    retryAtHelp.className = "form-help text-sm text-muted";
    retryAtHelp.textContent = "Optional. New publish time for retry.";
    retryAtRow.appendChild(retryAtHelp);
    retrySection.appendChild(retryAtRow);

    const retryActions = document.createElement("div");
    retryActions.className = "form-actions";
    const retryBtn = document.createElement("button");
    retryBtn.className = "btn btn-secondary";
    retryBtn.textContent = "Retry Post";
    retryActions.appendChild(retryBtn);
    retrySection.appendChild(retryActions);

    schedSections.appendChild(retrySection);

    contentArea.appendChild(schedSections);

    // ── Handlers ──

    listBtn.addEventListener("click", async () => {
      listBtn.disabled = true;
      listBtn.textContent = "Fetching...";
      try {
        const result = await executeFn({
          commandPath: ["ig", "publish", "schedule", "list"],
          flags: {},
        });
        renderScheduleListResult(tableContainer, result);
        renderResult(resultArea, result);
      } finally {
        listBtn.disabled = false;
        listBtn.textContent = "Fetch Scheduled";
      }
    });

    cancelBtn.addEventListener("click", async () => {
      const scheduleId = cancelIdInput.value.trim();
      if (!scheduleId) return;

      cancelBtn.disabled = true;
      cancelBtn.textContent = "Canceling...";
      try {
        const result = await executeFn({
          commandPath: ["ig", "publish", "schedule", "cancel"],
          flags: { "schedule-id": scheduleId },
        });
        renderResult(resultArea, result);
      } finally {
        cancelBtn.disabled = false;
        cancelBtn.textContent = "Cancel Post";
      }
    });

    retryBtn.addEventListener("click", async () => {
      const scheduleId = retryIdInput.value.trim();
      if (!scheduleId) return;

      const flags: Record<string, string> = { "schedule-id": scheduleId };
      const retryAt = retryAtInput.value.trim();
      if (retryAt) flags["publish-at"] = retryAt;

      retryBtn.disabled = true;
      retryBtn.textContent = "Retrying...";
      try {
        const result = await executeFn({
          commandPath: ["ig", "publish", "schedule", "retry"],
          flags,
        });
        renderResult(resultArea, result);
      } finally {
        retryBtn.disabled = false;
        retryBtn.textContent = "Retry Post";
      }
    });
  }

  function renderScheduleListResult(
    tableContainer: HTMLElement,
    result: CommandResult
  ): void {
    const data = getData(result);
    const rows: any[] = Array.isArray(data) ? data : data ? [data] : [];

    if (rows.length === 0) {
      tableContainer.innerHTML = `<div class="text-muted mt-sm">No scheduled posts found.</div>`;
      return;
    }

    renderDataTable(tableContainer, rows);
  }

  // ── Caption Validate tab ───────────────────────────────

  function renderCaptionTab(): void {
    const form = document.createElement("div");
    form.className = "command-form";

    const captionArea = createTextarea("Caption", "Enter caption text to validate...");
    form.appendChild(labeled("Caption", captionArea, true));

    const strictRow = document.createElement("div");
    strictRow.className = "form-checkbox-row";
    const strictCheckbox = document.createElement("input");
    strictCheckbox.type = "checkbox";
    strictCheckbox.className = "form-checkbox";
    strictCheckbox.id = "field-caption-strict";
    const strictLabel = document.createElement("label");
    strictLabel.className = "form-checkbox-label";
    strictLabel.htmlFor = "field-caption-strict";
    strictLabel.textContent = "Strict Mode";
    strictRow.appendChild(strictCheckbox);
    strictRow.appendChild(strictLabel);
    form.appendChild(strictRow);

    const actions = document.createElement("div");
    actions.className = "form-actions";
    const validateBtn = document.createElement("button");
    validateBtn.className = "btn btn-primary";
    validateBtn.textContent = "Validate";
    actions.appendChild(validateBtn);
    form.appendChild(actions);

    contentArea.appendChild(form);

    validateBtn.addEventListener("click", async () => {
      const caption = captionArea.value.trim();
      if (!caption) return;

      const flags: Record<string, string | boolean> = { caption };
      if (strictCheckbox.checked) flags["strict"] = true;

      validateBtn.disabled = true;
      validateBtn.textContent = "Validating...";
      try {
        const result = await executeFn({
          commandPath: ["ig", "caption", "validate"],
          flags,
        });
        renderResult(resultArea, result);
      } finally {
        validateBtn.disabled = false;
        validateBtn.textContent = "Validate";
      }
    });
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

  function createTextarea(ariaLabel: string, placeholder: string): HTMLTextAreaElement {
    const textarea = document.createElement("textarea");
    textarea.className = "form-textarea";
    textarea.placeholder = placeholder;
    textarea.setAttribute("aria-label", ariaLabel);
    textarea.rows = 4;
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
      const el = document.createElement("option");
      el.value = opt.value;
      el.textContent = opt.label;
      select.appendChild(el);
    }
    return select;
  }

  function labeled(text: string, control: HTMLElement, required?: boolean): HTMLElement {
    const wrapper = document.createElement("div");
    wrapper.className = "form-row";
    const label = document.createElement("label");
    label.className = "form-label";
    label.textContent = text;
    if (required) {
      const req = document.createElement("span");
      req.style.color = "var(--error)";
      req.textContent = " *";
      label.appendChild(req);
    }
    wrapper.appendChild(label);
    wrapper.appendChild(control);
    return wrapper;
  }

  // ── Init ─────────────────────────────────────────────
  renderTabs();
  renderContent();
}
