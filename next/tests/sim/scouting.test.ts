// Scouting trips (FLOW-4): offered when safe, back by dusk, deterministic,
// loot and news reach the party, a mishap is treated.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { campCentre } from "../../src/sim/party-ai.ts";
import { scoutDone, scoutJobs } from "../../src/sim/scouting.ts";
import { siteEntities } from "../../src/sim/sites.ts";
import type { ActorState, EntityState, SimState } from "../../src/sim/state.ts";
import { createIslandState } from "../helpers/island-state.ts";
import { party } from "./purger-helpers.ts";

const at = (tick: number, day = 2): number => (day * 24 + tick) * STEPS_PER_OLD_TICK;

function setup(): { state: SimState; scout: ActorState; mate: ActorState; wreck: EntityState } {
  const { state, crew } = party(7, createIslandState);
  const wreck = siteEntities(state).find((s) => s.species === "wreck") as EntityState;
  assert.ok(wreck);
  wreck.seen = true;
  wreck.looted = false;
  const [scout, mate] = crew as [ActorState, ActorState];
  for (const c of crew) {
    c.stance = "work"; c.injury = 0; c.illness = 0; c.asleep = false;
    c.needs.hunger = 90; c.needs.thirst = 90; c.needs.energy = 90;
    c.task = null; c.queue = [];
  }
  state.step = at(3);
  return { state, scout, mate, wreck };
}
const notes = (events: SimEvent[]): string[] =>
  events.flatMap((e) => (e.type === "note" ? [e.text] : []));

test("scouting: a fit work-stance companion is offered a trip to a known site", () => {
  const { state, scout, wreck } = setup();
  const jobs = scoutJobs(state, scout);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.act, "search");
  assert.equal(jobs[0]?.target, wreck.id);
  assert.match(jobs[0]?.reason ?? "", /^scouting/);
});

test("scouting: not offered when unsafe, unknown, spent, or someone is already out", () => {
  const cases: [string, (s: ReturnType<typeof setup>) => void][] = [
    ["hungry", (s) => { s.scout.needs.hunger = 30; }],
    ["hurt", (s) => { s.scout.injury = 1; }],
    ["following", (s) => { s.scout.stance = "follow"; }],
    ["night", (s) => { s.state.step = at(18); }],
    ["too late", (s) => { s.state.step = at(12.5); }],
    ["unknown site", (s) => { s.wreck.seen = false; }],
    ["looted wreck", (s) => { s.wreck.looted = true; }],
    ["someone out", (s) => {
      s.mate.task = {
        act: "search", reason: "scouting the cave", claim: null, target: null, x: null, y: null,
        phase: "work", ordered: false, atStep: s.state.step,
      };
    }],
  ];
  for (const [name, spoil] of cases) {
    const s = setup();
    spoil(s);
    assert.deepEqual(scoutJobs(s.state, s.scout), [], name);
  }
  const spring = setup();
  for (const site of siteEntities(spring.state)) site.seen = site.species === "spring";
  assert.deepEqual(scoutJobs(spring.state, spring.scout), [], "a spring gives nothing to carry");
});

const searched = (s: ReturnType<typeof setup>) => ({
  act: "search", reason: "scouting the wreck", target: s.wreck.id,
  atStep: s.state.step - 600, phase: "work",
});

test("scouting: after the search the scout heads home, and tells it on arrival", () => {
  const s = setup();
  const far = campCentre(s.state, s.scout);
  s.scout.x = far.x + 30; s.scout.y = far.y;
  const events: SimEvent[] = [];
  assert.equal(scoutDone(s.state, s.scout, searched(s), events), true, "return trip assigned");
  assert.equal(s.scout.task?.reason, "bringing word home");
  // A walk-up (travel phase) or a quick failure sends nobody home.
  assert.equal(scoutDone(s.state, s.scout, { ...searched(s), phase: "travel" }, events), false);
  assert.equal(scoutDone(s.state, s.scout, { ...searched(s), atStep: s.state.step - 10 }, events), false);
  // Home: the story.
  s.scout.x = far.x; s.scout.y = far.y;
  const home = { act: "goto", reason: "bringing word home", target: s.wreck.id, atStep: s.state.step - 600, phase: "work" };
  const told = notes((() => { const e: SimEvent[] = []; scoutDone(s.state, s.scout, home, e); return e; })());
  assert.equal(told.length >= 1, true);
  assert.match(told[0] as string, new RegExp(`^${s.scout.name} `));
});

function storyOn(day: number, tweak: (s: ReturnType<typeof setup>) => void = () => {}): { text: string; s: ReturnType<typeof setup> } {
  const s = setup();
  s.state.step = at(8, day);
  tweak(s);
  const c = campCentre(s.state, s.scout);
  s.scout.x = c.x; s.scout.y = c.y;
  const e: SimEvent[] = [];
  scoutDone(s.state, s.scout,
    { act: "goto", reason: "bringing word home", target: s.wreck.id, atStep: s.state.step - 600, phase: "work" }, e);
  return { text: notes(e).join(" | "), s };
}

test("scouting: over a few weeks a trip finds loot, brings news and sometimes goes wrong", () => {
  const seen = { find: 0, news: 0, mishap: 0 };
  for (let day = 2; day < 60; day++) {
    const { text, s } = storyOn(day);
    if (/limps home/.test(text)) { seen.mishap++; assert.ok(s.scout.injury >= 1); }
    else if (/word of/.test(text)) {
      seen.news++;
      assert.ok(siteEntities(s.state).some((x) => x.seen && x.species !== "wreck"), "a new place is known");
    } else if (/is back from/.test(text)) {
      seen.find++;
      assert.ok((s.scout.inv.wood ?? 0) >= 3 || (s.scout.inv.bamboo ?? 0) >= 1, "loot in the pack");
    }
  }
  assert.ok(seen.find > 0 && seen.news > 0 && seen.mishap > 0, JSON.stringify(seen));
});

test("scouting: the same seed and day give the same story", () => {
  assert.equal(storyOn(9).text, storyOn(9).text);
});

test("scouting: a hurt scout is handed herbs by someone at camp", () => {
  let handed = false;
  for (let day = 2; day < 120 && !handed; day++) {
    const { text, s } = storyOn(day, (x) => { x.mate.inv.herbs = 2; });
    if (!/limps home/.test(text)) continue;
    handed = true;
    assert.match(text, new RegExp(`${s.mate.name} hands ${s.scout.name} herbs`));
    assert.equal(s.scout.inv.herbs, 1);
    assert.equal(s.mate.inv.herbs, 1);
  }
  assert.ok(handed, "a mishap came up");
});

test("scouting: mood moves with the outcome", () => {
  const { s } = storyOn(5, (x) => { x.scout.mood = 50; x.mate.mood = 50; });
  assert.notEqual(s.scout.mood, 50);
});
