// Scenario controls, request building and series extraction for the scenario explorer.
//
// Pure functions without DOM access, so that `node --test` can check them (web/tests/). The
// model itself is the Lean code compiled to WebAssembly (web/wasm/); this file only turns
// slider values into the JSON patches the model merges onto a preset (AiSociety/Web.lean) and
// picks series out of its results.

/** Set `obj.a.b.c = value` for `path = ["a", "b", "c"]`, creating objects on the way. */
export function setPath(obj, path, value) {
  let o = obj;
  for (const k of path.slice(0, -1)) {
    if (o[k] === undefined) o[k] = {};
    o = o[k];
  }
  o[path[path.length - 1]] = value;
  return obj;
}

export function getPath(obj, path) {
  return path.reduce((o, k) => (o === undefined ? undefined : o[k]), obj);
}

const pct = (digits = 0) => (v) => `${(v * 100).toFixed(digits)}%`;
const fixed = (digits) => (v) => v.toFixed(digits);
const times = (v) => `${v.toFixed(1)}×`;
const mean = (xs) => xs.reduce((a, x) => a + x, 0) / xs.length;
/** Values at or above this mean "no cap" (the scenario files use 100). */
export const NO_CAP = 10;

/** Economy controls. `path` is relative to `params`; `group` is the index in `params.groups`. */
function param(id, section, label, path, min, max, step, format, help) {
  return {
    id, section, label, min, max, step, format, help,
    get: (sc) => getPath(sc.params, path),
    set: (patch, v) => setPath(patch, path, v),
  };
}

function groupParam(id, section, label, group, key, min, max, step, format, help) {
  return {
    id, section, label, min, max, step, format, help,
    get: (sc) => sc.params.groups[group][key],
    set: (patch, v) => { patch.groups[group][key] = v; },
  };
}

/** Constant time path `{initial, final, halfLife}` with the same value throughout. */
const constantPath = (v) => ({ initial: v, final: v, halfLife: 0 });

function chainParam(id, label, path, min, max, step, format, help, kind = "plain") {
  return {
    id, section: "chain", label, min, max, step, format, help,
    get: (chain) => {
      const v = getPath(chain.valueChain.valueChain, path);
      return kind === "constant" ? v.final : v;
    },
    set: (patch, v) => setPath(patch, path, kind === "constant" ? constantPath(v) : v),
  };
}

export const SECTIONS = [
  { id: "ai", title: "AI technology" },
  { id: "policy", title: "Policy" },
  { id: "structure", title: "Economy (key uncertainties)" },
  { id: "chain", title: "Value chain" },
];

