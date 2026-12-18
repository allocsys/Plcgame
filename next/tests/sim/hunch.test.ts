// P6 Hunch (plan.md section 7): some recipes are gated for the host in a
// real game. The voice can plant the idea, or he works it out himself.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanMind, startMind } from "../../src/rules/mind.ts";
import {
  GATED, NATURAL_AT, cleanKnown, closeness, discoversUnaided, gatedDef, hunchFit,
} from "../../src/rules/hunch.ts";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import type { ActorState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function heroOf(seed: number, auto = true): { state: ReturnType<typeof createState>; hero: ActorState } {
  const state = createState(seed);
  const hero = state.actors[0];
  if (!hero) throw new Error("no hero");
  state.heroAuto = auto;
  hero.inv.wood = 4;
  hero.inv.leaves = 4;
  return { state, hero };
}

const rejected = (events: SimEvent[]): boolean => events.some((e) => e.type === "commandRejected");
const hasNote = (events: SimEvent[], part: string): boolean =>
  events.some((e) => e.type === "note" && e.text.includes(part));

test("hunch rules: closeness grows with skill, mind and materials", () => {
  const { hero } = heroOf(1);
  const empty = closeness("spear", hero.stats, {}, {});
  const stocked = closeness("spear", hero.stats, {}, { wood: 3 });
  const skilled = closeness("spear", hero.stats, { hunting: 40 }, { wood: 3 });
  assert.ok(stocked > empty && skilled > stocked);
  const sharp = { ...hero.stats, int: 5, intuition: 5 };
  assert.ok(closeness("spear", sharp, {}, {}) > empty);
  assert.equal(closeness("campfire", hero.stats, {}, {}), 0, "not a gated recipe");
  assert.ok(hunchFit(1) > hunchFit(0));
  assert.ok(gatedDef("shelter") && gatedDef("spear") && !gatedDef("axe"));
});

test("unaided discovery: close enough, or the latest day has come", () => {
  assert.ok(discoversUnaided("spear", NATURAL_AT, 0));
  assert.ok(!discoversUnaided("spear", 0.2, 1));
  assert.ok(discoversUnaided("spear", 0.2, (GATED.spear as { day: number }).day));
  assert.ok(!discoversUnaided("axe", 1, 99), "only gated recipes");
});

test("known recipes survive a save, junk drops, an older save knows none", () => {
  assert.deepEqual(startMind().known, []);
  assert.deepEqual(cleanMind({ known: ["spear", "spear", "axe", 5] }).known, ["spear"]);
  assert.deepEqual(cleanMind({ strain: 5 }).known, []);
  assert.deepEqual(cleanKnown("spear"), []);
});

test("in a real game the host cannot make a gated recipe until he knows it", () => {
  const { state, hero } = heroOf(3);
  const events = step(state, [{ kind: "craft", actor: hero.id, recipe: "spear" }]);
  assert.ok(rejected(events), "spear is gated");
  const make = step(state, [{ kind: "nudge", actor: hero.id, nudge: "make", recipe: "spear" }]);
  assert.ok(rejected(make), "a Make nudge is refused too");
  assert.equal(hero.mind.pending, null);
});

test("with heroAuto off nothing is gated", () => {
  const { state, hero } = heroOf(3, false);
  const events = step(state, [{ kind: "craft", actor: hero.id, recipe: "spear" }]);
  assert.ok(!rejected(events));
});

test("a Hunch either teaches the recipe or is lost, and it costs him", () => {
  let landed = 0;
  let lost = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const { state, hero } = heroOf(seed);
    hero.stats.will = 3;
    step(state, [{ kind: "nudge", actor: hero.id, nudge: "hunch", recipe: "spear" }]);
    assert.ok(hero.mind.strain > 5, `strain ${hero.mind.strain}: a hunch is not free`);
    assert.equal(hero.mind.recent.length, 1);
    if (hero.mind.known.includes("spear")) {
      landed += 1;
      assert.ok(hero.mind.suspicion > 4.5);
      const after = step(state, [{ kind: "craft", actor: hero.id, recipe: "spear" }]);
      assert.ok(!rejected(after), "now he can make it");
    } else {
      lost += 1;
      assert.ok(hero.mind.suspicion > 1.9 && hero.mind.suspicion < 2.5);
    }
  }
  assert.ok(landed > 0, "some hunches land");
  assert.ok(lost > 0, "some are lost");
});

test("a Hunch for a known or ungated recipe costs nothing or is refused", () => {
  const { state, hero } = heroOf(3);
  const bad = step(state, [{ kind: "nudge", actor: hero.id, nudge: "hunch", recipe: "campfire" }]);
  assert.ok(rejected(bad), "campfire is not gated");
  const none = step(state, [{ kind: "nudge", actor: hero.id, nudge: "hunch" }]);
  assert.ok(rejected(none), "a hunch needs a recipe");
  hero.mind.known.push("bow");
  const known = step(state, [{ kind: "nudge", actor: hero.id, nudge: "hunch", recipe: "bow" }]);
  assert.ok(hasNote(known, "already know"));
  assert.equal(hero.mind.strain, 0);
});

test("a pounding head hears no hunch", () => {
  const { state, hero } = heroOf(3);
  hero.mind.strain = 90;
  const events = step(state, [{ kind: "nudge", actor: hero.id, nudge: "hunch", recipe: "spear" }]);
  assert.ok(hasNote(events, "pounding"));
  assert.ok(!hero.mind.known.includes("spear"));
});

test("noon: a sharp, stocked hero works out a spear, a late recipe waits", () => {
  const { state, hero } = heroOf(5);
  hero.stats.int = 5;
  hero.stats.intuition = 5;
  hero.skillXp.hunting = 40;
  hero.inv.wood = 5;
  state.step = STEPS_PER_DAY / 2 - 5;
  let said = false;
  for (let n = 0; n < 20; n++) {
    if (hasNote(step(state, []), "how a spear is made")) said = true;
  }
  assert.ok(hero.mind.known.includes("spear"));
  assert.ok(said, "he says so");
  assert.ok(!hero.mind.known.includes("mortar"), "a late recipe is not ready on day one");
});

test("noon: by day three a plain host has thought of spear and shelter", () => {
  const { state, hero } = heroOf(5);
  state.step = 3 * STEPS_PER_DAY + STEPS_PER_DAY / 2 - 5;
  for (let n = 0; n < 20; n++) step(state, []);
  assert.ok(hero.mind.known.includes("spear"));
  assert.ok(hero.mind.known.includes("shelter"));
  assert.ok(!hero.mind.known.includes("bow"), "the bow comes later");
});
