import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url), Sv = require("../engine/survival.js"), Items = require("../engine/items.js"), P = require("../engine/planner.js");

// Every item and action has to be part of some flow the planner knows (gathered ahead, billed by an act, carrying water, answering a need, or prepared by the
// act that uses it), so nothing can be added without deciding how the castaway uses it. GAPS lists what is known to be missing; each todo that
// closes one removes it here, and the test fails when a listed gap is already closed so the list cannot go stale.
const GAPS = { items: [], ahead: [], acts: [] };
const none = () => false, q = new Proxy({}, { get: (_, k) => k == "WOOD" ? Sv.WOOD : none });
const billed = () => {
  const out = new Set();
  for (const [act, def] of Object.entries(Sv.ACTS)) {
    if (!def.bill) continue;
    for (const item of [undefined, ...Object.keys(Sv.GARMENTS)]) for (const away of [false, true])
      for (const k of Object.keys(def.bill({ inv: {}, fires: [], shelters: [] }, { act, item }, away, q) || {})) out.add(k);
  }
  return out;
};

test("every item is gathered ahead, eaten, carries water, or is billed by an act", () => {
  const b = billed(), loose = Object.keys(Items).filter(k => !Items[k].ahead && !Items[k].eat && !Items[k].holds && !b.has(k)).sort();
  assert.deepEqual(loose, [...GAPS.items].sort(), "items with no flow: " + loose + " (remove them from GAPS when fixed)");
});

test("every item an act is billed for is also gathered ahead by the planner", () => {
  const b = billed(), loose = [...b].filter(k => !Items[k]?.ahead).sort();
  assert.deepEqual(loose, [...GAPS.ahead].sort(), "billed but not gathered ahead: " + loose + " (remove them from GAPS when fixed)");
});

test("every action prepares, bills, answers a need or is plainly immediate", () => {
  const steps = new Set(P.NEEDS.map(n => n.step.act)), gathers = new Set(Object.values(Items).map(it => it.from)), dress = new Set(P.DRESS_ACTS), IMMEDIATE = ["goto", "wait", "eat", "drink"];
  const loose = Object.entries(Sv.ACTS).filter(([k, d]) => !d.bill && !d.prep && !d.prepAs && !d.runAs && !d.at && !d.labour && !gathers.has(k) && !steps.has(k) && !dress.has(k) && !IMMEDIATE.includes(k)).map(([k]) => k).sort();
  assert.deepEqual(loose, [...GAPS.acts].sort(), "actions with no flow: " + loose + " (remove them from GAPS when fixed)");
});
