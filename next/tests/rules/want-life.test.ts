// Wants come and go (FLOW-6b): fulfilment, the ignored count, and the save
// backfill. rules/want-life.ts is pure.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import { CRAFT_LEVEL, IGNORE_DAYS, cleanWantLife, dreamDone, ignoredFor, startWantLife } from "../../src/rules/want-life.ts";
import { drawDream } from "../../src/rules/wants.ts";
import { defaultStats } from "../../src/rules/bonds.ts";

const none = { craftLevel: 0, searched: false, lookoutStands: false };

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

test("want-life: old saves and junk load safely", () => {
  assert.deepEqual(cleanWantLife(undefined), startWantLife());
  assert.deepEqual(cleanWantLife([1, 2]), startWantLife());
  const life = cleanWantLife({
    fed: 12, renewAt: "soon", done: ["craft", "craft", "nope", "lookout"],
    grudge: { who: 4, until: 90 }, // an old save may still carry one: dropped
  });
  assert.deepEqual(life, { fed: 12, renewAt: null, done: ["craft", "lookout"] });
});
