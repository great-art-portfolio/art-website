import { api, ApiError } from "../lib/api";
import { $, isLocalPreview } from "../lib/dom";
import { metricsSchema, type SiteMetrics } from "../lib/schemas";
import {
  bars,
  countryName,
  dayLabel,
  deviceLabel,
  paintingViewCounts,
  trendSentence,
  visitsLabel,
} from "../lib/metrics-view";
import { reportError } from "../lib/report";
import { viewsLabel } from "../lib/views";

/**
 * Metrics page script: visits over the past 30 days with a daily chart,
 * views per painting (most viewed first, unsold ahead of sold on ties),
 * and where visitors come from. The painting list is baked into the page
 * and counts come from the analytics API. Without counts, the rows still
 * render with a note explaining why.
 */

const SVG = "http://www.w3.org/2000/svg";

/** The last numbers this browser loaded, shown at once on the next visit
 * while fresh ones come from Cloudflare (about a second). Only counts, so
 * nothing private sits on her device. */
const CACHE_KEY = "studio-metrics-v1";

function readCache(): SiteMetrics | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw === null) return null;
    // The old cache also included a second copy of the painting counts.
    const parsed = metricsSchema.safeParse(JSON.parse(raw)?.metrics);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function writeCache(metrics: SiteMetrics | null): void {
  try {
    if (metrics) localStorage.setItem(CACHE_KEY, JSON.stringify({ metrics }));
    else localStorage.removeItem(CACHE_KEY);
  } catch {
    // Storage blocked: the page just waits for the live numbers.
  }
}

/** Daily bars with a hover/tap readout; the hidden table reads them out. */
function renderChart(m: SiteMetrics): void {
  const svg = document.getElementById("stats-bars");
  const label = document.getElementById("stats-chart-label");
  const figure = document.getElementById("stats-chart");
  const table = document.querySelector("#stats-table tbody");
  if (svg === null || label === null || figure === null) return;
  const geo = bars(m.days.map((d) => d.visits));
  const idle = "Tap or hover over a day to see its visits.";
  // A fresh response can arrive while she is reading yesterday's bar.
  // Follow the day itself even if the displayed window moved.
  const chosen = svg.dataset.day;
  delete svg.dataset.day;
  label.textContent = idle;
  const nodes: Element[] = [];
  const base = document.createElementNS(SVG, "line");
  base.setAttribute("class", "base");
  base.setAttribute("x1", "0");
  base.setAttribute("x2", "300");
  base.setAttribute("y1", "80");
  base.setAttribute("y2", "80");
  nodes.push(base);
  m.days.forEach((day, i) => {
    const g = geo[i];
    if (g === undefined) return;
    const bar = document.createElementNS(SVG, "rect");
    bar.setAttribute("class", "bar");
    bar.setAttribute("x", g.x.toFixed(2));
    bar.setAttribute("y", g.y.toFixed(2));
    bar.setAttribute("width", g.w.toFixed(2));
    bar.setAttribute("height", g.h.toFixed(2));
    bar.setAttribute("rx", "1.5");
    // The hit area is the whole day's column, bigger than the bar.
    const hit = document.createElementNS(SVG, "rect");
    hit.setAttribute("class", "hit");
    hit.setAttribute("x", (g.x - 1).toFixed(2));
    hit.setAttribute("y", "0");
    hit.setAttribute("width", (g.w + 2).toFixed(2));
    hit.setAttribute("height", "80");
    const show = (): void => {
      for (const b of svg.querySelectorAll(".bar.on")) b.classList.remove("on");
      svg.dataset.day = day.date;
      bar.classList.add("on");
      label.textContent = `${dayLabel(day.date)}: ${visitsLabel(day.visits)}`;
    };
    if (chosen === day.date) show();
    hit.addEventListener("pointerenter", (e) => {
      if (e.pointerType === "mouse") svg.classList.remove("picking");
      show();
    });
    hit.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse") svg.classList.add("picking");
      show();
    });
    nodes.push(bar, hit);
  });
  svg.replaceChildren(...nodes);
  if (!svg.dataset.day) svg.classList.remove("picking");
  // Drawn twice per visit (saved numbers, then fresh), wired once.
  if (svg.dataset.wired !== "1") {
    svg.dataset.wired = "1";
    svg.addEventListener("pointerleave", () => {
      if (svg.classList.contains("picking")) return;
      for (const b of svg.querySelectorAll(".bar.on")) b.classList.remove("on");
      delete svg.dataset.day;
      label.textContent = idle;
    });
  }
  const first = m.days[0];
  const last = m.days.at(-1);
  $("stats-first-day").textContent = first ? dayLabel(first.date) : "";
  $("stats-last-day").textContent = last ? `${dayLabel(last.date)} UTC` : "";
  if (table !== null)
    table.replaceChildren(
      ...m.days.map((d) => {
        const tr = document.createElement("tr");
        const a = document.createElement("td");
        a.textContent = dayLabel(d.date);
        const b = document.createElement("td");
        b.textContent = String(d.visits);
        tr.appendChild(a);
        tr.appendChild(b);
        return tr;
      }),
    );
  figure.hidden = !m.days.length;
}

