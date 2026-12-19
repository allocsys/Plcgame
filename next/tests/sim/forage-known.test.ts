// FORAGE-2: a host in a real game plans only gear he has thought of,
// and says what idea he is missing when his lean needs one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultStats } from "../../src/rules/bonds.ts";
import { ponderLine } from "../../src/rules/forage-mind.ts";
import { ticksToSteps } from "../../src/rules/time-scale.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { missingIdea } from "../../src/sim/food-foresight.ts";
import { updateForagePonder } from "../../src/sim/forage-ponder.ts";
import { jobForAct } from "../../src/sim/party-ai.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";

function setup(): { state: SimState; hero: ActorState } {
  const state = createState(7);
  state.step = ticksToSteps(200);
  const hero = state.actors[0] as ActorState;
  hero.stats = { ...defaultStats(), int: 5, intuition: 5 };
  hero.traits = [];
  hero.tools = {};
  hero.inv = { wood: 9, leaves: 9, stones: 9 };
  hero.skillXp = {};
  return { state, hero };
}

test("known: a real-game host is not planned a make job for gear he has not thought of", () => {
  const { state, hero } = setup();
  state.heroAuto = true;
  assert.equal(jobForAct(state, hero, "make", 55, "a spear", { item: "spear" }), null);
  hero.mind.known.push("spear");
  assert.ok(jobForAct(state, hero, "make", 55, "a spear", { item: "spear" }), "once thought of");
});

test("known: direct play and companions are never gated", () => {
  const { state, hero } = setup();
  state.heroAuto = false;
  assert.ok(jobForAct(state, hero, "make", 55, "a spear", { item: "spear" }));
  state.heroAuto = true;
  const mate = state.actors.find((a) => a.id !== hero.id);
  if (mate) {
    mate.inv = { wood: 9, leaves: 9, stones: 9 };
    assert.ok(jobForAct(state, mate, "make", 55, "a spear", { item: "spear" }));
  }
});

test("known: hunting names the tool he cannot think of yet, and not once he holds or knows one", () => {
  const { state, hero } = setup();
  state.heroAuto = true;
  assert.equal(missingIdea(state, hero, "hunt"), "spear");
  assert.equal(missingIdea(state, hero, "fish"), null);
  hero.mind.known.push("spear");
  assert.equal(missingIdea(state, hero, "hunt"), "bow");
  hero.tools = { spear: 5 } as never;
  assert.equal(missingIdea(state, hero, "hunt"), null);
});

test("known: the ponder line adds the missing idea", () => {
  assert.ok(ponderLine([], "hunt", "bow").includes("make a bow"));
  assert.ok(!ponderLine([], "hunt").includes("If only"));
});

test("known: a hunter pondering without a spear says so in the note", () => {
  const { state, hero } = setup();
  state.heroAuto = true;
  hero.background = "hunter";
  hero.skillXp = { hunting: 400 };
  for (const e of state.entities) {
    if (e.stocks.forage) e.stocks.forage = { left: 0, atStep: state.step };
  }
  const events: SimEvent[] = [];
  updateForagePonder(state, events);
  const text = events.flatMap((e) => (e.type === "note" ? [e.text] : []))[0] ?? "";
  assert.ok(text.includes("hunt"), text);
  assert.ok(text.includes("make a spear"), text);
});
