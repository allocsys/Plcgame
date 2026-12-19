// Evening gathering and rhythm jobs (FLOW-3).
import assert from "node:assert/strict";
import { test } from "node:test";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { eveningGathering } from "../../src/sim/evening.ts";
import type { Job } from "../../src/sim/party-ai.ts";
import { rhythmPass } from "../../src/sim/rhythm.ts";
import { makeEntity } from "../../src/sim/entity-state.ts";
import { entitiesOfKind } from "../../src/sim/spatial.ts";
import type { ActorState, EntityState, SimState } from "../../src/sim/state.ts";
import { allocateId } from "../../src/sim/state.ts";
import { FOOD, RAW } from "../../src/rules/items.ts";
import { party } from "./purger-helpers.ts";

const TALK_STEP = (day: number): number => (day * 24 + 14) * STEPS_PER_OLD_TICK; // spring

function evening(): { state: SimState; fire: EntityState; hero: ActorState; crew: ActorState[] } {
  const { state, host, crew } = party(7);
  const fire = makeEntity(allocateId(state), "campfire", host.x, host.y);
  fire.lit = true;
  fire.fuelSteps = 1_000_000;
  state.entities.push(fire);
  for (const p of [host, ...crew]) {
    p.x = fire.x + 1; p.y = fire.y;
    p.asleep = false; p.injury = 0; p.illness = 0; p.rel.grievance = 0; p.mood = 50;
  }
  state.step = TALK_STEP(3);
  return { state, fire, hero: host, crew };
}
const run = (state: SimState): SimEvent[] => {
  const events: SimEvent[] = [];
  eveningGathering(state, events);
  return events;
};
const notes = (events: SimEvent[]): SimEvent[] => events.filter((e) => e.type === "note");

test("evening: people at a lit fire talk once, mood and bond rise", () => {
  const { state, hero, crew } = evening();
  const bonds = crew.map((c) => c.rel.bond);
  const events = run(state);
  assert.equal(notes(events).length, 1, "one journal line");
  for (const p of [hero, ...crew]) assert.equal(p.mood, 52);
  assert.ok(crew.some((c, i) => c.rel.bond > (bonds[i] as number)), "one bond warmed");
});

test("evening: once per evening, not on the next tick or the next day's wrong hour", () => {
  const { state } = evening();
  assert.equal(notes(run(state)).length, 1);
  state.step += STEPS_PER_OLD_TICK;
  assert.equal(notes(run(state)).length, 0, "the next hour is not the talk");
  state.step = TALK_STEP(4);
  assert.equal(notes(run(state)).length, 1, "tomorrow evening again");
});

test("evening: deterministic for a seed", () => {
  const a = notes(run(evening().state));
  const b = notes(run(evening().state));
  assert.deepEqual(a, b);
});

test("evening: nothing while someone is asleep, ill, hurt or bitter, or alone, or dark", () => {
  for (const spoil of [
    (c: ActorState) => { c.asleep = true; },
    (c: ActorState) => { c.illness = 1; },
    (c: ActorState) => { c.injury = 1; },
    (c: ActorState) => { c.rel.grievance = 40; },
  ]) {
    const { state, crew } = evening();
    spoil(crew[0] as ActorState);
    assert.equal(notes(run(state)).length, 0);
    assert.equal(crew[1]?.mood, 50, "no mood change either");
  }
  const far = evening();
  for (const c of far.crew) { c.x += 20; }
  assert.equal(notes(run(far.state)).length, 0, "alone at the fire");
  const dark = evening();
  entitiesOfKind(dark.state, "campfire").forEach((f) => { f.lit = false; });
  assert.equal(notes(run(dark.state)).length, 0, "no lit fire");
});

const job = (act: string, score: number): Job => ({ act, score, reason: "r" });

test("rhythm jobs: at dusk the work party heads to the fire, then sits and eats", () => {
  const { state, fire, crew } = evening();
  const mate = crew[0] as ActorState;
  mate.stance = "work";
  mate.x = fire.x + 12;
  const far = rhythmPass(state, mate, [], false).find((j) => j.act === "goto");
  assert.ok(far, "walks back");
  assert.equal(far?.x, fire.x);
  mate.x = fire.x + 1;
  mate.needs.hunger = 40;
  const meal = FOOD.find((k) => !RAW.includes(k)) as string;
  mate.inv[meal] = 2;
  const near = rhythmPass(state, mate, [], false);
  assert.ok(near.some((j) => j.act === "wait"), "sits at the fire");
  assert.ok(near.some((j) => j.act === "eat"), "and eats together");
  assert.ok(near.every((j) => j.act !== "goto"));
});

test("rhythm jobs: followers and guards keep their stance, the hero joins when idle", () => {
  const { state, fire, hero, crew } = evening();
  const mate = crew[0] as ActorState;
  mate.x = fire.x + 12;
  mate.stance = "follow";
  assert.equal(rhythmPass(state, mate, [], false).length, 0);
  mate.stance = "guard";
  assert.equal(rhythmPass(state, mate, [], false).length, 0);
  hero.x = fire.x + 12;
  assert.ok(rhythmPass(state, hero, [], true).some((j) => j.act === "goto"));
});

test("rhythm jobs: midday favours foraging, hunting and gathering, never needs or orders", () => {
  const { state, crew } = evening();
  state.step = (5 + 24 * 3) * STEPS_PER_OLD_TICK; // midday
  const mate = crew[0] as ActorState;
  const out = rhythmPass(state, mate, [job("forage", 50), job("chop", 50), job("gather", 95),
    { ...job("hunt", 50), ordered: true }], false);
  const score = (act: string): number | undefined => out.find((j) => j.act === act)?.score;
  assert.equal(score("forage"), 58);
  assert.equal(score("chop"), 50);
  assert.equal(score("gather"), 95);
  assert.equal(score("hunt"), 50);
});

test("rhythm jobs: at night a tired companion walks to the roof first", () => {
  const { state, fire, crew } = evening();
  state.step = (18 + 24 * 3) * STEPS_PER_OLD_TICK; // night
  const mate = crew[0] as ActorState;
  mate.stance = "work";
  mate.needs.energy = 50;
  assert.equal(rhythmPass(state, mate, [], false).length, 0, "no roof, no walk");
  state.entities.push(makeEntity(allocateId(state), "shelter", fire.x + 6, fire.y));
  const out = rhythmPass(state, mate, [], false);
  assert.equal(out.find((j) => j.act === "goto")?.x, fire.x + 6);
});
