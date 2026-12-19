// Wants come and go (FLOW-6b): fulfilment, the ignored count, steals and
// grudge, and the save backfill. rules/want-life.ts is pure.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import {
  CRAFT_LEVEL, GRUDGE_FIT, IGNORE_DAYS, STEAL_WINDOW_DAYS, cleanWantLife, dreamDone, grudgeFit, ignoredFor,
  startWantLife, stealNext,
} from "../../src/rules/want-life.ts";
import { drawDream } from "../../src/rules/wants.ts";
import type { WantAct } from "../../src/rules/wants.ts";
import { defaultStats } from "../../src/rules/bonds.ts";

const none = { craftLevel: 0, searched: false, lookoutStands: false };
const suggest = (who: number | null): WantAct =>
  ({ t: "suggest", action: "chop", targetKind: null, recipe: null, night: false, who });

test("want-life: each dream has its own way to finish", () => {
  assert.equal(dreamDone("craft", { ...none, craftLevel: CRAFT_LEVEL - 1 }), false);
  assert.equal(dreamDone("craft", { ...none, craftLevel: CRAFT_LEVEL }), true);
  assert.equal(dreamDone("others", none), false);
  assert.equal(dreamDone("others", { ...none, searched: true }), true);
  assert.equal(dreamDone("lookout", none), false);
  assert.equal(dreamDone("lookout", { ...none, lookoutStands: true }), true);
});

test("want-life: a new dream skips the ones he has lived out, and runs dry", () => {
  const input = { traits: ["loyal"], background: "castaway", stats: defaultStats(), seed: 3 };
  assert.deepEqual(drawDream(input), { kind: "dream", id: "others" });
  assert.notEqual(drawDream(input, ["others"])?.id, "others");
  assert.equal(drawDream(input, ["craft", "others", "lookout"]), null);
  assert.deepEqual(drawDream(input, ["craft"]), drawDream(input, ["craft"]), "deterministic");
});

test("want-life: unfed long enough is ignored, and not before", () => {
  const life = { ...startWantLife(), fed: 0 };
  assert.equal(ignoredFor(life, IGNORE_DAYS * STEPS_PER_DAY - 1), false);
  assert.equal(ignoredFor(life, IGNORE_DAYS * STEPS_PER_DAY), true);
  assert.equal(ignoredFor(startWantLife(), 99 * STEPS_PER_DAY), false, "never fed is not counted until first seen");
});

test("want-life: the second steal by the same companion inside the window is a grudge", () => {
  const first = stealNext(null, 5, 100);
  assert.equal(first.grudge, false);
  assert.deepEqual(first.steals, { who: 5, count: 1, first: 100 });
  assert.equal(stealNext(first.steals, 5, 100 + STEPS_PER_DAY).grudge, true);
  assert.equal(stealNext(first.steals, 6, 200).grudge, false, "a different companion starts a new tally");
  assert.deepEqual(stealNext(first.steals, 6, 200).steals, { who: 6, count: 1, first: 200 });
  const late = stealNext(first.steals, 5, 100 + STEAL_WINDOW_DAYS * STEPS_PER_DAY + 1);
  assert.equal(late.grudge, false, "too late: the old steal is forgotten");
  assert.equal(late.steals?.first, 100 + STEAL_WINDOW_DAYS * STEPS_PER_DAY + 1);
});

test("want-life: a grudge makes a thought that asks him worse, and only him", () => {
  const grudge = { who: 5, until: 999 };
  assert.equal(grudgeFit(grudge, suggest(5), 0.6), 0.6 + GRUDGE_FIT);
  assert.equal(grudgeFit(grudge, suggest(6), 0.6), 0.6);
  assert.equal(grudgeFit(grudge, suggest(null), 0.6), 0.6);
  assert.equal(grudgeFit(grudge, { ...suggest(5), t: "do" }, 0.6), 0.6, "only a suggestion to him");
  assert.equal(grudgeFit(null, suggest(5), 0.6), 0.6);
  assert.equal(grudgeFit(grudge, suggest(5), 0.1), 0, "fit stays within 0..1");
});

test("want-life: old saves and junk load safely", () => {
  assert.deepEqual(cleanWantLife(undefined), startWantLife());
  assert.deepEqual(cleanWantLife([1, 2]), startWantLife());
  const life = cleanWantLife({
    fed: 12, renewAt: "soon", done: ["craft", "craft", "nope", "lookout"],
    grudge: { who: 4, until: 90 }, steals: { who: 4, count: 1 },
  });
  assert.deepEqual(life, { fed: 12, renewAt: null, done: ["craft", "lookout"], grudge: { who: 4, until: 90 }, steals: null });
});