export const CONTROLS = [
  param("midpoint", "ai", "Capability: year AI reaches half its ceiling", ["capability", "midpointYear"],
    2026, 2070, 1, fixed(0), "Midpoint of the logistic capability path (T1). Earlier means faster AI."),
  param("steepness", "ai", "Capability: steepness", ["capability", "steepness"],
    0.05, 0.8, 0.01, fixed(2), "Logistic slope per year; 0.2 takes capability from 12% to 88% of its ceiling in about 20 years."),
  groupParam("ceilingRoutine", "ai", "Breadth: routine tasks AI can eventually do", 0, "maxAutomation",
    0.2, 1, 0.01, pct(), "Automation ceiling for workers without a degree (φ̄)."),
  groupParam("ceilingNonroutine", "ai", "Breadth: non-routine tasks AI can eventually do", 1, "maxAutomation",
    0.1, 1, 0.01, pct(), "Automation ceiling for workers with a degree (φ̄)."),
  param("adoption", "ai", "Adoption speed", ["adoption", "speed"],
    0.02, 0.8, 0.005, fixed(3), "Logistic adoption rate κ per year once automation pays; the calibrated value is the median of past technologies."),
  {
    id: "newTasks", section: "ai", label: "New-task creation (share of tasks per year)",
    min: 0, max: 0.03, step: 0.0005, format: pct(2),
    help: "Rate at which new labour-intensive tasks appear (ν), averaged over the groups; the calibrated baseline has 0.5% a year. Moving it scales both groups' rates in proportion.",
    get: (sc) => mean(sc.params.groups.map((g) => g.newTaskRate)),
    set: (patch, v, sc) => {
      const m = mean(sc.params.groups.map((g) => g.newTaskRate));
      sc.params.groups.forEach((g, i) => { patch.groups[i].newTaskRate = m > 0 ? g.newTaskRate * (v / m) : v; });
    },
  },
  param("priceDecline", "ai", "AI capital gets cheaper by (per year)", ["aiCapital", "priceDecline"],
    0, 0.3, 0.005, pct(1), "Fall of the price of AI capital and compute relative to output (g_p); ICT 2010–2024: 4.1%."),
  param("retraining", "policy", "Retraining programme (× speed of retraining)", ["policy", "retrainingBoost"],
    1, 5, 0.1, times, "Multiplier on the retraining and reallocation rates; costs half a mean wage per trainee."),
  param("aiTax", "policy", "Tax on AI capital income", ["policy", "aiTax"],
    0, 0.8, 0.01, pct(), "Tax on net AI-capital income after the capital income tax (τ_C)."),
  param("capitalTax", "policy", "Capital income tax", ["fiscal", "capitalTax"],
    0, 0.6, 0.01, pct(), "Tax on all capital income (τ_K)."),
  param("ubi", "policy", "Universal basic income (share of output per adult)", ["policy", "ubiShare"],
    0, 0.3, 0.005, pct(1), "Paid to every adult; any budget gap is closed by a lump-sum transfer."),
  param("hours", "policy", "Working-time reduction", ["policy", "hoursReduction"],
    0, 0.3, 0.01, pct(), "Shorter hours for everyone (Δh)."),
  param("policyStart", "policy", "Policies start in", ["policy", "startYear"],
    2026, 2050, 1, fixed(0), "Policies phase in over five years from this year."),
  param("sigma", "structure", "Substitutability of AI and labour (σ)", ["production", "taskElasticity"],
    0.3, 0.95, 0.01, fixed(2), "Elasticity between AI-performed tasks and labour. The key uncertainty: estimates 0.4–1.25; at 0.9 and above fast AI makes output explode."),
  param("sigmaL", "structure", "Substitutability between skill groups (σ_L)", ["production", "skillElasticity"],
    0.8, 3, 0.05, fixed(2), "Katz & Murphy (1992): 1.4; later estimates 1.6–2.9."),
  chainParam("providers", "Effective number of frontier model providers", ["providers", "number"],
    1, 20, 0.1, fixed(1), "Cournot competitors; their markup is capped by open-weight models.", "constant"),
  chainParam("computeMarkup", "Compute scarcity markup at the start", ["compute", "markup", "initial"],
    0, 3, 0.05, pct(), "Markup of compute and energy over cost in 2025; it fades to its final value."),
  chainParam("openWeight", "Open-weight cap on provider markups (long run)", ["providers", "openWeightPremium", "final"],
    0, 2.5, 0.01, (v) => (v >= NO_CAP ? "no cap" : pct()(v)), "Quality premium of frontier over open-weight models, which caps the providers' markup."),
  chainParam("intermediaries", "Effective number of intermediaries (apps, platforms)", ["intermediaries", "number"],
    1, 30, 0.1, fixed(1), "Cournot competitors between providers and adopting firms.", "constant"),
  chainParam("passThrough", "Pass-through to consumers (long run)", ["adopters", "passThrough", "final"],
    0, 1, 0.01, pct(), "Share of the adopting firms' cost savings passed on in lower prices."),
];

/**
 * Control values `{id: value}` of a resolved scenario and a value chain (an entry of
 * `site.json`'s `valueChains`); `baseline` is the baseline scenario.
 */
export function readControls(scenario, valueChain, baseline) {
  const values = {};
  for (const c of CONTROLS) {
    values[c.id] = c.section === "chain" ? c.get(valueChain) : c.get(scenario, baseline);
  }
  values.demand = valueChain.valueChain.valueChain.demand ?? "isoelastic";
  return values;
}

