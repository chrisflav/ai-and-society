// Small SVG chart library for the scenario explorer: line charts, a stacked area chart with
// positive and negative parts, and stacked horizontal bars. Every chart has a legend, a
// crosshair or per-mark tooltip (pointer and keyboard), and a data table in a <details>
// element. Charts are redrawn at the width of their container.

const SVG = "http://www.w3.org/2000/svg";
const FONT = 12;
const MARGIN = { top: 10, right: 56, bottom: 26, left: 52 };

function el(name, attrs = {}, parent) {
  const e = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

function html(name, attrs = {}, parent, text) {
  const e = document.createElement(name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}

/** About `n` round tick values covering [lo, hi]. */
export function ticks(lo, hi, n = 5) {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const out = [];
  for (let t = Math.ceil(lo / step - 1e-9) * step; t <= hi + step * 1e-9; t += step) {
    out.push(Number(t.toFixed(12)));
  }
  return out;
}

/**
 * Ticks for a logarithmic axis over [lo, hi] (lo > 0): 1, 2, 5, 10, 20, … when that gives at most
 * seven, else powers of ten (every second, third, … decade when there are more than seven). A
 * range too narrow for two of 1, 2, 5, 10, … gets linear ticks, which look the same on a log axis
 * spanning less than a decade.
 */
export function logTicks(lo, hi) {
  const k0 = Math.floor(Math.log10(lo)) - 1, k1 = Math.ceil(Math.log10(hi)) + 1;
  const within = (t) => t >= lo / 1.0001 && t <= hi * 1.0001;
  const nice = [];
  for (let k = k0; k <= k1; k++) {
    for (const m of [1, 2, 5]) nice.push(Number((m * 10 ** k).toPrecision(12)));
  }
  const ones = nice.filter(within);
  if (ones.length >= 2 && ones.length <= 7) return ones;
  const powers = nice.filter((t, i) => i % 3 === 0 && within(t));
  if (powers.length >= 2) {
    const every = Math.ceil(powers.length / 7);
    return powers.filter((_, i) => i % every === 0);
  }
  // Drop ticks whose labels would coincide.
  const labels = new Set();
  return ticks(lo, hi, 4).filter((t) => t > 0 && !labels.has(logTickLabel(t)) && labels.add(logTickLabel(t)));
}

const SUPERSCRIPT = { "-": "⁻", 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };

/** Label of a logarithmic-axis tick: 0.05, 2, 1000, …; 10⁵ or 2×10⁻⁴ outside [0.001, 100 000). */
export function logTickLabel(t) {
  if (t >= 1e-3 && t < 1e5) return String(Number(t.toPrecision(3)));
  const k = Math.floor(Math.log10(t) + 1e-9);
  const m = Number((t / 10 ** k).toPrecision(3));
  const power = `10${[...String(k)].map((c) => SUPERSCRIPT[c]).join("")}`;
  return m === 1 ? power : `${m}×${power}`;
}

/** Orders of magnitude the data must span before `"auto"` picks a logarithmic scale. */
export const AUTO_LOG_SPAN = 1.5;

/**
 * The y scale a line chart draws for `values` when `requested` is "linear", "log" or "auto".
 * Log needs every value to be positive; otherwise the chart falls back to linear and `fallback`
 * says that log was asked for although some value is zero or negative. Missing values (NaN) are
 * ignored; with no finite value at all log is not possible but there is no fallback either.
 * "auto" is log when the values span more than `AUTO_LOG_SPAN` orders of magnitude, else linear.
 */
export function resolveScale(values, requested = "linear") {
  const finite = values.filter(Number.isFinite);
  const logPossible = finite.length > 0 && finite.every((v) => v > 0);
  let wanted = requested;
  if (requested === "auto") {
    const span = logPossible ? Math.log10(Math.max(...finite) / Math.min(...finite)) : 0;
    wanted = span > AUTO_LOG_SPAN ? "log" : "linear";
  }
  if (wanted === "log" && !logPossible) {
    return { scale: "linear", logPossible, fallback: requested === "log" && finite.length > 0 };
  }
  return { scale: wanted === "log" ? "log" : "linear", logPossible, fallback: false };
}

/** Scale `[d0, d1] -> [r0, r1]`. */
const scale = (d0, d1, r0, r1) => (v) => r0 + ((v - d0) / (d1 - d0 || 1)) * (r1 - r0);

const LINE_STYLES = { solid: "", dashed: "6 4", dotted: "1.5 4" };

// ---------------------------------------------------------------------------------------------
// Info button: an (i) next to the title that opens a short explanation with a link to the
// methods. It opens on hover, on keyboard focus and on click or tap; a click pins it open, a
// second click closes it. Escape, moving the focus elsewhere and clicking outside close it.

let infoCount = 0;
let openInfo = null;
let quietFocus = false;

if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", (e) => {
    if (openInfo && !openInfo.wrap.contains(e.target)) openInfo.close();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && openInfo) {
      const { wrap, close } = openInfo;
      close();
      if (wrap.contains(document.activeElement)) {
        quietFocus = true;
        wrap.querySelector("button").focus();
        quietFocus = false;
      }
    }
  });
}

