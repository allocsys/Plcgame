// Colony C-3 sim: night roster presets, alerts board,
// recruitment guardrails. Direct mode unchanged. No UI.
import assert from "node:assert/strict";
import { test } from "node:test";
import { addColonyTask, setStockTarget, startColony } from "../../src/sim/colony.ts";
import {
  arrivalFactor, colonyAlerts, nightPresetOf, partyCapFor,
  recruitmentOutlook, rosterPhase, setNightPreset,
} from "../../src/sim/colony-night.ts";
import { addCompanion, inviteNewcomer } from "../../src/sim/companions.ts";
import { candidates } from "../../src/sim/party-decide.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { allocateId, createState, makeActor, makeEntity } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";

const atHour = (state: SimState, h: number): void => {
  state.step = Math.floor(h * STEPS_PER_OLD_TICK);
};
function fresh(): { state: SimState; hero: ActorState; mate: ActorState } {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  const mate = makeActor(allocateId(state), null, "companion",
    hero.x + 1, hero.y, 1.9, "Mara");
  mate.stance = "work";
  state.actors.push(mate);
  return { state, hero, mate };
}
const grow = (state: SimState, hero: ActorState, n: number): ActorState[] => {
  const out: ActorState[] = [];
  for (let i = 0; i < n; i++) {
    const a = makeActor(allocateId(state), null, "companion",
      hero.x + i, hero.y + 2, 1.9, `P${i}`);
    a.stance = "work";
    state.actors.push(a);
    out.push(a);
  }
  return out;
};

test("direct mode: no roster, no alerts, cap 3", () => {
  const { state, hero, mate } = fresh();
  atHour(state, 18);
  assert.equal(rosterPhase(state, mate), "day");
  assert.equal(setNightPreset(state, mate.id, "watch"), false);
  assert.deepEqual(colonyAlerts(state).alerts, []);
  assert.equal(partyCapFor(state), 3);
  assert.equal(arrivalFactor(state), 1);
  for (let n = 0; n < 300; n++) step(state, []);
  assert.equal(hero.asleep, false, "direct hero never roster-sleeps");
});

test("dusk preset: host beds at dusk, wakes at dawn", () => {
  const { state, hero } = fresh();
  startColony(state);
  atHour(state, 15); // spring dusk from 14
  assert.equal(nightPresetOf(state, hero.id), "dusk");
  assert.equal(rosterPhase(state, hero), "sleep");
  const top = candidates(state, hero)[0];
  // C-5: defence (home/firewood) outranks bedtime until safe.
  assert.ok(["roster bedtime", "home before dark", "firewood before sleep",
    "relight the hearth"].includes(top?.reason ?? ""), top?.reason);
  assert.ok(candidates(state, hero).some((j) => j.reason === "roster bedtime"));
  hero.decideStep = 0;
  for (let n = 0; n < 3000 && !hero.asleep; n++) step(state, []); // C-5: firewood/fire first
  assert.equal(hero.asleep, true, "host sleeps in colony");
  atHour(state, 1); // after dawn fade, next day tick 1
  state.step += 24 * STEPS_PER_OLD_TICK;
  for (let n = 0; n < 50 && hero.asleep; n++) step(state, []);
  assert.equal(hero.asleep, false, "dawn wakes the host");
});

test("watch preset: awake first half, bed at mid-night", () => {
  const { state, mate } = fresh();
  startColony(state);
  assert.equal(setNightPreset(state, mate.id, "watch"), true);
  atHour(state, 17); // night from 16, mid-night 20
  assert.equal(rosterPhase(state, mate), "watch");
  mate.needs.energy = 25; // worn out, but roster holds
  assert.ok(!candidates(state, mate).some(
    (j) => j.act === "sleep" && j.score < 100));
  atHour(state, 21);
  assert.equal(rosterPhase(state, mate), "sleep");
  assert.ok(candidates(state, mate).some((j) => j.reason === "roster bedtime"));
});

test("threshold preset: beds on low energy, rises at 85", () => {
  const { state, mate } = fresh();
  startColony(state);
  setNightPreset(state, mate.id, "threshold");
  atHour(state, 15);
  mate.needs.energy = 60;
  assert.equal(rosterPhase(state, mate), "day");
  mate.needs.energy = 30;
  assert.equal(rosterPhase(state, mate), "sleep");
  mate.asleep = true;
  mate.order = { kind: "sleep" };
  mate.needs.energy = 86;
  step(state, []);
  assert.equal(mate.asleep, false, "wakes at threshold, not 100");
});

