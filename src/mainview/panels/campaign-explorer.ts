import type { CommandRequest, CommandResult } from "../../shared/types";
import {
  getCollectionRows,
  getErrorMessage,
  isSuccess,
} from "../components/result-normalizers";
import {
  getActiveProfile,
  getAdAccounts,
  getSelectedAdAccountId,
  subscribe,
} from "../state/account-context";
import { toGraphAccountId } from "../lib/meta-ids";

export type PanelExecuteFn = (request: CommandRequest) => Promise<CommandResult>;

export type BreadcrumbSegment = {
  label: string;
  onClick?: () => void;
};

export type CampaignExplorerControls = {
  setBreadcrumb: (segments: BreadcrumbSegment[]) => void;
};

type Campaign = {
  id: string;
  name?: string;
  effective_status?: string;
  objective?: string;
  created_time?: string;
};

type AdSet = {
  id: string;
  campaign_id: string;
  name?: string;
  effective_status?: string;
  daily_budget?: string;
  lifetime_budget?: string;
  optimization_goal?: string;
  billing_event?: string;
  created_time?: string;
};

type Ad = {
  id: string;
  campaign_id: string;
  adset_id: string;
  name?: string;
  effective_status?: string;
  created_time?: string;
};

type ExplorerState = {
  campaigns: Campaign[];
  adsetsByCampaignId: Map<string, AdSet[]>;
  adsByAdsetId: Map<string, Ad[]>;
  expandedCampaignId: string | null;
  expandedAdsetId: string | null;
  selectedCampaign: Campaign | null;
  selectedAdSet: AdSet | null;
  selectedAd: Ad | null;
  loadingCampaigns: boolean;
  loadingAdsets: Set<string>;
  loadingAds: Set<string>;
  campaignError: string | null;
  adsetErrors: Map<string, string>;
  adErrors: Map<string, string>;
};

const COLUMN_COUNT = 4;

