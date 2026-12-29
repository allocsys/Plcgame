// Colony C-5 sim: night defence (walls/gate/watch/alarm/noise),
// dark attacks the household, nudge/discovery/landmark host.
// Direct mode unchanged. No UI.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { wallKey } from "../../src/rules/terrain.ts";
import { landmarkAt } from "../../src/render/false-landmark.ts";
import {
  alarmOn, closeGate, colonyDefenceView, colonyNoise, defenceJob,
  defenceShare, noiseOfAct, perimeterShut, raiseAlarm, startColony,
} from "../../src/sim/colony.ts";
import { colonyAlerts, setNightPreset } from "../../src/sim/colony-night.ts";
import { DARK_GRACE_STEPS, DARK_SHARE, updateDark } from "../../src/sim/dark.ts";
import { applyDiscover, applyDiscoveryLines } from "../../src/sim/discovery.ts";
import { applyNudge } from "../../src/sim/nudge.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { allocateId, createState, makeActor, makeEntity } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

const atHour = (state: SimState, h: number, day = 3): void => {
  state.step = day * STEPS_PER_DAY + Math.floor(h * STEPS_PER_OLD_TICK);
};
function fresh(hostIsMate = false) {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  const mate = makeActor(allocateId(state), null, "companion",
    hero.x + 1, hero.y, 1.9, "Mara");
  mate.stance = "work";
  state.actors.push(mate);
  state.newPlay = true;
  startColony(state, hostIsMate ? mate.id : hero.id);
  return { state, hero, mate, host: hostIsMate ? mate : hero };
}
const act = (a: ActorState, actionId: string): void => {
  a.action = { actionId, targetId: null, item: null,
    progressSteps: 0, totalSteps: 100, keepProgress: true };
};
function gateAt(state: SimState, x: number, y: number, open = true) {
  const gate = makeEntity(allocateId(state), "gate", x, y);
  gate.open = open;
  state.entities.push(gate);
  if (!open) (state.world.walls ??= {})[wallKey(Math.floor(x), Math.floor(y))] = "gate";
  return gate;
}

test("direct mode: defence inert, no noise/gate/alarm", () => {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  act(hero, "chop");
  const gate = gateAt(state, hero.x + 2, hero.y);
  atHour(state, 17);
  assert.equal(colonyNoise(state).total, 0);
  assert.equal(defenceJob(state, hero), null);
  assert.equal(closeGate(state, gate.id, hero), false);
  assert.equal(raiseAlarm(state, [], "test"), false);
  assert.equal(defenceShare(state), 1);
  assert.deepEqual(colonyAlerts(state).alerts, []);
  assert.equal(colonyDefenceView(state).colony, false);
});

test("noise: work/craft/fire sources, quiet acts, alert explains", () => {
  const { state, hero, mate } = fresh();
  act(hero, "chop"); // work 3
  act(mate, "make"); // craft 3
  const fire = makeEntity(allocateId(state), "campfire", hero.x, hero.y);
  fire.lit = true;
  state.entities.push(fire); // fire 1
  atHour(state, 15); // dusk
  const noise = colonyNoise(state);
  assert.equal(noise.total, 7);
  assert.equal(noise.level, "loud");
  assert.deepEqual(noise.sources.map((s) => s.kind).sort(),
    ["craft", "fire", "work"]);
  assert.ok(noise.threatShare > 1.8);
  assert.equal(noiseOfAct("forage"), 0);
  assert.equal(noiseOfAct("fish"), 0);
  assert.equal(noiseOfAct("forge"), 4);
  const card = colonyAlerts(state).alerts.find((a) => a.kind === "noise");
  assert.ok(card && /loud/.test(card.message) && card.missing === "quiet");
  act(hero, "forage"); act(mate, "fish");
  assert.equal(colonyNoise(state).level, "quiet");
});

test("gate: watch shuts it at night, anyone awake at dawn", () => {
  const { state, hero, mate } = fresh();
  setNightPreset(state, mate.id, "watch");
  const gate = gateAt(state, mate.x + 3, mate.y);
  atHour(state, 17); // night, watch phase
  assert.equal(defenceJob(state, mate)?.reason, "shut the gate");
  mate.x = gate.x + 1; mate.y = gate.y;
  step(state, []);
  assert.equal(gate.open, false);
  assert.equal(state.world.walls?.[wallKey(Math.floor(gate.x), Math.floor(gate.y))], "gate");
  // Dawn: a dusk-preset colonist by an open gate shuts it.
  gate.open = true;
  delete state.world.walls?.[wallKey(Math.floor(gate.x), Math.floor(gate.y))];
  hero.x = gate.x + 1; hero.y = gate.y;
  atHour(state, 1, 4);
  step(state, []);
  assert.equal(gate.open, false);
});

test("alarm wakes threshold sleepers, dusk sleepers keep sleeping", () => {
  const { state, hero, mate } = fresh();
  setNightPreset(state, mate.id, "threshold");
  hero.asleep = true; mate.asleep = true;
  atHour(state, 18);
  assert.equal(raiseAlarm(state, [], "a predator is close"), true);
  assert.equal(mate.asleep, false);
  assert.equal(hero.asleep, true);
  assert.equal(alarmOn(state), true);
  assert.ok(colonyAlerts(state).alerts.some((a) => a.kind === "alarm"));
});

