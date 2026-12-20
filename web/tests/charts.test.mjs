// Checks of the chart scale logic (web/js/charts.mjs) that need no DOM.
// Run with `node --test web/tests/*.test.mjs`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { AUTO_LOG_SPAN, logTickLabel, logTicks, resolveScale } from "../js/charts.mjs";

const isOneTwoFive = (t) => {
  const m = Number((t / 10 ** Math.floor(Math.log10(t) + 1e-9)).toPrecision(6));
  return [1, 2, 5].includes(m);
};

test("log ticks are 1-2-5 values inside the range when there are few of them", () => {
  assert.deepEqual(logTicks(0.8, 12), [1, 2, 5, 10]);
  assert.deepEqual(logTicks(0.15, 0.9), [0.2, 0.5]);
  for (const [lo, hi] of [[1, 100], [0.03, 4], [3, 40], [0.9, 1.6e2]]) {
    const t = logTicks(lo, hi);
    assert.ok(t.length >= 2 && t.length <= 7, `${lo}..${hi}: ${t}`);
    assert.ok(t.every(isOneTwoFive), `${lo}..${hi}: ${t}`);
    assert.ok(t.every((v) => v >= lo / 1.0001 && v <= hi * 1.0001), `${lo}..${hi}: ${t}`);
    assert.deepEqual(t, [...t].sort((a, b) => a - b));
  }
});

test("log ticks become powers of ten over many orders of magnitude", () => {
  assert.deepEqual(logTicks(0.01, 1000), [0.01, 0.1, 1, 10, 100, 1000]);
  const wide = logTicks(1e-6, 1e9);
  assert.ok(wide.length >= 2 && wide.length <= 7, String(wide));
  assert.ok(wide.every((t) => Number.isInteger(Math.round(Math.log10(t) * 1e9) / 1e9)), String(wide));
  assert.equal(wide[0], 1e-6);
});

test("a narrow log range gets linear ticks", () => {
  assert.deepEqual(logTicks(1.1, 1.4), [1.1, 1.2, 1.3, 1.4]);
  // Distinct ticks where rounding the ends gave [1.1, 1.1].
  assert.deepEqual(logTicks(1.11, 1.14), [1.11, 1.12, 1.13, 1.14]);
  // The 1-2-5 value inside the range is kept.
  assert.deepEqual(logTicks(1.5, 3), [1.5, 2, 2.5, 3]);
  for (const [lo, hi] of [[1.11, 1.14], [1.5, 3], [0.0031, 0.0039], [4e6, 9e6], [1000.1, 1000.4]]) {
    const t = logTicks(lo, hi);
    const labels = t.map(logTickLabel);
    assert.equal(new Set(labels).size, labels.length, `${lo}..${hi}: ${labels}`);
    assert.ok(t.every((v) => v >= lo && v <= hi), `${lo}..${hi}: ${t}`);
  }
});

test("log tick labels are short and readable", () => {
  assert.equal(logTickLabel(0.05), "0.05");
  assert.equal(logTickLabel(2), "2");
  assert.equal(logTickLabel(1000), "1000");
  assert.equal(logTickLabel(1e6), "10⁶");
  assert.equal(logTickLabel(2e-4), "2×10⁻⁴");
  assert.equal(logTickLabel(5e7), "5×10⁷");
});

test("an explicit scale is kept while the data allow it", () => {
  assert.deepEqual(resolveScale([1, 2, 3], "log"), { scale: "log", logPossible: true, fallback: false });
  assert.deepEqual(resolveScale([1, 2, 3], "linear"), { scale: "linear", logPossible: true, fallback: false });
  assert.equal(resolveScale([1, 2, 3]).scale, "linear");
});

test("log falls back to linear when a value is zero or negative", () => {
  for (const values of [[1, 0, 3], [2, -0.5], [-1, -2]]) {
    assert.deepEqual(resolveScale(values, "log"), { scale: "linear", logPossible: false, fallback: true }, String(values));
    assert.deepEqual(resolveScale(values, "auto"), { scale: "linear", logPossible: false, fallback: false }, String(values));
    assert.deepEqual(resolveScale(values, "linear"), { scale: "linear", logPossible: false, fallback: false }, String(values));
  }
  assert.equal(resolveScale([], "log").scale, "linear");
  // Missing values (NaN) do not count as non-positive.
  assert.equal(resolveScale([1, NaN, 10], "log").scale, "log");
});

test("no finite data is not reported as zero or negative values", () => {
  for (const values of [[], [NaN, NaN]]) {
    assert.deepEqual(resolveScale(values, "log"), { scale: "linear", logPossible: false, fallback: false }, String(values));
  }
});

test("auto picks log above 1.5 orders of magnitude", () => {
  assert.equal(AUTO_LOG_SPAN, 1.5);
  assert.equal(resolveScale([1, 10 ** 1.4], "auto").scale, "linear");
  assert.equal(resolveScale([1, 10 ** 1.6], "auto").scale, "log");
  // Exactly 1.5 orders of magnitude is not more than the threshold.
  assert.equal(Math.log10(10 ** AUTO_LOG_SPAN), AUTO_LOG_SPAN);
  assert.equal(resolveScale([1, 10 ** AUTO_LOG_SPAN], "auto").scale, "linear");
  assert.equal(resolveScale([0.01, 0.5, 2], "auto").scale, "log");
  assert.equal(resolveScale([0.4, 0.9, 3], "auto").scale, "linear");
});
