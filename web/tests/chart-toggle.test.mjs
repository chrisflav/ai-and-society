// The linear/log toggle of lineChart (web/js/charts.mjs), built on a minimal fake DOM.
import { test } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom } from "./fake-dom.mjs";

const document = installFakeDom();
const { lineChart } = await import("../js/charts.mjs");

function chart(points, extra = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const changes = [];
  lineChart(container, {
    title: "Wages", subtitle: "2020 dollars", yFormat: (v) => String(v), scaleToggle: true,
    onScaleChange: (s) => changes.push(s),
    series: [{ label: "Scenario", color: "#000", points }],
    ...extra,
  });
  const q = (sel) => container.querySelector(sel);
  return { container, changes, button: q(".scale-toggle"), subtitle: q(".chart-subtitle"), note: q(".chart-note") };
}

const yearly = (values) => values.map((v, i) => [2020 + i, v]);

test("the toggle switches between linear and log and reports the choice", () => {
  const { container, changes, button, subtitle, note } = chart(yearly([1, 3, 10, 30]));
  assert.equal(button.getAttribute("aria-pressed"), "false");
  assert.equal(button.hasAttribute("aria-disabled"), false);
  assert.equal(subtitle.textContent, "2020 dollars, linear scale");
  assert.equal(note.hidden, true);
  assert.equal(button.hasAttribute("aria-describedby"), false);
  button.click();
  assert.equal(button.getAttribute("aria-pressed"), "true");
  assert.equal(subtitle.textContent, "2020 dollars, logarithmic scale");
  assert.deepEqual(changes, ["log"]);
  assert.ok(container.querySelector("svg"));
  button.click();
  assert.equal(button.getAttribute("aria-pressed"), "false");
  assert.equal(subtitle.textContent, "2020 dollars, linear scale");
  assert.deepEqual(changes, ["log", "linear"]);
});

test("without a subtitle the scale is named on its own", () => {
  const { subtitle } = chart(yearly([1, 100]), { subtitle: undefined, yScale: "auto" });
  assert.equal(subtitle.textContent, "Logarithmic scale");
});

test("with zero or negative values the toggle stays focusable and says why it does nothing", () => {
  for (const yScale of ["linear", "auto"]) {
    const { changes, button, subtitle, note } = chart(yearly([-1, 2, 5]), { yScale });
    assert.equal(button.getAttribute("aria-disabled"), "true", yScale);
    assert.equal(button.hasAttribute("disabled"), false, yScale);
    assert.equal(note.hidden, false, yScale);
    assert.match(note.textContent, /^Logarithmic scale not available: some values are zero or negative/, yScale);
    assert.equal(button.getAttribute("aria-describedby"), note.id, yScale);
    assert.ok(note.id, yScale);
    button.click();
    assert.equal(button.getAttribute("aria-pressed"), "false", yScale);
    assert.equal(subtitle.textContent, "2020 dollars, linear scale", yScale);
    assert.deepEqual(changes, [], yScale);
  }
});

test("asking for log with zero values shows the fallback note", () => {
  const { button, note } = chart(yearly([0, 2, 5]), { yScale: "log" });
  assert.equal(button.getAttribute("aria-pressed"), "false");
  assert.match(note.textContent, /linear scale is shown instead of the logarithmic one/);
  assert.equal(button.getAttribute("aria-describedby"), note.id);
  assert.equal(note.hasAttribute("role"), false);
});

test("a chart without finite data does not claim zero or negative values", () => {
  const { button, note } = chart(yearly([NaN, NaN]), { yScale: "log" });
  assert.equal(button.getAttribute("aria-disabled"), "true");
  assert.equal(note.textContent, "No data to show.");
  assert.doesNotMatch(note.textContent, /zero or negative/);
});
