import type { CommandRequest, CommandResult } from "../../shared/types";
import {
  getCollectionRows,
  getErrorMessage,
  isSuccess,
  parseEnvelopeLines,
} from "../components/result-normalizers";
import {
  getActiveProfile,
  getAdAccounts,
  getSelectedAdAccountId,
  subscribe,
} from "../state/account-context";
import { toGraphAccountId, toNumericAccountId } from "../lib/meta-ids";
import { iconRefresh, iconCalendar } from "../lib/icons";

export type PanelExecuteFn = (request: CommandRequest) => Promise<CommandResult>;
export type ExportFn = (data: string, format: string, name: string) => Promise<void>;

// ── Period definitions ──────────────────────────────────

type PeriodOption = {
  label: string;
  value: string;
  days: number;
};

const PERIODS: PeriodOption[] = [
  { label: "7 Days", value: "last_7d", days: 7 },
  { label: "30 Days", value: "last_30d", days: 30 },
];

// ── Metric definitions ──────────────────────────────────

type MetricDef = {
  key: string;
  label: string;
  format: "currency" | "number" | "percent" | "ratio";
  compute?: (row: any) => number | null;
};

const METRICS: MetricDef[] = [
  { key: "spend", label: "Spend", format: "currency" },
  { key: "impressions", label: "Impressions", format: "number" },
  { key: "clicks", label: "Clicks", format: "number" },
  { key: "reach", label: "Reach", format: "number" },
  {
    key: "ctr",
    label: "CTR",
    format: "percent",
    compute: (r) => {
      const clicks = num(r.clicks);
      const impr = num(r.impressions);
      return impr > 0 ? (clicks / impr) * 100 : null;
    },
  },
  {
    key: "cpm",
    label: "CPM",
    format: "currency",
    compute: (r) => {
      const spend = num(r.spend);
      const impr = num(r.impressions);
      return impr > 0 ? (spend / impr) * 1000 : null;
    },
  },
  {
    key: "cpc",
    label: "CPC",
    format: "currency",
    compute: (r) => {
      const spend = num(r.spend);
      const clicks = num(r.clicks);
      return clicks > 0 ? spend / clicks : null;
    },
  },
  {
    key: "frequency",
    label: "Frequency",
    format: "ratio",
    compute: (r) => {
      const impr = num(r.impressions);
      const reach = num(r.reach);
      return reach > 0 ? impr / reach : null;
    },
  },
];

// ── Derived mini-chart definitions ──────────────────────

type DerivedChartDef = {
  key: string;
  label: string;
  color: string;
  format: MetricDef["format"];
  compute: (row: any) => number | null;
};

const DERIVED_CHARTS: DerivedChartDef[] = [
  {
    key: "cpm",
    label: "CPM",
    color: "#60a5fa",
    format: "currency",
    compute: (r) => {
      const s = num(r.spend), i = num(r.impressions);
      return i > 0 ? (s / i) * 1000 : null;
    },
  },
  {
    key: "cpc",
    label: "CPC",
    color: "#f472b6",
    format: "currency",
    compute: (r) => {
      const s = num(r.spend), c = num(r.clicks);
      return c > 0 ? s / c : null;
    },
  },
  {
    key: "ctr",
    label: "CTR",
    color: "#34d399",
    format: "percent",
    compute: (r) => {
      const c = num(r.clicks), i = num(r.impressions);
      return i > 0 ? (c / i) * 100 : null;
    },
  },
  {
    key: "frequency",
    label: "Frequency",
    color: "#fbbf24",
    format: "ratio",
    compute: (r) => {
      const i = num(r.impressions), reach = num(r.reach);
      return reach > 0 ? i / reach : null;
    },
  },
];

// ── Combined chart line definitions ─────────────────────

const CHART_LINES = [
  { key: "impressions", label: "Impressions", color: "#34d399" },
  { key: "clicks", label: "Clicks", color: "#fbbf24" },
  { key: "reach", label: "Reach", color: "#a78bfa" },
];

// ── State ───────────────────────────────────────────────

type InsightsState = {
  period: PeriodOption;
  customRange: { since: string; until: string } | null;
  loading: boolean;
  error: string | null;
  dailyRows: any[];
  adRows: any[];
  loadingAds: boolean;
  adsError: string | null;
  adsetTargeting: Map<string, string[]>;
  loadingTargeting: boolean;
  targetingError: string | null;
  datePopoverOpen: boolean;
};

// ── Main render ─────────────────────────────────────────