function infoButton(parent, title, info) {
  const id = `chart-info-${++infoCount}`;
  const wrap = html("div", { class: "info" }, parent);
  const button = html("button", {
    type: "button", class: "info-button", "aria-expanded": "false", "aria-controls": id,
    "aria-describedby": id, "aria-label": `About this chart: ${title}`,
  }, wrap, "i");
  const pop = html("div", { class: "info-popover", id }, wrap);
  pop.hidden = true;
  html("p", {}, pop, info.text);
  html("a", { href: info.href }, pop, "More in the methods");
  let pinned = false, hoverTimer;
  const state = {
    wrap,
    open(pin = false) {
      clearTimeout(hoverTimer);
      pinned ||= pin;
      if (openInfo && openInfo !== state) openInfo.close();
      openInfo = state;
      pop.hidden = false;
      button.setAttribute("aria-expanded", "true");
    },
    close() {
      clearTimeout(hoverTimer);
      pinned = false;
      if (openInfo === state) openInfo = null;
      pop.hidden = true;
      button.setAttribute("aria-expanded", "false");
    },
    get pinned() { return pinned; },
  };
  button.addEventListener("click", () => {
    if (!pop.hidden && pinned) state.close(); else state.open(true);
  });
  button.addEventListener("focus", () => { if (!quietFocus) state.open(); });
  wrap.addEventListener("focusout", (e) => {
    if (!wrap.contains(e.relatedTarget)) state.close();
  });
  wrap.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") state.open(); });
  wrap.addEventListener("pointerleave", (e) => {
    if (e.pointerType !== "mouse" || pinned || wrap.contains(document.activeElement)) return;
    hoverTimer = setTimeout(() => state.close(), 250);
  });
  return state;
}

/** Frame shared by every chart: caption, legend, plot area, tooltip and table. */
function frame(container, spec, legendItems) {
  // Charts are redrawn whenever the model reruns: keep an open explanation open and focused.
  const prev = container.querySelector(".info");
  const focused = prev?.contains(document.activeElement) ? document.activeElement.localName : null;
  const open = prev && openInfo?.wrap === prev ? { pinned: openInfo.pinned } : null;
  if (open) openInfo.close();
  container.replaceChildren();
  const fig = html("figure", { class: "chart" }, container);
  const cap = html("figcaption", {}, fig);
  const head = html("div", { class: "chart-head" }, cap);
  html("span", { class: "chart-title" }, head, spec.title);
  if (spec.info) {
    const info = infoButton(head, spec.title, spec.info);
    if (open) info.open(open.pinned);
    if (focused) {
      quietFocus = true;
      info.wrap.querySelector(focused)?.focus();
      quietFocus = false;
    }
  }
  const subtitle = spec.subtitle ? html("span", { class: "chart-subtitle" }, cap, spec.subtitle) : null;
  const legend = html("ul", { class: "legend" }, fig);
  for (const item of legendItems) {
    const li = html("li", {}, legend);
    const key = el("svg", { width: 22, height: 12, "aria-hidden": "true" }, li);
    if (item.kind === "area") {
      const r = el("rect", { x: 3, y: 1, width: 16, height: 10, rx: 2 }, key);
      r.style.fill = item.color;
    } else {
      const l = el("line", { x1: 1, y1: 6, x2: 21, y2: 6, "stroke-width": 2.5, "stroke-linecap": "round" }, key);
      l.style.stroke = item.color;
      if (item.style && item.style !== "solid") l.setAttribute("stroke-dasharray", LINE_STYLES[item.style]);
    }
    html("span", {}, li, item.label);
  }
  const plot = html("div", { class: "plot" }, fig);
  const tip = html("div", { class: "tooltip", role: "status", "aria-live": "off" }, plot);
  tip.hidden = true;
  const details = html("details", { class: "table-view" }, fig);
  html("summary", {}, details, "Show the numbers");
  return { fig, cap, subtitle, plot, tip, details };
}