test("perimeter + watch deter, noise draws: defenceShare", () => {
  const { state, hero, mate } = fresh();
  setNightPreset(state, mate.id, "watch");
  atHour(state, 17);
  for (let i = 0; i < 4; i++) {
    state.entities.push(makeEntity(allocateId(state), "wall", hero.x + i, hero.y + 4));
  }
  const gate = gateAt(state, hero.x, hero.y + 4, false);
  act(hero, "chop");
  assert.equal(perimeterShut(state), true);
  const shut = defenceShare(state);
  assert.ok(Math.abs(shut - colonyNoise(state).threatShare * 0.55 * 0.7) < 1e-9);
  gate.open = true;
  assert.equal(perimeterShut(state), false);
  assert.ok(defenceShare(state) > shut);
  assert.ok(colonyAlerts(state).alerts.some((a) => a.kind === "gate"));
  const view = colonyDefenceView(state);
  assert.equal(view.walls, 4);
  assert.equal(view.watchers[0]?.name, "Mara");
});

test("watch faces a predator and the alarm rises", () => {
  const { state, hero, mate } = fresh();
  setNightPreset(state, mate.id, "watch");
  const third = makeActor(allocateId(state), null, "companion",
    hero.x, hero.y + 1, 1.9, "Pell");
  third.stance = "work";
  state.actors.push(third);
  setNightPreset(state, third.id, "threshold");
  third.asleep = true;
  atHour(state, 17);
  const wolf = makeEntity(allocateId(state), "predator", mate.x + 5, mate.y);
  wolf.animalMode = "stalk";
  state.entities.push(wolf);
  assert.equal(defenceJob(state, mate)?.reason, "on watch, facing the beast");
  step(state, []);
  assert.equal(alarmOn(state), true);
  assert.equal(third.asleep, false, "threshold sleeper woken by alarm");
});

test("dark attacks the household in turn; watch halves the tear", () => {
  const { state, hero, mate } = fresh();
  const watcher = makeActor(allocateId(state), null, "companion",
    hero.x, hero.y, 1.9, "Wren");
  watcher.stance = "work";
  state.actors.push(watcher);
  setNightPreset(state, watcher.id, "watch");
  const fire = makeEntity(allocateId(state), "campfire", watcher.x, watcher.y);
  fire.lit = true;
  state.entities.push(fire);
  hero.x += 20; mate.x += 22; // out of the light
  atHour(state, 18);
  // E-1: shared cadence, per-person grace (darkSinceStep).
  hero.darkSinceStep = state.step - DARK_GRACE_STEPS;
  mate.darkSinceStep = state.step - DARK_GRACE_STEPS;
  state.darkSteps = DARK_GRACE_STEPS; // next update is a tear step
  updateDark(state, []);
  const half = hero.needs.maxHp * DARK_SHARE * 0.5;
  assert.ok(Math.abs(hero.needs.hp - (hero.needs.maxHp - half)) < 0.01,
    `hero hp ${hero.needs.hp}`);
  assert.equal(mate.needs.hp, mate.needs.maxHp);
  state.darkSteps = 2 * DARK_GRACE_STEPS;
  updateDark(state, []);
  assert.ok(mate.needs.hp < mate.needs.maxHp, "second exposed torn next");
  assert.equal(watcher.needs.hp, watcher.needs.maxHp, "watcher in the light");
});

test("nudge, discovery and false landmark key to the host", () => {
  const { state, hero, mate } = fresh(true);
  mate.needs.energy = 50;
  assert.match(applyNudge(state, hero, { kind: "nudge", actor: hero.id, nudge: "sleep" }, []) ?? "",
    /only the host or a carrier/);
  assert.equal(applyNudge(state, mate, { kind: "nudge", actor: mate.id, nudge: "sleep" }, []), null);
  assert.ok(mate.mind.pending, "host took the thought");
  applyDiscoveryLines(state, { open: "host line" });
  assert.equal(mate.mind.discovery.lines.open, "host line");
  assert.equal(hero.mind.discovery.lines.open, undefined);
  assert.match(applyDiscover(state, hero, "soften", []) ?? "",
    /only the host can be approached/);
  assert.match(applyDiscover(state, mate, "soften", []) ?? "",
    /not waiting/);
  hero.x += 10; hero.facing = 0; mate.facing = 0;
  state.daimon = { hold: 50,
    slip: { kind: "landmark", start: 0, until: 9999, ring: 0, turn: 1 } };
  const at = landmarkAt(state);
  assert.ok(at && Math.hypot(at.x - mate.x, at.y - mate.y) < 4,
    "landmark anchors to host, not actors[0]");
});

test("defence save/load; junk cleaned, old saves direct", () => {
  const { state } = fresh();
  raiseAlarm(state, [], "test");
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  if (loaded.ok) assert.ok(loaded.state.colony?.defence);
  const raw = JSON.parse(serializeSave(state)) as
    { state: { colony: { defence: unknown } } };
  raw.state.colony.defence = { alarmUntilStep: "soon", darkHits: -1 };
  const cleaned = parseSave(JSON.stringify(raw));
  assert.ok(cleaned.ok);
  if (cleaned.ok) assert.equal(cleaned.state.colony?.defence, undefined);
  const direct = parseSave(serializeSave(createState(3)));
  assert.ok(direct.ok);
  if (direct.ok) assert.equal(direct.state.colony, undefined);
});
