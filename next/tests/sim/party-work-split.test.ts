// Work split (todo #15): a short party spreads over its needs, and an
// autonomous hero hands the work out by his leading stat.
import assert from "node:assert/strict";
import { test } from "node:test";
import { leading } from "../../src/rules/bonds.ts";
import { CLASS_OF } from "../../src/sim/party-split.ts";
import { MANAGE_BEAT, heroManages, manageSpan } from "../../src/sim/hero-manage.ts";
import { startHeroAutonomy } from "../../src/sim/party-decide.ts";
import { heroPerson } from "../../src/sim/relations.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

// A hero with two companions, nothing in the packs (so food and wood
// are both short), everybody content and idle.
function party(will: number): { state: SimState; hero: ActorState; crew: ActorState[] } {
  const state = createState(7);
  startHeroAutonomy(state);
  const hero = state.actors[0] as ActorState;
  step(state, [
    { kind: "recruit", actor: hero.id, candidate: 0 },
    { kind: "recruit", actor: hero.id, candidate: 1 },
  ]);
  hero.background = "";
  hero.traits = [];
  hero.stats.will = will;
  const crew = state.actors.slice(1);
  for (const actor of state.actors) actor.inv = {};
  for (const c of crew) {
    c.rel.bond = 80;
    c.rel.grievance = 0;
    c.mood = 80;
    c.task = null;
    c.order = null;
    c.queue = [];
  }
  return { state, hero, crew };
}
const ordered = (crew: ActorState[]): ActorState[] =>
  crew.filter((c) => c.task?.ordered && CLASS_OF[c.task.act] !== undefined);

test("the hero's leading stat sets how many hand-outs a beat", () => {
  assert.equal(manageSpan(1), 1);
  assert.equal(manageSpan(3), 2);
  assert.equal(manageSpan(5.5), 3);
});

test("a strong leader splits two short needs across both companions", () => {
  const { state, hero, crew } = party(5);
  assert.ok(leading(heroPerson(state)) >= 4.5);
  const given = heroManages(state, hero, []);
  assert.equal(given, 2, "food and wood handed out");
  const classes = ordered(crew).map((c) => CLASS_OF[(c.task as { act: string }).act]);
  assert.equal(new Set(classes).size, 2, `different jobs (${classes.join(", ")})`);
});

test("a weak leader hands out less per beat", () => {
  const { state, hero, crew } = party(1);
  assert.ok(leading(heroPerson(state)) < 2);
  const given = heroManages(state, hero, []);
  assert.equal(given, 1, "he can only juggle one hand-out");
  assert.equal(ordered(crew).length, 1);
});

test("a need someone already holds is not handed out twice", () => {
  const { state, hero, crew } = party(5);
  heroManages(state, hero, []);
  const before = ordered(crew).map((c) => c.id).sort();
  assert.equal(heroManages(state, hero, []), 0, "nothing new to cover");
  assert.deepEqual(ordered(crew).map((c) => c.id).sort(), before);
});

test("a companion who refused is not asked again while they wait", () => {
  const { state, hero, crew } = party(5);
  for (const c of crew) c.askWaitStep = state.step + 400;
  assert.equal(heroManages(state, hero, []), 0);
  assert.equal(ordered(crew).length, 0);
});

test("left alone, the working party spreads over food and wood", () => {
  const { state, hero, crew } = party(5);
  for (const c of crew) c.stance = "work";
  hero.decideStep = state.step + 100;
  let spread = false;
  for (let n = 0; n < MANAGE_BEAT * 12; n++) {
    step(state, []);
    const classes = state.actors
      .map((a) => CLASS_OF[a.task?.act ?? a.action?.actionId ?? ""])
      .filter((cls) => cls !== undefined);
    if (new Set(classes).size >= 2) spread = true;
  }
  assert.ok(spread, "at some point the party works on two different needs");
});