function table(details, header, rows) {
  const wrap = html("div", { class: "table-wrap" }, details);
  const t = html("table", {}, wrap);
  const tr = html("tr", {}, html("thead", {}, t));
  for (const h of header) html("th", { scope: "col" }, tr, h);
  const body = html("tbody", {}, t);
  for (const row of rows) {
    const r = html("tr", {}, body);
    row.forEach((v, i) => html(i === 0 ? "th" : "td", i === 0 ? { scope: "row" } : {}, r, v));
  }
}

function width(plot) {
  return Math.max(280, Math.round(plot.getBoundingClientRect().width || 600));
}

function axes(svg, x, y, xTicks, yTicks, w, h, yFormat, yTickFormat = yFormat) {
  const g = el("g", { class: "axes" }, svg);
  for (const t of yTicks) {
    el("line", { class: t === 0 ? "baseline" : "grid", x1: MARGIN.left, x2: w - MARGIN.right, y1: y(t), y2: y(t) }, g);
    const lab = el("text", { x: MARGIN.left - 6, y: y(t) + 4, "text-anchor": "end" }, g);
    lab.textContent = yTickFormat(t);
  }
  for (const t of xTicks) {
    const lab = el("text", { x: x(t), y: h - 6, "text-anchor": "middle" }, g);
    lab.textContent = String(t);
  }
}

/** Crosshair + tooltip over a set of x positions; `rowsAt(i)` gives tooltip rows. */
function crosshair(svg, plot, tip, xs, x, h, rowsAt, title) {
  const line = el("line", { class: "crosshair", y1: MARGIN.top, y2: h - MARGIN.bottom }, svg);
  line.style.visibility = "hidden";
  const hit = el("rect", {
    x: MARGIN.left, y: 0, width: Math.max(0, x(xs[xs.length - 1]) - MARGIN.left + 8), height: h,
    fill: "transparent",
  }, svg);
  let current = -1;
  const show = (i) => {
    current = i;
    const px = x(xs[i]);
    line.setAttribute("x1", px);
    line.setAttribute("x2", px);
    line.style.visibility = "visible";
    tip.replaceChildren();
    html("div", { class: "tooltip-title" }, tip, String(xs[i]));
    for (const r of rowsAt(i)) {
      const row = html("div", { class: "tooltip-row" }, tip);
      const key = el("svg", { width: 14, height: 8, "aria-hidden": "true" }, row);
      const k = el(r.kind === "area" ? "rect" : "line",
        r.kind === "area" ? { x: 2, y: 0, width: 10, height: 8, rx: 1.5 } :
          { x1: 1, y1: 4, x2: 13, y2: 4, "stroke-width": 2.5 }, key);
      if (r.kind === "area") k.style.fill = r.color; else k.style.stroke = r.color;
      if (r.style && r.style !== "solid") k.setAttribute("stroke-dasharray", r.style === "dashed" ? "4 2" : "1 2");
      html("strong", {}, row, r.value);
      html("span", {}, row, r.label);
    }
    tip.hidden = false;
    const pw = plot.getBoundingClientRect().width;
    const left = px + 12 + tip.offsetWidth > pw ? px - 12 - tip.offsetWidth : px + 12;
    tip.style.left = `${Math.max(0, left)}px`;
    tip.style.top = `${MARGIN.top}px`;
  };
  const hide = () => { tip.hidden = true; line.style.visibility = "hidden"; current = -1; };
  const nearest = (evt) => {
    const box = svg.getBoundingClientRect();
    const px = evt.clientX - box.left;
    let best = 0;
    xs.forEach((v, i) => { if (Math.abs(x(v) - px) < Math.abs(x(xs[best]) - px)) best = i; });
    return best;
  };
  hit.addEventListener("pointermove", (e) => show(nearest(e)));
  hit.addEventListener("pointerdown", (e) => show(nearest(e)));
  svg.addEventListener("pointerleave", hide);
  svg.setAttribute("tabindex", "0");
  svg.setAttribute("aria-label", `${title}. Use the left and right arrow keys to read values.`);
  svg.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const d = e.key === "ArrowRight" ? 1 : -1;
      show(Math.min(xs.length - 1, Math.max(0, current < 0 ? 0 : current + d)));
    } else if (e.key === "Escape") hide();
  });
  svg.addEventListener("blur", hide);
}