/** A short list: name, count, and a thin bar for its share of the top. */
function renderList(
  id: string,
  rows: Array<{ name: string; value: string; n: number }>,
): void {
  const ul = document.getElementById(id);
  if (ul === null) return;
  if (rows.length === 0) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "Nothing yet";
    ul.replaceChildren(li);
    return;
  }
  const top = Math.max(1, ...rows.map((r) => r.n));
  ul.replaceChildren(
    ...rows.map((r) => {
      const li = document.createElement("li");
      const name = document.createElement("span");
      name.textContent = r.name;
      const n = document.createElement("span");
      n.className = "n";
      n.textContent = r.value;
      const share = document.createElement("span");
      share.className = "share";
      share.style.width = `${Math.max(4, Math.round((r.n / top) * 100))}%`;
      li.appendChild(name);
      li.appendChild(n);
      li.appendChild(share);
      return li;
    }),
  );
}

function renderSite(m: SiteMetrics, cached = false): void {
  const total = $("stats-total");
  total.textContent = m.visits.toLocaleString();
  $("stats-period").textContent =
    (m.visits === 1 ? "visit" : "visits") +
    (cached ? " last time you checked. Updating…" : " in the past 30 days");
  total.removeAttribute("data-loading");
  $("stats-trend").textContent = trendSentence(m.visits, m.visitsBefore);
  renderChart(m);
  $("stats-breakdowns").hidden = false;
  renderList(
    "stats-sources",
    m.sources.map((s) => ({
      name: s.name,
      value: s.visits.toLocaleString(),
      n: s.visits,
    })),
  );
  renderList(
    "stats-places",
    m.places.map((p) => ({
      name: countryName(p.code),
      value: p.visits.toLocaleString(),
      n: p.visits,
    })),
  );
  const devices = m.devices.reduce((n, d) => n + d.visits, 0);
  renderList(
    "stats-devices",
    m.devices.map((d) => ({
      name: deviceLabel(d.kind),
      value: `${Math.round((d.visits / Math.max(1, devices)) * 100)}%`,
      n: d.visits,
    })),
  );
}

function init(): void {
  const list = document.getElementById("stats-body");
  if (!list || list.dataset.wired) return;
  list.dataset.wired = "1";
  const retry = $("stats-retry");
  const note = $("stats-note");
  const total = $("stats-total");
  const rows = Array.from(
    list.querySelectorAll<HTMLElement>(".metric-row"),
    (row) => ({
      row,
      slug: row.dataset.slug ?? "",
      slugHistory: row.dataset.history,
    }),
  );

  // Keep Astro's links and thumbnails. Updating ranks can move a link while
  // she's using the keyboard, so keep her on the same painting.
  const rank = (views: SiteMetrics["paintings"]) => {
    const counts = paintingViewCounts(rows, views);
    const top = Math.max(1, ...counts.values());
    const focus = list.querySelector<HTMLAnchorElement>("a:focus");
    const ranked = rows
      .map(({ row, slug }) => ({ row, count: counts.get(slug) ?? 0 }))
      .sort((a, b) => b.count - a.count);
    ranked.forEach(({ row, count }, index) => {
      const label = row.querySelector(".metric-views");
      const bar = row.querySelector<HTMLElement>(".metric-bar");
      if (label) label.textContent = count > 0 ? viewsLabel(count) : "—";
      if (bar) {
        bar.hidden = count === 0;
        bar.style.width = `${Math.max(4, Math.round((count / top) * 100))}%`;
      }
      const here = list.children.item(index);
      if (here !== row) list.insertBefore(row, here);
    });
    focus?.focus({ preventScroll: true });
  };

  const clearNumbers = () => {
    total.textContent = "—";
    $("stats-period").textContent = "visits in the past 30 days";
    total.removeAttribute("data-loading");
    $("stats-trend").textContent = "";
    $("stats-chart").hidden = true;
    $("stats-breakdowns").hidden = true;
    rank([]);
  };

  const refresh = async () => {
    try {
      const { metrics, unconfigured } = await api.paintingViews();
      if (!list.isConnected) return;
      if (unconfigured || !metrics) {
        clearNumbers();
        writeCache(null);
        note.textContent = isLocalPreview()
          ? "View counts aren’t available in this preview."
          : "View counts aren’t available right now.";
        return;
      }
      renderSite(metrics);
      rank(metrics.paintings);
      writeCache(metrics);
      if (!metrics.visits && !metrics.views && !metrics.paintings.length)
        note.textContent = "No visits in the past 30 days — yet.";
    } catch (err) {
      if (!list.isConnected) return;
      clearNumbers();
      if (err instanceof ApiError && err.status === 401) {
        writeCache(null);
        note.innerHTML =
          'Your sign-in has run out. <a href="/admin/metrics" data-astro-reload>Reload the page</a> to sign in again.';
      } else {
        reportError("studio.metrics_failed", err);
        note.textContent = "Couldn't load visits. Please try again.";
        retry.hidden = false;
      }
    }
  };

  const cached = readCache();
  if (cached) {
    renderSite(cached, true);
    rank(cached.paintings);
  }
  retry.addEventListener("click", () => {
    if (retry.hidden) return;
    retry.hidden = true;
    note.textContent = "";
    total.dataset.loading = "";
    total.textContent = "…";
    total.parentElement?.focus({ preventScroll: true });
    void refresh();
  });
  void refresh();
}

init();
document.addEventListener("astro:page-load", init);