export function renderCampaignExplorerPanel(
  container: HTMLElement,
  executeFn: PanelExecuteFn,
  controls: CampaignExplorerControls
): () => void {
  let disposed = false;
  let contextKey = getContextKey();
  let state = createInitialState();

  const unsubscribe = subscribe(() => {
    if (disposed) return;

    const nextContextKey = getContextKey();
    if (nextContextKey === contextKey) return;

    contextKey = nextContextKey;
    state = createInitialState();
    render();
    void loadCampaigns();
  });

  render();
  void loadCampaigns();

  return () => {
    disposed = true;
    unsubscribe();
    controls.setBreadcrumb([]);
  };

  async function loadCampaigns(force = false): Promise<void> {
    const accountId = toGraphAccountId(getSelectedAdAccountId());
    if (!accountId) {
      state.loadingCampaigns = false;
      state.campaigns = [];
      state.campaignError = null;
      render();
      return;
    }

    if (!force && (state.loadingCampaigns || state.campaigns.length > 0)) {
      return;
    }

    const requestContext = contextKey;
    state.loadingCampaigns = true;
    state.campaignError = null;
    render();

    const result = await executeSilently({
      commandPath: ["api", "get"],
      args: [`/${accountId}/campaigns`],
      flags: {
        fields: "id,name,effective_status,objective,created_time",
        "page-size": 100,
        "follow-next": true,
      },
    }, force);

    if (disposed || requestContext !== contextKey) return;

    state.loadingCampaigns = false;
    if (!isSuccess(result)) {
      state.campaigns = [];
      state.campaignError = getErrorMessage(result) || "Unable to load campaigns.";
      render();
      return;
    }

    state.campaigns = getCollectionRows(result, ["data"])
      .map((row) => row as Campaign)
      .sort((a, b) => sortByCreatedTimeDesc(a.created_time, b.created_time));

    if (
      state.selectedCampaign &&
      !state.campaigns.some((campaign) => campaign.id === state.selectedCampaign?.id)
    ) {
      collapseToRoot();
    }

    render();
  }

  async function loadAdSets(campaign: Campaign, force = false): Promise<void> {
    if (!campaign.id || state.loadingAdsets.has(campaign.id)) return;
    if (!force && state.adsetsByCampaignId.has(campaign.id)) return;

    const requestContext = contextKey;
    state.loadingAdsets.add(campaign.id);
    state.adsetErrors.delete(campaign.id);
    render();

    const result = await executeSilently({
      commandPath: ["api", "get"],
      args: [`/${campaign.id}/adsets`],
      flags: {
        fields: "id,name,campaign_id,effective_status,daily_budget,lifetime_budget,optimization_goal,billing_event,created_time",
        "page-size": 100,
        "follow-next": true,
      },
    }, force);

    if (disposed || requestContext !== contextKey) return;

    state.loadingAdsets.delete(campaign.id);
    if (!isSuccess(result)) {
      state.adsetsByCampaignId.delete(campaign.id);
      state.adsetErrors.set(campaign.id, getErrorMessage(result) || "Unable to load ad sets.");
      render();
      return;
    }

    state.adsetsByCampaignId.set(
      campaign.id,
      getCollectionRows(result, ["data"])
        .map((row) => row as AdSet)
        .sort((a, b) => sortByCreatedTimeDesc(a.created_time, b.created_time))
    );
    render();
  }

  async function loadAds(campaign: Campaign, adSet: AdSet, force = false): Promise<void> {
    if (!adSet.id || state.loadingAds.has(adSet.id)) return;
    if (!force && state.adsByAdsetId.has(adSet.id)) return;

    const requestContext = contextKey;
    state.loadingAds.add(adSet.id);
    state.adErrors.delete(adSet.id);
    render();

    const result = await executeSilently({
      commandPath: ["api", "get"],
      args: [`/${adSet.id}/ads`],
      flags: {
        fields: "id,name,campaign_id,adset_id,effective_status,created_time",
        "page-size": 100,
        "follow-next": true,
      },
    }, force);

    if (disposed || requestContext !== contextKey) return;

    state.loadingAds.delete(adSet.id);
    if (!isSuccess(result)) {
      state.adsByAdsetId.delete(adSet.id);
      state.adErrors.set(adSet.id, getErrorMessage(result) || "Unable to load ads.");
      render();
      return;
    }

    state.adsByAdsetId.set(
      adSet.id,
      getCollectionRows(result, ["data"])
        .map((row) => row as Ad)
        .sort((a, b) => sortByCreatedTimeDesc(a.created_time, b.created_time))
    );
    render();
  }

  function createInitialState(): ExplorerState {
    return {
      campaigns: [],
      adsetsByCampaignId: new Map(),
      adsByAdsetId: new Map(),
      expandedCampaignId: null,
      expandedAdsetId: null,
      selectedCampaign: null,
      selectedAdSet: null,
      selectedAd: null,
      loadingCampaigns: false,
      loadingAdsets: new Set(),
      loadingAds: new Set(),
      campaignError: null,
      adsetErrors: new Map(),
      adErrors: new Map(),
    };
  }

  function getContextKey(): string {
    return `${getActiveProfile() ?? ""}:${getSelectedAdAccountId() ?? ""}`;
  }

  async function executeSilently(request: CommandRequest, bypassCache = false): Promise<CommandResult> {
    return executeFn({
      ...(request as CommandRequest),
      __silent: true,
      __bypassCache: bypassCache,
    } as CommandRequest);
  }

  function collapseToRoot(): void {
    state.expandedCampaignId = null;
    state.expandedAdsetId = null;
    state.selectedCampaign = null;
    state.selectedAdSet = null;
    state.selectedAd = null;
    render();
  }

  function selectCampaign(campaign: Campaign): void {
    state.selectedCampaign = campaign;
    state.selectedAdSet = null;
    state.selectedAd = null;
    state.expandedCampaignId = campaign.id;
    state.expandedAdsetId = null;
    render();

    if (state.adsetErrors.has(campaign.id)) {
      void loadAdSets(campaign, true);
      return;
    }

    void loadAdSets(campaign);
  }

  function toggleCampaign(campaign: Campaign): void {
    if (state.expandedCampaignId === campaign.id) {
      state.expandedCampaignId = null;
      state.expandedAdsetId = null;
      state.selectedCampaign = campaign;
      state.selectedAdSet = null;
      state.selectedAd = null;
      render();
      return;
    }

    selectCampaign(campaign);
  }

  function selectAdSet(campaign: Campaign, adSet: AdSet): void {
    state.selectedCampaign = campaign;
    state.selectedAdSet = adSet;
    state.selectedAd = null;
    state.expandedCampaignId = campaign.id;
    state.expandedAdsetId = adSet.id;
    render();

    if (state.adErrors.has(adSet.id)) {
      void loadAds(campaign, adSet, true);
      return;
    }

    void loadAds(campaign, adSet);
  }

  function toggleAdSet(campaign: Campaign, adSet: AdSet): void {
    if (state.expandedAdsetId === adSet.id) {
      state.expandedAdsetId = null;
      state.selectedCampaign = campaign;
      state.selectedAdSet = adSet;
      state.selectedAd = null;
      render();
      return;
    }

    selectAdSet(campaign, adSet);
  }

  function selectAd(campaign: Campaign, adSet: AdSet, ad: Ad): void {
    state.selectedCampaign = campaign;
    state.selectedAdSet = adSet;
    state.selectedAd = ad;
    state.expandedCampaignId = campaign.id;
    state.expandedAdsetId = adSet.id;
    render();
  }

  function render(): void {
    syncBreadcrumb();

    const selectedAccountId = getSelectedAdAccountId();
    const selectedAccount = getAdAccounts().find((account) => account.id === selectedAccountId);

    const panel = document.createElement("div");
    panel.className = "panel";

    const header = document.createElement("div");
    header.className = "campaign-explorer-header";

    const titleBlock = document.createElement("div");
    const title = document.createElement("h2");
    title.className = "panel-title";
    title.textContent = "Campaign Explorer";
    titleBlock.appendChild(title);

    const subtitle = document.createElement("div");
    subtitle.className = "text-muted text-sm";
    subtitle.textContent = selectedAccount
      ? `${selectedAccount.name} (${selectedAccount.id})`
      : "Select an ad account from the sidebar to browse the hierarchy.";
    titleBlock.appendChild(subtitle);

    const actions = document.createElement("div");
    actions.className = "form-actions";

    const refreshBtn = document.createElement("button");
    refreshBtn.className = "btn btn-secondary";
    refreshBtn.textContent = state.loadingCampaigns ? "Refreshing..." : "Refresh";
    refreshBtn.disabled = state.loadingCampaigns || !selectedAccountId;
    refreshBtn.addEventListener("click", () => {
      state = createInitialState();
      render();
      void loadCampaigns(true);
    });
    actions.appendChild(refreshBtn);

    header.appendChild(titleBlock);
    header.appendChild(actions);
    panel.appendChild(header);

    if (!selectedAccountId) {
      panel.appendChild(renderEmptyMessage("Select an ad account from the sidebar first."));
      container.innerHTML = "";
      container.appendChild(panel);
      return;
    }

    if (state.loadingCampaigns && state.campaigns.length === 0) {
      panel.appendChild(renderLoadingCard("Loading campaigns..."));
      container.innerHTML = "";
      container.appendChild(panel);
      return;
    }

    if (state.campaignError && state.campaigns.length === 0) {
      panel.appendChild(renderErrorCard(state.campaignError, () => {
        void loadCampaigns(true);
      }));
      container.innerHTML = "";
      container.appendChild(panel);
      return;
    }

    if (state.campaigns.length === 0) {
      panel.appendChild(renderEmptyMessage("No campaigns found for the selected account."));
      container.innerHTML = "";
      container.appendChild(panel);
      return;
    }

    panel.appendChild(renderExplorerTable());
    container.innerHTML = "";
    container.appendChild(panel);
  }

  function renderExplorerTable(): HTMLElement {
    const wrapper = document.createElement("div");
    wrapper.className = "data-table-wrapper campaign-explorer-table-wrapper";

    const table = document.createElement("table");
    table.className = "data-table campaign-explorer-table";

    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    for (const label of ["Name", "Status", "Updated", "Details"]) {
      const th = document.createElement("th");
      th.textContent = label;
      headerRow.appendChild(th);
    }
    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    for (const campaign of state.campaigns) {
      tbody.appendChild(renderCampaignRow(campaign));

      if (state.expandedCampaignId !== campaign.id) continue;

      if (state.loadingAdsets.has(campaign.id)) {
        tbody.appendChild(renderMetaRow(1, "Loading ad sets...", true));
        continue;
      }

      const adsetError = state.adsetErrors.get(campaign.id);
      if (adsetError) {
        tbody.appendChild(renderErrorRow(1, adsetError, () => {
          void loadAdSets(campaign, true);
        }));
        continue;
      }

      const adSets = state.adsetsByCampaignId.get(campaign.id) ?? [];
      if (adSets.length === 0) {
        tbody.appendChild(renderMetaRow(1, "No ad sets in this campaign."));
        continue;
      }

      for (const adSet of adSets) {
        tbody.appendChild(renderAdSetRow(campaign, adSet));

        if (state.expandedAdsetId !== adSet.id) continue;

        if (state.loadingAds.has(adSet.id)) {
          tbody.appendChild(renderMetaRow(2, "Loading ads...", true));
          continue;
        }

        const adError = state.adErrors.get(adSet.id);
        if (adError) {
          tbody.appendChild(renderErrorRow(2, adError, () => {
            void loadAds(campaign, adSet, true);
          }));
          continue;
        }

        const ads = state.adsByAdsetId.get(adSet.id) ?? [];
        if (ads.length === 0) {
          tbody.appendChild(renderMetaRow(2, "No ads in this ad set."));
          continue;
        }

        for (const ad of ads) {
          tbody.appendChild(renderAdRow(campaign, adSet, ad));
        }
      }
    }

    table.appendChild(tbody);
    wrapper.appendChild(table);
    return wrapper;
  }

  function renderCampaignRow(campaign: Campaign): HTMLTableRowElement {
    const row = document.createElement("tr");
    row.className = "campaign-explorer-row";
    row.classList.toggle("selected", state.selectedCampaign?.id === campaign.id && !state.selectedAdSet);
    row.addEventListener("click", () => selectCampaign(campaign));

    row.appendChild(
      renderNameCell({
        level: 0,
        kind: "Campaign",
        name: campaign.name || campaign.id,
        expandable: true,
        expanded: state.expandedCampaignId === campaign.id,
        onToggle: () => toggleCampaign(campaign),
      })
    );
    row.appendChild(renderStatusCell(campaign.effective_status));
    row.appendChild(renderUpdatedCell(campaign.created_time));
    row.appendChild(renderTextCell(campaign.objective || "No objective"));
    return row;
  }

  function renderAdSetRow(campaign: Campaign, adSet: AdSet): HTMLTableRowElement {
    const row = document.createElement("tr");
    row.className = "campaign-explorer-row";
    row.classList.toggle("selected", state.selectedAdSet?.id === adSet.id && !state.selectedAd);
    row.addEventListener("click", () => selectAdSet(campaign, adSet));

    row.appendChild(
      renderNameCell({
        level: 1,
        kind: "Ad Set",
        name: adSet.name || adSet.id,
        expandable: true,
        expanded: state.expandedAdsetId === adSet.id,
        onToggle: () => toggleAdSet(campaign, adSet),
      })
    );
    row.appendChild(renderStatusCell(adSet.effective_status));
    row.appendChild(renderUpdatedCell(adSet.created_time));
    row.appendChild(renderTextCell(buildAdSetDetails(adSet)));
    return row;
  }

  function renderAdRow(campaign: Campaign, adSet: AdSet, ad: Ad): HTMLTableRowElement {
    const row = document.createElement("tr");
    row.className = "campaign-explorer-row";
    row.classList.toggle("selected", state.selectedAd?.id === ad.id);
    row.addEventListener("click", () => selectAd(campaign, adSet, ad));

    row.appendChild(
      renderNameCell({
        level: 2,
        kind: "Ad",
        name: ad.name || ad.id,
      })
    );
    row.appendChild(renderStatusCell(ad.effective_status));
    row.appendChild(renderUpdatedCell(ad.created_time));
    row.appendChild(renderTextCell(`Campaign ${ad.campaign_id} | Ad Set ${ad.adset_id}`));
    return row;
  }

  function renderNameCell(config: {
    level: number;
    kind: "Campaign" | "Ad Set" | "Ad";
    name: string;
    expandable?: boolean;
    expanded?: boolean;
    onToggle?: () => void;
  }): HTMLTableCellElement {
    const td = document.createElement("td");
    td.className = "campaign-explorer-name-cell";

    const content = document.createElement("div");
    content.className = "campaign-explorer-name-content";
    content.style.paddingLeft = `${config.level * 24}px`;

    const toggle = document.createElement("button");
    toggle.className = `campaign-explorer-toggle${config.expandable ? "" : " leaf"}`;
    toggle.type = "button";
    toggle.textContent = config.expandable ? (config.expanded ? "▾" : "▸") : "•";
    if (config.expandable && config.onToggle) {
      toggle.addEventListener("click", (event) => {
        event.stopPropagation();
        config.onToggle?.();
      });
    } else {
      toggle.disabled = true;
    }
    content.appendChild(toggle);

    const badge = document.createElement("span");
    badge.className = "campaign-explorer-kind";
    badge.textContent = config.kind;
    content.appendChild(badge);

    const name = document.createElement("span");
    name.className = "campaign-explorer-name";
    name.textContent = config.name;
    content.appendChild(name);

    td.appendChild(content);
    return td;
  }

  function renderStatusCell(status: string | undefined): HTMLTableCellElement {
    const td = document.createElement("td");
    const badge = document.createElement("span");
    const normalized = String(status ?? "").toUpperCase();
    badge.className = `cell-status ${statusClass(normalized)}`.trim();
    badge.textContent = normalized || "UNKNOWN";
    td.appendChild(badge);
    return td;
  }

  function renderUpdatedCell(value: string | undefined): HTMLTableCellElement {
    return renderTextCell(formatDate(value));
  }

  function renderTextCell(text: string): HTMLTableCellElement {
    const td = document.createElement("td");
    td.textContent = text;
    td.title = text;
    return td;
  }

  function renderMetaRow(level: number, message: string, loading = false): HTMLTableRowElement {
    const row = document.createElement("tr");
    row.className = "campaign-explorer-meta-row";
    const cell = document.createElement("td");
    cell.colSpan = COLUMN_COUNT;

    const content = document.createElement("div");
    content.className = "campaign-explorer-meta-content";
    content.style.paddingLeft = `${level * 24 + 14}px`;
    if (loading) {
      const spinner = document.createElement("div");
      spinner.className = "spinner";
      content.appendChild(spinner);
    }

    const text = document.createElement("span");
    text.className = "text-muted";
    text.textContent = message;
    content.appendChild(text);
    cell.appendChild(content);
    row.appendChild(cell);
    return row;
  }

  function renderErrorRow(level: number, message: string, onRetry: () => void): HTMLTableRowElement {
    const row = document.createElement("tr");
    row.className = "campaign-explorer-meta-row";

    const cell = document.createElement("td");
    cell.colSpan = COLUMN_COUNT;

    const content = document.createElement("div");
    content.className = "campaign-explorer-meta-content";
    content.style.paddingLeft = `${level * 24 + 14}px`;

    const text = document.createElement("span");
    text.className = "text-muted";
    text.textContent = message;
    content.appendChild(text);

    const retryBtn = document.createElement("button");
    retryBtn.className = "btn btn-sm btn-secondary";
    retryBtn.type = "button";
    retryBtn.textContent = "Retry";
    retryBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      onRetry();
    });
    content.appendChild(retryBtn);

    cell.appendChild(content);
    row.appendChild(cell);
    return row;
  }

  function renderLoadingCard(message: string): HTMLElement {
    const card = document.createElement("div");
    card.className = "campaign-explorer-card";
    card.innerHTML = `<div class="flex items-center gap-sm"><div class="spinner"></div><span class="text-muted">${message}</span></div>`;
    return card;
  }

  function renderErrorCard(message: string, onRetry: () => void): HTMLElement {
    const card = document.createElement("div");
    card.className = "campaign-explorer-card";

    const messageEl = document.createElement("div");
    messageEl.className = "text-muted";
    messageEl.textContent = message;
    card.appendChild(messageEl);

    const retryBtn = document.createElement("button");
    retryBtn.className = "btn btn-secondary mt-md";
    retryBtn.type = "button";
    retryBtn.textContent = "Retry";
    retryBtn.addEventListener("click", onRetry);
    card.appendChild(retryBtn);

    return card;
  }

  function renderEmptyMessage(message: string): HTMLElement {
    const card = document.createElement("div");
    card.className = "campaign-explorer-card text-muted";
    card.textContent = message;
    return card;
  }

  function buildAdSetDetails(adSet: AdSet): string {
    const parts: string[] = [];
    const budget = adSet.daily_budget || adSet.lifetime_budget;
    if (budget) {
      parts.push(adSet.daily_budget ? `Daily budget ${adSet.daily_budget}` : `Lifetime budget ${adSet.lifetime_budget}`);
    }
    if (adSet.optimization_goal) {
      parts.push(`Optimization ${adSet.optimization_goal}`);
    }
    if (adSet.billing_event) {
      parts.push(`Billing ${adSet.billing_event}`);
    }
    return parts.join(" | ") || "No ad set details";
  }

  function formatDate(value: string | undefined): string {
    if (!value) return "";
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
  }

  function sortByCreatedTimeDesc(a: string | undefined, b: string | undefined): number {
    const aTime = Date.parse(String(a ?? "")) || 0;
    const bTime = Date.parse(String(b ?? "")) || 0;
    return bTime - aTime;
  }

  function statusClass(status: string): string {
    if (status.includes("ACTIVE")) return "active";
    if (status.includes("PAUSED")) return "paused";
    if (status.includes("DELETED") || status.includes("ARCHIVED")) return "deleted";
    return "";
  }

  function syncBreadcrumb(): void {
    const segments: BreadcrumbSegment[] = [
      {
        label: "Campaign Explorer",
        onClick: () => collapseToRoot(),
      },
    ];

    if (state.selectedCampaign) {
      segments.push({
        label: state.selectedCampaign.name || state.selectedCampaign.id,
        onClick: () => {
          if (!state.selectedCampaign) return;
          state.selectedAdSet = null;
          state.selectedAd = null;
          state.expandedCampaignId = state.selectedCampaign?.id ?? null;
          state.expandedAdsetId = null;
          render();
        },
      });
    }

    if (state.selectedAdSet) {
      segments.push({
        label: state.selectedAdSet.name || state.selectedAdSet.id,
        onClick: () => {
          if (!state.selectedCampaign || !state.selectedAdSet) return;
          state.selectedAd = null;
          state.expandedCampaignId = state.selectedCampaign.id;
          state.expandedAdsetId = state.selectedAdSet.id;
          render();
        },
      });
    }

    if (state.selectedAd) {
      segments.push({
        label: state.selectedAd.name || state.selectedAd.id,
        onClick: () => {
          if (!state.selectedCampaign || !state.selectedAdSet || !state.selectedAd) return;
          selectAd(state.selectedCampaign, state.selectedAdSet, state.selectedAd);
        },
      });
    }

    controls.setBreadcrumb(segments);
  }
}