let noteCount = 0;

/** Why a line chart cannot offer a logarithmic scale, or "" when it can. */
function scaleNote(values, resolved) {
  if (resolved.logPossible) return "";
  if (!values.some(Number.isFinite)) return "No data to show.";
  return resolved.fallback
    ? "Some values are zero or negative, so the linear scale is shown instead of the logarithmic one."
    : "Logarithmic scale not available: some values are zero or negative.";
}

/**
 * Line chart. `spec`: {title, subtitle, yFormat, yZero, yScale, scaleToggle, onScaleChange,
 * series: [{label, color, style, points}]} where `points` is `[[x, y]]` and `style` is "solid",
 * "dashed" or "dotted". `yScale` is "linear" (default), "log" or "auto" (see `resolveScale`).
 * With `scaleToggle` the chart offers a linear/log button, names the scale in its subtitle and
 * calls `onScaleChange("linear" | "log")` when the reader switches.
 */
export function lineChart(container, spec) {
  const series = spec.series.filter((s) => s.points.length);
  const { cap, subtitle, plot, tip, details } = frame(container, spec,
    series.map((s) => ({ label: s.label, color: s.color, style: s.style })));
  const values = series.flatMap((s) => s.points.map((p) => p[1]));
  let requested = spec.yScale ?? (spec.yLog ? "log" : "linear");
  let resolved = resolveScale(values, requested);
  let button, note, sub;
  if (spec.scaleToggle) {
    cap.classList.add("has-toggle");
    sub = subtitle ?? html("span", { class: "chart-subtitle" }, cap);
    button = html("button", { type: "button", class: "scale-toggle" }, cap, "Log scale");
    // The note is plain text in the caption, read with the button through aria-describedby. It
    // is not a live region: it only changes when the whole chart is rebuilt with new data.
    note = html("span", { class: "chart-note", id: `chart-note-${++noteCount}` }, cap);
    button.addEventListener("click", () => {
      if (!resolved.logPossible) return;
      requested = resolved.scale === "log" ? "linear" : "log";
      resolved = resolveScale(values, requested);
      update();
      draw();
      spec.onScaleChange?.(requested);
    });
  }
  const update = () => {
    if (!button) return;
    const name = resolved.scale === "log" ? "logarithmic scale" : "linear scale";
    sub.textContent = spec.subtitle ? `${spec.subtitle}, ${name}` : `${name[0].toUpperCase()}${name.slice(1)}`;
    button.setAttribute("aria-pressed", String(resolved.scale === "log"));
    // aria-disabled rather than disabled keeps the button focusable, so the reason can be read.
    if (resolved.logPossible) button.removeAttribute("aria-disabled");
    else button.setAttribute("aria-disabled", "true");
    note.textContent = scaleNote(values, resolved);
    note.hidden = !note.textContent;
    if (note.hidden) button.removeAttribute("aria-describedby");
    else button.setAttribute("aria-describedby", note.id);
  };
  update();
  const draw = () => {
    plot.querySelector("svg")?.remove();
    const w = width(plot);
    const h = spec.height ?? 220;
    const all = series.flatMap((s) => s.points).filter(([, v]) => Number.isFinite(v));
    if (!all.length) return;
    const xs = [...new Set(series.flatMap((s) => s.points.map((p) => p[0])))].sort((a, b) => a - b);
    let lo = Math.min(...all.map((p) => p[1]));
    let hi = Math.max(...all.map((p) => p[1]));
    if (spec.yZero && resolved.scale !== "log") { lo = Math.min(0, lo); hi = Math.max(0, hi); }
    if (hi - lo < 1e-9) { hi += 0.5 * (Math.abs(hi) || 1); lo -= 0.5 * (Math.abs(lo) || 1); }
    let yT, y, yTickFormat = spec.yFormat;
    if (resolved.scale === "log") {
      yTickFormat = logTickLabel;
      yT = logTicks(lo, hi);
      const ly = scale(Math.log(Math.min(lo, yT[0])), Math.log(Math.max(hi, yT[yT.length - 1])), h - MARGIN.bottom, MARGIN.top);
      y = (v) => ly(Math.log(v));
    } else {
      yT = ticks(lo, hi, 4);
      y = scale(Math.min(lo, yT[0]), Math.max(hi, yT[yT.length - 1]), h - MARGIN.bottom, MARGIN.top);
    }
    const x = scale(xs[0], xs[xs.length - 1], MARGIN.left, w - MARGIN.right);
    const svg = el("svg", { width: w, height: h, viewBox: `0 0 ${w} ${h}`, role: "img", "font-size": FONT });
    plot.insertBefore(svg, tip);
    axes(svg, x, y, ticks(xs[0], xs[xs.length - 1], Math.max(3, Math.floor(w / 70))), yT, w, h, spec.yFormat, yTickFormat);
    for (const s of series) {
      const d = s.points.filter(([, v]) => Number.isFinite(v))
        .map(([a, b], i) => `${i ? "L" : "M"}${x(a).toFixed(1)},${y(b).toFixed(1)}`).join("");
      const p = el("path", { d, class: "series-line" }, svg);
      p.style.stroke = s.color;
      if (s.style && s.style !== "solid") p.setAttribute("stroke-dasharray", LINE_STYLES[s.style]);
    }
    // Label the end of the first series (the reader's scenario) only.
    const main = series[0];
    const [lx, ly] = main.points[main.points.length - 1];
    const dot = el("circle", { cx: x(lx), cy: y(ly), r: 4, class: "end-dot" }, svg);
    dot.style.fill = main.color;
    const lab = el("text", { x: x(lx) + 7, y: y(ly) + 4, class: "end-label" }, svg);
    lab.textContent = spec.yFormat(ly);
    const byX = series.map((s) => new Map(s.points));
    crosshair(svg, plot, tip, xs, x, h, (i) => series.map((s, k) => ({
      label: s.label, color: s.color, style: s.style,
      value: byX[k].has(xs[i]) ? spec.yFormat(byX[k].get(xs[i]), true) : "–",
    })), spec.title);
  };
  draw();
  observe(container, draw);
  table(details, ["Year", ...series.map((s) => s.label)],
    [...new Set(series.flatMap((s) => s.points.map((p) => p[0])))].sort((a, b) => a - b).map((yr) =>
      [String(yr), ...series.map((s) => {
        const p = s.points.find((q) => q[0] === yr);
        return p ? spec.yFormat(p[1], true) : "–";
      })]));
}