export function renderInsightsPanel(
  container: HTMLElement,
  executeFn: PanelExecuteFn,
  exportFn?: ExportFn,
): () => void {
  let disposed = false;
  let contextKey = getContextKey();

  const state: InsightsState = {
    period: PERIODS[0],
    customRange: null,
    loading: false,
    error: null,
    dailyRows: [],
    adRows: [],
    loadingAds: false,
    adsError: null,
    adsetTargeting: new Map(),
    loadingTargeting: false,
    targetingError: null,
    datePopoverOpen: false,
  };

  const unsubscribe = subscribe(() => {
    if (disposed) return;
    const next = getContextKey();
    if (next === contextKey) return;
    contextKey = next;
    state.dailyRows = [];
    state.adRows = [];
    state.error = null;
    state.adsError = null;
    state.adsetTargeting = new Map();
    state.targetingError = null;
    state.datePopoverOpen = false;
    render();
    void fetchAll();
  });

  render();
  void fetchAll();

  return () => {
    disposed = true;
    unsubscribe();
  };

  // ── Data fetching ───────────────────────────────────

  async function executeSilently(request: CommandRequest): Promise<CommandResult> {
    return executeFn({ ...request, __silent: true } as CommandRequest);
  }

  function buildDailyParams(): string {
    const parts = ["time_increment=1"];
    if (state.customRange) {
      parts.push(`time_range={"since":"${state.customRange.since}","until":"${state.customRange.until}"}`);
    } else {
      parts.push(`date_preset=${state.period.value}`);
    }
    return parts.join(",");
  }

  function buildDateFlags(): Record<string, string> {
    if (state.customRange) {
      return {
        "time-range": `${state.customRange.since}:${state.customRange.until}`,
      };
    }
    return { "date-preset": state.period.value };
  }

  async function fetchAll(): Promise<void> {
    const numericId = toNumericAccountId(getSelectedAdAccountId());
    const graphId = toGraphAccountId(getSelectedAdAccountId());
    if (!numericId || !graphId) {
      state.loading = false;
      state.loadingAds = false;
      state.loadingTargeting = false;
      render();
      return;
    }

    const requestContext = contextKey;
    state.loading = true;
    state.loadingAds = true;
    state.loadingTargeting = true;
    state.error = null;
    state.adsError = null;
    state.targetingError = null;
    render();

    const dailyParams = buildDailyParams();
    const dateFlags = buildDateFlags();

    // Fire all 3 requests in parallel
    const [dailyResult, adResult, targetingResult] = await Promise.allSettled([
      // Fetch 1: Daily metrics via raw Graph API
      executeSilently({
        commandPath: ["api", "get"],
        args: [`/${graphId}/insights`],
        flags: {
          fields: "spend,impressions,clicks,reach,ctr,cpm,cpc,frequency",
          params: dailyParams,
          "follow-next": true,
        },
        globalFlags: { output: "json" },
      }),
      // Fetch 2: Ad-level insights
      executeSilently({
        commandPath: ["insights", "run"],
        flags: {
          "account-id": numericId,
          level: "ad",
          "metric-pack": "basic",
          ...dateFlags,
        },
        globalFlags: { output: "json" },
      }),
      // Fetch 3: Adset targeting (countries)
      executeSilently({
        commandPath: ["api", "get"],
        args: [`/${graphId}/adsets`],
        flags: { fields: "id,name,targeting", "page-size": "100", "follow-next": true },
        globalFlags: { output: "json" },
      }),
    ]);

    if (disposed || requestContext !== contextKey) return;

    // Process daily rows
    state.loading = false;
    if (dailyResult.status === "fulfilled") {
      const result = dailyResult.value;
      if (isSuccess(result)) {
        state.dailyRows = normalizeInsightsRows(result).sort(
          (a, b) => String(a.date_start || "").localeCompare(String(b.date_start || ""))
        );
      } else {
        state.error = getErrorMessage(result) || "Failed to load insights.";
        state.dailyRows = [];
      }
    } else {
      state.error = dailyResult.reason?.message || "Failed to load insights.";
      state.dailyRows = [];
    }

    // Process ad rows
    state.loadingAds = false;
    if (adResult.status === "fulfilled") {
      const result = adResult.value;
      if (isSuccess(result)) {
        state.adRows = normalizeInsightsRows(result).sort(
          (a, b) => num(b.spend) - num(a.spend)
        );
      } else {
        state.adsError = getErrorMessage(result) || "Failed to load ad insights.";
        state.adRows = [];
      }
    } else {
      state.adsError = adResult.reason?.message || "Failed to load ad insights.";
      state.adRows = [];
    }

    // Process targeting
    state.loadingTargeting = false;
    if (targetingResult.status === "fulfilled") {
      const result = targetingResult.value;
      if (isSuccess(result)) {
        state.adsetTargeting = processTargeting(result);
      } else {
        state.targetingError = getErrorMessage(result) || "Failed to load targeting.";
      }
    } else {
      state.targetingError = targetingResult.reason?.message || "Failed to load targeting.";
    }

    render();
  }

  function processTargeting(result: CommandResult): Map<string, string[]> {
    const map = new Map<string, string[]>();
    const rows = getCollectionRows(result, ["data"]);
    for (const row of rows) {
      if (!row || !row.id) continue;
      const countries = row.targeting?.geo_locations?.countries;
      if (Array.isArray(countries) && countries.length > 0) {
        map.set(String(row.id), countries);
      }
    }
    return map;
  }

  // ── Render ──────────────────────────────────────────

  function render(): void {
    const selectedAccountId = getSelectedAdAccountId();
    const selectedAccount = getAdAccounts().find((a) => a.id === selectedAccountId);
    const currSym = getCurrencySymbol(selectedAccount?.currency || "USD");

    container.innerHTML = "";

    const panel = el("div", "insights-dashboard");

    // ── Header ────────────────────────────────────────
    const header = el("div", "insights-header");

    const titleBlock = el("div", "insights-title-block");
    const title = el("h2", "panel-title");
    title.textContent = "Insights";
    titleBlock.appendChild(title);

    if (selectedAccount) {
      const subtitle = el("div", "insights-subtitle");
      subtitle.textContent = selectedAccount.name;
      titleBlock.appendChild(subtitle);
    }

    header.appendChild(titleBlock);

    // Period controls
    const controls = el("div", "insights-controls");

    // Period pills
    const pills = el("div", "insights-period-pills");
    for (const period of PERIODS) {
      const pill = el("button", `insights-pill${state.customRange === null && state.period.value === period.value ? " active" : ""}`);
      pill.textContent = period.label;
      pill.addEventListener("click", () => {
        state.period = period;
        state.customRange = null;
        state.datePopoverOpen = false;
        render();
        void fetchAll();
      });
      pills.appendChild(pill);
    }
    controls.appendChild(pills);

    // Date range trigger (calendar icon + popover)
    const dateTrigger = el("div", "insights-date-trigger");

    if (state.customRange) {
      const dateLabel = el("span", "insights-date-label");
      dateLabel.textContent = `${state.customRange.since} → ${state.customRange.until}`;
      dateTrigger.appendChild(dateLabel);
    }

    const calBtn = document.createElement("button") as HTMLButtonElement;
    calBtn.type = "button";
    calBtn.className = `insights-icon-btn${state.customRange ? " active" : ""}`;
    calBtn.title = "Custom date range";
    calBtn.innerHTML = iconCalendar(20);
    calBtn.addEventListener("click", () => {
      state.datePopoverOpen = !state.datePopoverOpen;
      render();
    });
    dateTrigger.appendChild(calBtn);

    if (state.datePopoverOpen) {
      const popover = el("div", "insights-date-popover");

      const row = el("div", "insights-date-popover-row");
      const sinceInput = document.createElement("input") as HTMLInputElement;
      sinceInput.type = "date";
      sinceInput.className = "insights-date-input";
      sinceInput.title = "Start date";
      const untilInput = document.createElement("input") as HTMLInputElement;
      untilInput.type = "date";
      untilInput.className = "insights-date-input";
      untilInput.title = "End date";

      if (state.customRange) {
        sinceInput.value = state.customRange.since;
        untilInput.value = state.customRange.until;
      }

      const dateSep = el("span", "insights-date-sep");
      dateSep.textContent = "to";
      row.appendChild(sinceInput);
      row.appendChild(dateSep);
      row.appendChild(untilInput);
      popover.appendChild(row);

      const actions = el("div", "insights-date-popover-actions");
      const applyBtn = el("button", "btn btn-sm btn-primary") as HTMLButtonElement;
      applyBtn.textContent = "Apply";
      applyBtn.addEventListener("click", () => {
        if (sinceInput.value && untilInput.value) {
          state.customRange = { since: sinceInput.value, until: untilInput.value };
          state.datePopoverOpen = false;
          render();
          void fetchAll();
        }
      });
      actions.appendChild(applyBtn);
      popover.appendChild(actions);

      dateTrigger.appendChild(popover);

      // Dismiss on click outside or Escape
      requestAnimationFrame(() => {
        const onClickOutside = (e: MouseEvent) => {
          if (!dateTrigger.contains(e.target as Node)) {
            state.datePopoverOpen = false;
            cleanup();
            render();
          }
        };
        const onEscape = (e: KeyboardEvent) => {
          if (e.key === "Escape") {
            state.datePopoverOpen = false;
            cleanup();
            render();
          }
        };
        const cleanup = () => {
          document.removeEventListener("mousedown", onClickOutside);
          document.removeEventListener("keydown", onEscape);
        };
        document.addEventListener("mousedown", onClickOutside);
        document.addEventListener("keydown", onEscape);
      });
    }

    controls.appendChild(dateTrigger);

    // Refresh button
    const refreshBtn = document.createElement("button") as HTMLButtonElement;
    refreshBtn.type = "button";
    refreshBtn.className = `insights-icon-btn${state.loading ? " loading" : ""}`;
    refreshBtn.title = "Refresh";
    refreshBtn.innerHTML = iconRefresh(20);
    refreshBtn.disabled = state.loading;
    refreshBtn.addEventListener("click", () => void fetchAll());
    controls.appendChild(refreshBtn);

    header.appendChild(controls);
    panel.appendChild(header);

    // ── No account selected ───────────────────────────
    if (!selectedAccountId) {
      const empty = el("div", "insights-empty");
      empty.textContent = "Select an ad account from the sidebar to view insights.";
      panel.appendChild(empty);
      container.appendChild(panel);
      return;
    }

    // ── Loading state ─────────────────────────────────
    if (state.loading && state.dailyRows.length === 0) {
      const loader = el("div", "insights-loader");
      const spinner = el("div", "spinner");
      const text = el("span", "text-muted");
      text.textContent = "Loading insights...";
      loader.appendChild(spinner);
      loader.appendChild(text);
      panel.appendChild(loader);
      container.appendChild(panel);
      return;
    }

    // ── Error state ───────────────────────────────────
    if (state.error && state.dailyRows.length === 0) {
      const errCard = el("div", "insights-error-card");
      const errMsg = el("div");
      errMsg.textContent = state.error;
      errCard.appendChild(errMsg);
      const retryBtn = el("button", "btn btn-secondary mt-md");
      retryBtn.textContent = "Retry";
      retryBtn.addEventListener("click", () => void fetchAll());
      errCard.appendChild(retryBtn);
      panel.appendChild(errCard);
      container.appendChild(panel);
      return;
    }

    // ── KPI Cards ─────────────────────────────────────
    const kpiGrid = el("div", "insights-kpi-grid");
    const totals = aggregateRows(state.dailyRows);

    for (const metric of METRICS) {
      const value = metric.compute ? metric.compute(totals) : num(totals[metric.key]);
      if (value === null || (value === 0 && metric.key !== "spend")) continue;
      kpiGrid.appendChild(renderKpiCard(metric, value, currSym));
    }
    panel.appendChild(kpiGrid);

    // ── Combined Chart ────────────────────────────────
    if (state.dailyRows.length > 1) {
      const chartSection = el("div", "insights-chart-section");

      const chartHeader = el("div", "insights-chart-header");
      const chartTitle = el("div", "insights-section-title");
      chartTitle.textContent = "Performance Overview";
      chartHeader.appendChild(chartTitle);

      // Legend
      const legend = el("div", "insights-chart-legend");
      // Spend legend
      const spendLegend = el("span", "insights-legend-item");
      const spendDot = el("span", "insights-legend-dot");
      spendDot.style.backgroundColor = "#5b8def";
      spendLegend.appendChild(spendDot);
      spendLegend.appendChild(document.createTextNode("Spend"));
      legend.appendChild(spendLegend);
      // Line legends
      for (const line of CHART_LINES) {
        const item = el("span", "insights-legend-item");
        const dot = el("span", "insights-legend-dot");
        dot.style.backgroundColor = line.color;
        item.appendChild(dot);
        item.appendChild(document.createTextNode(line.label));
        legend.appendChild(item);
      }
      chartHeader.appendChild(legend);
      chartSection.appendChild(chartHeader);

      const canvas = document.createElement("canvas");
      canvas.className = "insights-chart-canvas";
      canvas.style.height = "260px";
      chartSection.appendChild(canvas);
      panel.appendChild(chartSection);

      requestAnimationFrame(() => drawCombinedChart(canvas, state.dailyRows, currSym));
    }

    // ── Derived Metric Mini-Charts ────────────────────
    if (state.dailyRows.length > 1) {
      const derivedGrid = el("div", "insights-derived-grid");

      for (const chart of DERIVED_CHARTS) {
        const card = el("div", "insights-derived-card");

        const header = el("div", "insights-derived-header");
        const label = el("span", "insights-derived-label");
        label.textContent = chart.label;
        header.appendChild(label);

        // Show latest value
        const latestRow = state.dailyRows[state.dailyRows.length - 1];
        const latestVal = chart.compute(latestRow);
        if (latestVal !== null) {
          const valEl = el("span", "insights-derived-value");
          valEl.textContent = formatValue(latestVal, chart.format, currSym);
          header.appendChild(valEl);
        }

        card.appendChild(header);

        const canvas = document.createElement("canvas");
        canvas.className = "insights-derived-canvas";
        canvas.style.height = "160px";
        card.appendChild(canvas);
        derivedGrid.appendChild(card);

        requestAnimationFrame(() =>
          drawMetricChart(canvas, state.dailyRows, chart.key, chart.format, chart.color, chart.compute, currSym)
        );
      }

      panel.appendChild(derivedGrid);
    }

    // ── Active Ads Table ──────────────────────────────
    const adsSection = el("div", "insights-ads-section");
    const adsSectionHeader = el("div", "insights-section-header");
    const adsTitle = el("div", "insights-section-title");
    adsTitle.textContent = "Ad Performance";
    adsSectionHeader.appendChild(adsTitle);

    if (exportFn && state.adRows.length > 0) {
      const exportBtn = el("button", "btn btn-sm btn-secondary");
      exportBtn.textContent = "Export CSV";
      exportBtn.addEventListener("click", async () => {
        const csv = toCsv(state.adRows);
        await exportFn(csv, "csv", "insights-ads-export");
      });
      adsSectionHeader.appendChild(exportBtn);
    }

    adsSection.appendChild(adsSectionHeader);

    if (state.loadingAds) {
      const loader = el("div", "insights-loader");
      const spinner = el("div", "spinner");
      const text = el("span", "text-muted");
      text.textContent = "Loading ad data...";
      loader.appendChild(spinner);
      loader.appendChild(text);
      adsSection.appendChild(loader);
    } else if (state.adsError) {
      const errEl = el("div", "text-sm text-error");
      errEl.textContent = state.adsError;
      adsSection.appendChild(errEl);
    } else if (state.adRows.length === 0) {
      const emptyEl = el("div", "insights-empty-sm");
      emptyEl.textContent = "No active ads in this period.";
      adsSection.appendChild(emptyEl);
    } else {
      adsSection.appendChild(renderAdsTable(state.adRows, currSym));
    }

    panel.appendChild(adsSection);
    container.appendChild(panel);
  }

  // ── KPI Card ────────────────────────────────────────

  function renderKpiCard(metric: MetricDef, value: number, sym: string): HTMLElement {
    const card = el("div", "insights-kpi-card");

    const valueEl = el("div", "insights-kpi-value");
    valueEl.textContent = formatValue(value, metric.format, sym);

    const labelEl = el("div", "insights-kpi-label");
    labelEl.textContent = metric.label;

    card.appendChild(valueEl);
    card.appendChild(labelEl);
    return card;
  }

  // ── Combined Chart (bars + lines, dual Y-axis) ─────

  function drawCombinedChart(canvas: HTMLCanvasElement, rows: any[], sym: string): void {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const style = getComputedStyle(document.documentElement);
    const accentColor = style.getPropertyValue("--accent").trim() || "#5b8def";
    const borderColor = style.getPropertyValue("--border-subtle").trim() || "#2a2e44";
    const textMuted = style.getPropertyValue("--text-muted").trim() || "#6b7280";
    const textPrimary = style.getPropertyValue("--text-primary").trim() || "#e8eaed";
    const textSecondary = style.getPropertyValue("--text-secondary").trim() || "#9ba1b0";
    const surfaceBg = style.getPropertyValue("--bg-surface").trim() || "#222538";

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const W = rect.width;
    const H = rect.height;
    const PAD_LEFT = 60;
    const PAD_RIGHT = 24;
    const PAD_TOP = 16;
    const PAD_BOTTOM = 32;
    const chartW = W - PAD_LEFT - PAD_RIGHT;
    const chartH = H - PAD_TOP - PAD_BOTTOM;

    // Extract data
    const spendValues = rows.map((r) => num(r.spend));
    const maxSpend = Math.max(...spendValues, 1);

    const nonClickVals = CHART_LINES.filter(l => l.key !== "clicks").flatMap(l => rows.map(r => num(r[l.key])));
    const maxCount = Math.max(...nonClickVals, 1);
    const maxClicks = Math.max(...rows.map(r => num(r.clicks)), 1);

    const lineData: { key: string; color: string; label: string; values: number[]; max: number }[] = CHART_LINES.map((l) => {
      const values = rows.map((r) => num(r[l.key]));
      const max = l.key === "clicks" ? maxClicks : maxCount;
      return { key: l.key, color: l.color, label: l.label, values, max };
    });

    const labels = rows.map((r) => {
      const d = String(r.date_start || "");
      const parts = d.split("-");
      return parts.length >= 3 ? `${parts[1]}/${parts[2]}` : d;
    });

    // Background
    ctx.fillStyle = surfaceBg;
    ctx.beginPath();
    roundRect(ctx, 0, 0, W, H, 8);
    ctx.fill();

    // Grid lines
    const gridLines = 4;
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    for (let i = 0; i <= gridLines; i++) {
      const y = PAD_TOP + (chartH / gridLines) * i;
      ctx.beginPath();
      ctx.moveTo(PAD_LEFT, y);
      ctx.lineTo(PAD_LEFT + chartW, y);
      ctx.stroke();

      // Left Y-axis (spend / currency)
      const gridVal = maxSpend - (maxSpend / gridLines) * i;
      ctx.fillStyle = textMuted;
      ctx.font = "11px -apple-system, sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(formatCompact(gridVal, sym), PAD_LEFT - 8, y + 4);

    }
    ctx.setLineDash([]);

    if (spendValues.length === 0) return;

    const barCount = spendValues.length;
    const gap = Math.max(2, Math.min(6, chartW / barCount * 0.2));
    const barWidth = (chartW - gap * (barCount + 1)) / barCount;

    // Bars (spend)
    for (let i = 0; i < barCount; i++) {
      const x = PAD_LEFT + gap + i * (barWidth + gap);
      const barH = (spendValues[i] / maxSpend) * chartH;
      const y = PAD_TOP + chartH - barH;

      const grad = ctx.createLinearGradient(x, y, x, PAD_TOP + chartH);
      grad.addColorStop(0, accentColor);
      grad.addColorStop(1, hexToRgba(accentColor, 0.3));
      ctx.fillStyle = grad;

      ctx.beginPath();
      roundRect(ctx, x, y, barWidth, barH, Math.min(3, barWidth / 2));
      ctx.fill();

      // X-axis labels
      if (barCount <= 14 || i % Math.ceil(barCount / 14) === 0 || i === barCount - 1) {
        ctx.fillStyle = textMuted;
        ctx.font = "10px -apple-system, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(labels[i], x + barWidth / 2, H - 6);
      }
    }

    // Lines (impressions, clicks, reach) — each scaled to its own max
    for (const line of lineData) {
      ctx.strokeStyle = line.color;
      ctx.lineWidth = 2;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.beginPath();
      for (let i = 0; i < barCount; i++) {
        const x = PAD_LEFT + gap + i * (barWidth + gap) + barWidth / 2;
        const y = PAD_TOP + chartH - (line.values[i] / line.max) * chartH;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Dots at each data point
      ctx.fillStyle = line.color;
      for (let i = 0; i < barCount; i++) {
        const x = PAD_LEFT + gap + i * (barWidth + gap) + barWidth / 2;
        const y = PAD_TOP + chartH - (line.values[i] / line.max) * chartH;
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // ── Hover tooltip with haptic pop ──
    const section = canvas.parentElement;
    if (section) {
      section.style.position = "relative";

      const tip = document.createElement("div");
      Object.assign(tip.style, {
        position: "absolute", pointerEvents: "none", zIndex: "10",
        background: surfaceBg, border: `1px solid ${borderColor}`,
        borderRadius: "8px", padding: "10px 12px",
        boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
        fontSize: "11px", minWidth: "140px",
        opacity: "0", transform: "translate(-50%, 0) scale(0.96)",
        transition: "transform 0.18s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.12s ease-out",
        willChange: "transform, opacity",
      });
      section.appendChild(tip);

      const snap = document.createElement("div");
      Object.assign(snap.style, {
        position: "absolute", width: "1px", pointerEvents: "none", zIndex: "5",
        background: hexToRgba(accentColor, 0.2), opacity: "0",
        transition: "opacity 0.1s ease-out",
      });
      section.appendChild(snap);

      const oL = canvas.offsetLeft;
      const oT = canvas.offsetTop;
      let prevIdx = -1;

      canvas.addEventListener("mousemove", (e: MouseEvent) => {
        const mx = e.clientX - canvas.getBoundingClientRect().left;
        if (mx < PAD_LEFT || mx > PAD_LEFT + chartW) { hide(); return; }

        let ci = -1, best = Infinity;
        for (let i = 0; i < barCount; i++) {
          const d = Math.abs(PAD_LEFT + gap + i * (barWidth + gap) + barWidth / 2 - mx);
          if (d < best) { best = d; ci = i; }
        }
        if (ci < 0 || best > barWidth + gap) { hide(); return; }

        const bx = oL + PAD_LEFT + gap + ci * (barWidth + gap) + barWidth / 2;

        // Snap line
        snap.style.left = `${bx}px`;
        snap.style.top = `${oT + PAD_TOP}px`;
        snap.style.height = `${chartH}px`;
        snap.style.opacity = "1";

        // Rebuild content only when bar changes
        if (ci !== prevIdx) {
          prevIdx = ci;
          const row = rows[ci];
          let h = `<div style="font-weight:600;margin-bottom:6px;padding-bottom:5px;border-bottom:1px solid ${borderColor};color:${textPrimary};text-align:center">${labels[ci]}</div>`;
          h += mkRow(accentColor, "Spend", formatValue(num(row.spend), "currency", sym));
          for (const l of lineData) h += mkRow(l.color, l.label, formatCompactCount(l.values[ci]));
          tip.innerHTML = h;
        }

        tip.style.left = `${bx}px`;
        tip.style.top = `${oT + PAD_TOP + 8}px`;
        if (tip.style.opacity !== "1") {
          void tip.offsetHeight; // reflow to trigger transition
          tip.style.opacity = "1";
          tip.style.transform = "translate(-50%, 0) scale(1)";
        }
      });

      canvas.addEventListener("mouseleave", hide);

      function hide() {
        if (prevIdx === -1) return;
        prevIdx = -1;
        tip.style.opacity = "0";
        tip.style.transform = "translate(-50%, 0) scale(0.96)";
        snap.style.opacity = "0";
      }

      function mkRow(c: string, lbl: string, val: string): string {
        return `<div style="display:flex;justify-content:space-between;align-items:center;margin:3px 0;gap:16px"><span style="display:flex;align-items:center;gap:5px;color:${textSecondary}"><span style="width:6px;height:6px;border-radius:50%;background:${c};flex-shrink:0"></span>${lbl}</span><span style="font-variant-numeric:tabular-nums;font-weight:500;color:${textPrimary}">${val}</span></div>`;
      }
    }
  }

  // ── Mini Area Chart for derived metrics ────────────

  function drawMetricChart(
    canvas: HTMLCanvasElement,
    rows: any[],
    _key: string,
    format: MetricDef["format"],
    color: string,
    computeFn: (row: any) => number | null,
    sym: string,
  ): void {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const style = getComputedStyle(document.documentElement);
    const textMuted = style.getPropertyValue("--text-muted").trim() || "#6b7280";
    const surfaceBg = style.getPropertyValue("--bg-surface").trim() || "#222538";

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const W = rect.width;
    const H = rect.height;
    const PAD_LEFT = 40;
    const PAD_RIGHT = 12;
    const PAD_TOP = 8;
    const PAD_BOTTOM = 24;
    const chartW = W - PAD_LEFT - PAD_RIGHT;
    const chartH = H - PAD_TOP - PAD_BOTTOM;

    const values = rows.map((r) => computeFn(r) ?? 0);
    const maxVal = Math.max(...values, 0.01);

    const labels = rows.map((r) => {
      const d = String(r.date_start || "");
      const parts = d.split("-");
      return parts.length >= 3 ? `${parts[1]}/${parts[2]}` : d;
    });

    // Background (transparent — card already has bg)
    ctx.clearRect(0, 0, W, H);

    // Y-axis: 3 grid lines
    const gridLines = 3;
    ctx.strokeStyle = hexToRgba(textMuted, 0.15);
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 2]);
    for (let i = 0; i <= gridLines; i++) {
      const y = PAD_TOP + (chartH / gridLines) * i;
      ctx.beginPath();
      ctx.moveTo(PAD_LEFT, y);
      ctx.lineTo(PAD_LEFT + chartW, y);
      ctx.stroke();

      const gridVal = maxVal - (maxVal / gridLines) * i;
      ctx.fillStyle = textMuted;
      ctx.font = "10px -apple-system, sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(formatValueShort(gridVal, format, sym), PAD_LEFT - 4, y + 3);
    }
    ctx.setLineDash([]);

    if (values.length === 0) return;

    const n = values.length;
    const stepX = chartW / Math.max(n - 1, 1);

    // Build path points
    const points: { x: number; y: number }[] = [];
    for (let i = 0; i < n; i++) {
      const x = PAD_LEFT + i * stepX;
      const y = PAD_TOP + chartH - (values[i] / maxVal) * chartH;
      points.push({ x, y });
    }

    // Area fill
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < n; i++) {
      ctx.lineTo(points[i].x, points[i].y);
    }
    ctx.lineTo(points[n - 1].x, PAD_TOP + chartH);
    ctx.lineTo(points[0].x, PAD_TOP + chartH);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, PAD_TOP, 0, PAD_TOP + chartH);
    grad.addColorStop(0, hexToRgba(color, 0.3));
    grad.addColorStop(1, hexToRgba(color, 0.02));
    ctx.fillStyle = grad;
    ctx.fill();

    // Line
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      if (i === 0) ctx.moveTo(points[i].x, points[i].y);
      else ctx.lineTo(points[i].x, points[i].y);
    }
    ctx.stroke();

    // X labels: first + last
    ctx.fillStyle = textMuted;
    ctx.font = "10px -apple-system, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(labels[0], PAD_LEFT, H - 4);
    if (n > 1) {
      ctx.textAlign = "right";
      ctx.fillText(labels[n - 1], PAD_LEFT + chartW, H - 4);
    }
  }

  // ── Ads Table ───────────────────────────────────────

  function renderAdsTable(rows: any[], sym: string): HTMLElement {
    const wrapper = el("div", "data-table-wrapper");
    const table = el("table", "data-table") as HTMLTableElement;

    const columns: { key: string; label: string; format?: MetricDef["format"]; special?: string }[] = [
      { key: "ad_name", label: "Ad" },
      { key: "campaign_name", label: "Campaign" },
      { key: "adset_name", label: "Ad Set" },
      { key: "spend", label: "Spend", format: "currency" },
      { key: "impressions", label: "Impr", format: "number" },
      { key: "ctr", label: "CTR", format: "percent" },
      { key: "cpm", label: "CPM", format: "currency" },
      { key: "cpc", label: "CPC", format: "currency" },
      { key: "reach", label: "Reach", format: "number" },
      { key: "countries", label: "Country", special: "countries" },
    ];

    // Filter out columns that have no data
    const visibleCols = columns.filter((col) => {
      if (["ad_name", "spend"].includes(col.key)) return true;
      if (col.special === "countries") return state.adsetTargeting.size > 0;
      return rows.some((r) => {
        if (col.key === "ctr" || col.key === "cpm" || col.key === "cpc") {
          const metric = METRICS.find((m) => m.key === col.key);
          return metric?.compute ? metric.compute(r) !== null : false;
        }
        return r[col.key] != null && r[col.key] !== "" && r[col.key] !== "0";
      });
    });

    // Header
    const thead = el("thead") as HTMLTableSectionElement;
    const headerRow = el("tr") as HTMLTableRowElement;
    for (const col of visibleCols) {
      const th = el("th") as HTMLTableCellElement;
      th.textContent = col.label;
      if (col.format) th.style.textAlign = "right";
      headerRow.appendChild(th);
    }
    thead.appendChild(headerRow);
    table.appendChild(thead);

    // Body
    const tbody = el("tbody") as HTMLTableSectionElement;
    for (const row of rows) {
      const tr = el("tr") as HTMLTableRowElement;
      for (const col of visibleCols) {
        const td = el("td") as HTMLTableCellElement;

        if (col.special === "countries") {
          const adsetId = row.adset_id ? String(row.adset_id) : null;
          const countries = adsetId ? state.adsetTargeting.get(adsetId) : null;
          td.textContent = countries ? countries.join(", ") : "-";
          td.style.fontSize = "12px";
        } else if (col.key === "ctr" || col.key === "cpm" || col.key === "cpc") {
          const metric = METRICS.find((m) => m.key === col.key);
          const val = metric?.compute ? metric.compute(row) : null;
          if (val != null) {
            td.textContent = formatValue(val, col.format!, sym);
            td.style.textAlign = "right";
            td.style.fontVariantNumeric = "tabular-nums";
          } else {
            td.textContent = "-";
            td.style.textAlign = "right";
          }
        } else if (col.format) {
          const val = row[col.key];
          if (val != null && val !== "") {
            td.textContent = formatValue(typeof val === "string" ? parseFloat(val) : num(val), col.format, sym);
            td.style.textAlign = "right";
            td.style.fontVariantNumeric = "tabular-nums";
          } else {
            td.textContent = "-";
            td.style.textAlign = "right";
          }
        } else if (col.key === "ad_name") {
          const nameText = String(row.ad_name || row.ad_id || "Unnamed Ad");
          const adId = String(row.ad_id || "");
          td.textContent = nameText;
          td.title = adId ? `ID: ${adId} (click to copy)` : nameText;
          td.style.maxWidth = "200px";
          td.style.overflow = "hidden";
          td.style.textOverflow = "ellipsis";
          td.style.cursor = adId ? "pointer" : "default";
          if (adId) {
            td.addEventListener("click", () => {
              navigator.clipboard.writeText(adId);
              const orig = td.textContent;
              td.textContent = "Copied!";
              setTimeout(() => { td.textContent = orig; }, 1000);
            });
          }
        } else {
          const val = row[col.key];
          td.textContent = val == null || val === "" ? "-" : String(val);
          if (col.key === "campaign_name" || col.key === "adset_name") {
            td.title = td.textContent;
            td.style.maxWidth = "160px";
            td.style.overflow = "hidden";
            td.style.textOverflow = "ellipsis";
          }
        }

        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrapper.appendChild(table);
    return wrapper;
  }

  // ── Helpers ─────────────────────────────────────────

  function el(tag: string, className?: string): HTMLElement {
    const e = document.createElement(tag);
    if (className) e.className = className;
    return e;
  }
}

// ── Currency helper ─────────────────────────────────────

function getCurrencySymbol(code: string): string {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency: code, currencyDisplay: "narrowSymbol" })
      .formatToParts(0)
      .find(p => p.type === "currency")?.value || code;
  } catch { return code; }
}