test("roster save/load; junk presets cleaned, old saves dusk", () => {
  const { state, mate } = fresh();
  startColony(state);
  setNightPreset(state, mate.id, "watch");
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  if (loaded.ok) assert.equal(nightPresetOf(loaded.state, mate.id), "watch");
  const raw = JSON.parse(serializeSave(state)) as
    { state: { colony: { roster: unknown } } };
  raw.state.colony.roster = { [mate.id]: "party", 999: "watch" };
  const cleaned = parseSave(JSON.stringify(raw));
  assert.ok(cleaned.ok);
  if (cleaned.ok) assert.equal(nightPresetOf(cleaned.state, mate.id), "dusk");
});

test("alerts explain: blocked, low stock, needs, bed, fire, night", () => {
  const { state, hero, mate } = fresh();
  startColony(state);
  grow(state, hero, 2); // 4 colonists, no beds built
  addColonyTask(state, "stoke", 5); // no fire, no wood: blocked
  setStockTarget(state, "chop", "wood", 10);
  mate.needs.hunger = 12;
  atHour(state, 18); // night
  const board = colonyAlerts(state);
  const kinds = board.alerts.map((a) => a.kind);
  for (const k of ["blocked", "low-stock", "needs", "no-bed", "fire", "night"]) {
    assert.ok(kinds.includes(k as never), `alert ${k} in ${kinds}`);
  }
  const needs = board.alerts.find((a) => a.kind === "needs");
  assert.equal(needs?.who?.name, "Mara");
  assert.equal(needs?.missing, "food");
  assert.equal(board.night, true);
  assert.equal(board.speedHeld, false);
  // Deterministic and read-only: same board twice.
  assert.deepEqual(colonyAlerts(state), board);
});

test("danger: predator near locks speed, card first", () => {
  const { state, hero } = fresh();
  startColony(state);
  const wolf = makeEntity(allocateId(state), "predator", hero.x + 3, hero.y);
  state.entities.push(wolf);
  const board = colonyAlerts(state);
  assert.equal(board.danger, true);
  assert.equal(board.speedHeld, true);
  assert.equal(board.alerts[0]?.kind, "danger");
});

test("recruitment: colony cap 6, thinning arrivals, food guard", () => {
  const { state, hero } = fresh();
  startColony(state);
  assert.equal(partyCapFor(state), 6);
  grow(state, hero, 1); // 3 living
  assert.equal(arrivalFactor(state), 0.6);
  grow(state, hero, 2); // 5 living
  assert.equal(arrivalFactor(state), 0.25);
  const out = recruitmentOutlook(state);
  assert.equal(out.slots, 1);
  assert.equal(out.canRecruit, false);
  assert.match(out.reason, /stores too thin|no bed/);
  // Feed and bed them: outlook opens.
  hero.inv.fish = 30;
  for (let i = 0; i < 6; i++) {
    state.entities.push(makeEntity(allocateId(state), "bed", hero.x + i, hero.y + 5));
  }
  assert.equal(recruitmentOutlook(state).canRecruit, true);
  // Sixth joins, seventh refused at cap.
  const cand = { name: "Six", background: "fisher", traits: [], age: 30,
    stats: hero.stats };
  assert.ok(addCompanion(state, cand as never, hero.x, hero.y, "work", []));
  assert.equal(addCompanion(state, { ...cand, name: "Seven" } as never,
    hero.x, hero.y, "work", []), null);
});

test("invite guardrail: thin stores refuse in colony only", () => {
  const { state, hero } = fresh();
  startColony(state);
  state.newcomer = {
    kind: "neighbour", name: "Wren", age: 28, background: "fisher",
    traits: [], stats: hero.stats, rel: hero.rel, mood: 60,
    x: hero.x + 1, y: hero.y, arrivedStep: 0,
    leavesStep: 999999, askWaitStep: 0, counter: false,
  } as never;
  const refused = inviteNewcomer(state, []);
  assert.ok("reason" in refused && /stores/.test(refused.reason));
  hero.inv.fish = 20;
  state.entities.push(makeEntity(allocateId(state), "bed", hero.x, hero.y + 5));
  state.entities.push(makeEntity(allocateId(state), "bed", hero.x + 1, hero.y + 5));
  state.entities.push(makeEntity(allocateId(state), "bed", hero.x + 2, hero.y + 5));
  const joined = inviteNewcomer(state, []);
  assert.ok("actor" in joined, JSON.stringify(joined));
});