/**
 * Stacked area chart of parts that may be negative (negative parts stack downwards).
 * `spec`: {title, subtitle, yFormat, parts: [{label, color}], xs: [x], values: [[part values at x]]}.
 */
export function stackedArea(container, spec) {
  const { plot, tip, details } = frame(container, spec,
    spec.parts.map((p) => ({ label: p.label, color: p.color, kind: "area" })));
  const draw = () => {
    plot.querySelector("svg")?.remove();
    const w = width(plot);
    const h = spec.height ?? 240;
    const { xs, values } = spec;
    const stacks = values.map((vals) => {
      let pos = 0, neg = 0;
      return vals.map((v) => {
        if (v >= 0) { const r = [pos, pos + v]; pos += v; return r; }
        const r = [neg + v, neg]; neg += v; return r;
      });
    });
    const lo = Math.min(0, ...stacks.flat().map((r) => r[0]));
    const hi = Math.max(0, ...stacks.flat().map((r) => r[1]));
    const yT = ticks(lo, hi, 4);
    const y = scale(Math.min(lo, yT[0]), Math.max(hi, yT[yT.length - 1]), h - MARGIN.bottom, MARGIN.top);
    const x = scale(xs[0], xs[xs.length - 1], MARGIN.left, w - MARGIN.right);
    const svg = el("svg", { width: w, height: h, viewBox: `0 0 ${w} ${h}`, role: "img", "font-size": FONT });
    plot.insertBefore(svg, tip);
    axes(svg, x, y, ticks(xs[0], xs[xs.length - 1], Math.max(3, Math.floor(w / 70))), yT, w, h, spec.yFormat);
    spec.parts.forEach((part, k) => {
      const top = xs.map((v, i) => `${x(v).toFixed(1)},${y(stacks[i][k][1]).toFixed(1)}`);
      const bottom = xs.map((v, i) => `${x(v).toFixed(1)},${y(stacks[i][k][0]).toFixed(1)}`).reverse();
      const p = el("path", { d: `M${top.join("L")}L${bottom.join("L")}Z`, class: "area" }, svg);
      p.style.fill = part.color;
    });
    el("line", { class: "baseline", x1: MARGIN.left, x2: w - MARGIN.right, y1: y(0), y2: y(0) }, svg);
    crosshair(svg, plot, tip, xs, x, h, (i) => spec.parts.map((p, k) => ({
      label: p.label, color: p.color, kind: "area", value: spec.yFormat(values[i][k], true),
    })).reverse(), spec.title);
  };
  draw();
  observe(container, draw);
  table(details, [spec.xLabel ?? "Year", ...spec.parts.map((p) => p.label)],
    spec.xs.map((v, i) => [String(v), ...spec.values[i].map((x) => spec.yFormat(x, true))]));
}