// ── Pure helpers (outside closure) ─────────────────────

function num(v: any): number {
  if (v == null || v === "") return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function aggregateRows(rows: any[]): Record<string, number> {
  const totals: Record<string, number> = {};
  const sumKeys = ["spend", "impressions", "clicks", "reach", "actions", "conversions"];
  for (const row of rows) {
    for (const key of sumKeys) {
      if (row[key] != null && row[key] !== "") {
        totals[key] = (totals[key] || 0) + num(row[key]);
      }
    }
  }
  return totals;
}

function formatValue(value: number, format: "currency" | "number" | "percent" | "ratio", sym = "$"): string {
  if (!Number.isFinite(value)) return "-";
  switch (format) {
    case "currency":
      return value >= 1000
        ? `${sym}${(value / 1000).toFixed(1)}k`
        : `${sym}${value.toFixed(2)}`;
    case "number":
      return value >= 1_000_000
        ? `${(value / 1_000_000).toFixed(1)}M`
        : value >= 1000
          ? `${(value / 1000).toFixed(1)}k`
          : value.toLocaleString();
    case "percent":
      return `${value.toFixed(2)}%`;
    case "ratio":
      return value.toFixed(2);
  }
}

function formatCompact(value: number, sym = "$"): string {
  if (value >= 1_000_000) return `${sym}${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1000) return `${sym}${(value / 1000).toFixed(0)}k`;
  return `${sym}${value.toFixed(0)}`;
}

function formatCompactCount(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1000) return `${(value / 1000).toFixed(0)}k`;
  return `${Math.round(value)}`;
}

function formatValueShort(value: number, format: "currency" | "number" | "percent" | "ratio", sym = "$"): string {
  switch (format) {
    case "currency":
      return value >= 1000 ? `${sym}${(value / 1000).toFixed(0)}k` : `${sym}${value.toFixed(1)}`;
    case "percent":
      return `${value.toFixed(1)}%`;
    case "ratio":
      return value.toFixed(1);
    default:
      return formatCompactCount(value);
  }
}

function normalizeInsightsRows(result: CommandResult): any[] {
  const rows = getCollectionRows(result, ["data"]);
  if (rows.length > 0 && rows.every((row) => row && typeof row === "object")) {
    return rows;
  }
  return parseEnvelopeLines(result.rawOutput)
    .filter((env) => env.success && env.data && typeof env.data === "object")
    .map((env) => env.data);
}

function getContextKey(): string {
  return `${getActiveProfile() ?? ""}:${getSelectedAdAccountId() ?? ""}`;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  if (h <= 0) { h = 1; }
  r = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  if (clean.length < 6) return `rgba(91, 141, 239, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function toCsv(data: any[]): string {
  if (data.length === 0) return "";
  const colSet = new Set<string>();
  for (const row of data) {
    if (typeof row === "object" && row !== null) {
      for (const key of Object.keys(row)) colSet.add(key);
    }
  }
  const columns = Array.from(colSet);
  const escape = (val: any): string => {
    if (val === null || val === undefined) return "";
    const str = typeof val === "object" ? JSON.stringify(val) : String(val);
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines: string[] = [columns.map(escape).join(",")];
  for (const row of data) {
    lines.push(columns.map((col) => escape(row[col])).join(","));
  }
  return lines.join("\n");
}