/** Clamp a value to a control's range and step grid. */
export function clampToControl(c, v) {
  const x = Math.min(c.max, Math.max(c.min, v));
  const n = Math.round((x - c.min) / c.step);
  return Number((c.min + n * c.step).toFixed(10));
}

/**
 * Request for AiSociety/Web.lean: the preset's resolved scenario and value chain followed by
 * patches with the control values. Only controls whose value differs from the preset's are
 * written, so a preset with untouched sliders runs exactly as its scenario file.
 */
export function buildRequest(scenario, valueChain, baseline, values, { withValueChain = true } = {}) {
  const patch = { groups: scenario.params.groups.map(() => ({})) };
  const vcPatch = {};
  const own = readControls(scenario, valueChain, baseline);
  for (const c of CONTROLS) {
    const v = values[c.id];
    if (v === undefined || v === own[c.id]) continue;
    if (c.section === "chain") c.set(vcPatch, v);
    else c.set(patch, v, scenario, baseline);
  }
  if (values.demand && values.demand !== own.demand) vcPatch.demand = values.demand;
  const request = { scenario: [scenario, { params: patch }] };
  if (withValueChain) request.valueChain = [valueChain.valueChain, { valueChain: vcPatch }];
  return request;
}

/** Series `[[year, value]]` of a results field; `group` picks one element of per-group arrays. */
export function series(records, field, group) {
  return records.map((r) => [r.year, group === undefined ? r[field] : r[field][group]]);
}

/** Model side of a back-test comparison, transformed as in AiSociety/Calibration.lean. */
export function backtestModelSeries(records, spec) {
  const value = (r, m) => {
    const v = m.group === undefined ? r[m.field] : r[m.field][m.group];
    return m.divideBy ? v / value(r, m.divideBy) : v;
  };
  const base = records.find((r) => r.year === spec.baseYear);
  if (!base) throw new Error(`no record for base year ${spec.baseYear}`);
  const v0 = value(base, spec.model);
  const transform = {
    level: (v) => v,
    difference: (v) => v - v0,
    logratio: (v) => Math.log(v / v0),
  }[spec.transform];
  if (!transform) throw new Error(`unknown transform ${spec.transform}`);
  return records.map((r) => [r.year, transform(value(r, spec.model))]);
}

/** Parts of the AI surplus, in the order of the value-chain charts. */
export const SURPLUS_PARTS = [
  { key: "workers", label: "Workers" },
  { key: "compute", label: "Compute and energy" },
  { key: "providers", label: "Model providers" },
  { key: "intermediaries", label: "Intermediaries" },
  { key: "owners", label: "Owners of adopting firms" },
  { key: "consumers", label: "Consumers" },
];

/** Y scales a reader can choose on charts that offer a linear/log toggle. */
export const SCALES = ["linear", "log"];

/**
 * Encode control values for the URL fragment (`#midpoint=2031&…`); only non-preset values, and
 * the y scales the reader chose (`scale-wages=log`).
 */
export function encodeState(presetId, chainId, values, presetValues, scales = {}) {
  const q = new URLSearchParams();
  q.set("preset", presetId);
  q.set("chain", chainId);
  for (const [k, v] of Object.entries(values)) {
    if (v !== presetValues[k]) q.set(k, String(v));
  }
  for (const [chart, s] of Object.entries(scales)) {
    if (SCALES.includes(s)) q.set(`scale-${chart}`, s);
  }
  return q.toString();
}

/** Inverse of `encodeState`; unknown keys and out-of-range values are dropped or clamped. */
export function decodeState(hash) {
  const q = new URLSearchParams(hash.replace(/^#/, ""));
  const out = { preset: q.get("preset"), chain: q.get("chain"), values: {}, scales: {} };
  for (const c of CONTROLS) {
    if (!q.has(c.id)) continue;
    const v = Number(q.get(c.id));
    if (Number.isFinite(v)) out.values[c.id] = clampToControl(c, v);
  }
  const d = q.get("demand");
  if (d === "isoelastic" || d === "linear") out.values.demand = d;
  for (const [k, v] of q) {
    const m = /^scale-([a-z]+)$/.exec(k);
    if (m && SCALES.includes(v)) out.scales[m[1]] = v;
  }
  return out;
}