/**
 * Horizontal stacked bars, one per row, of shares that sum to about one.
 * `spec`: {title, subtitle, format, parts: [{label, color}], rows: [{label, values}]}.
 */
export function stackedBars(container, spec) {
  const { plot, tip, details } = frame(container, spec,
    spec.parts.map((p) => ({ label: p.label, color: p.color, kind: "area" })));
  const draw = () => {
    plot.querySelector("svg")?.remove();
    const w = width(plot);
    const bar = 22, gap = 30, labelH = 16;
    const h = spec.rows.length * (bar + gap + labelH) - gap + 26;
    const pos = spec.rows.map((r) => r.values.reduce((a, v) => a + Math.max(0, v), 0));
    const neg = spec.rows.map((r) => r.values.reduce((a, v) => a + Math.min(0, v), 0));
    const x = scale(Math.min(0, ...neg), Math.max(1, ...pos), 8, w - 8);
    const svg = el("svg", { width: w, height: h, viewBox: `0 0 ${w} ${h}`, role: "img", "font-size": FONT });
    svg.setAttribute("aria-label", spec.title);
    plot.insertBefore(svg, tip);
    spec.rows.forEach((row, ri) => {
      const top = ri * (bar + gap + labelH);
      const t = el("text", { x: 8, y: top + 12, class: "row-label" }, svg);
      t.textContent = row.label;
      let p = 0, n = 0;
      row.values.forEach((v, k) => {
        const [a, b] = v >= 0 ? [p, (p += v)] : [(n += v), n - v];
        const x0 = x(a), x1 = x(b);
        // 2px surface gap between segments.
        const r = el("rect", {
          x: x0 + 1, y: top + labelH, width: Math.max(0, x1 - x0 - 2), height: bar, rx: 2,
          class: "segment", tabindex: "0",
        }, svg);
        r.style.fill = spec.parts[k].color;
        const label = `${spec.parts[k].label}: ${spec.format(v)}`;
        r.setAttribute("aria-label", `${row.label}, ${label}`);
        const show = () => {
          tip.replaceChildren();
          html("div", { class: "tooltip-title" }, tip, row.label);
          const line = html("div", { class: "tooltip-row" }, tip);
          html("strong", {}, line, spec.format(v));
          html("span", {}, line, spec.parts[k].label);
          tip.hidden = false;
          const pw = plot.getBoundingClientRect().width;
          tip.style.left = `${Math.min(Math.max(0, (x0 + x1) / 2 - tip.offsetWidth / 2), pw - tip.offsetWidth)}px`;
          tip.style.top = `${top + labelH + bar + 4}px`;
        };
        r.addEventListener("pointerenter", show);
        r.addEventListener("focus", show);
        r.addEventListener("pointerleave", () => { tip.hidden = true; });
        r.addEventListener("blur", () => { tip.hidden = true; });
        // Direct label only where it fits with padding.
        const text = spec.format(v);
        if (x1 - x0 > text.length * 7 + 12) {
          const tl = el("text", { x: (x0 + x1) / 2, y: top + labelH + bar / 2 + 4, "text-anchor": "middle", class: "segment-label" }, svg);
          tl.textContent = text;
          tl.style.fill = spec.parts[k].ink ?? "#fff";
        }
      });
    });
  };
  draw();
  observe(container, draw);
  table(details, ["", ...spec.parts.map((p) => p.label)],
    spec.rows.map((r) => [r.label, ...r.values.map((v) => spec.format(v))]));
}

const observers = new WeakMap();
function observe(container, draw) {
  observers.get(container)?.disconnect();
  if (typeof ResizeObserver === "undefined") return;
  let last = container.getBoundingClientRect().width;
  const ro = new ResizeObserver(() => {
    const now = container.getBoundingClientRect().width;
    if (Math.abs(now - last) > 1) { last = now; draw(); }
  });
  ro.observe(container);
  observers.set(container, ro);
}
