// E-1 validate mechanics: contradictions, dead ends, silent
// failures and edges found auditing colony mechanics against
// intent (plan.md §20). Each test names the failure it pins.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { weatherCodeAtStep } from "../../src/rules/weather.ts";
import {
  addColonyTask, cleanColony, colonyRows, pinColonyOrder,
  pullColonyJob, raiseAlarm, setStockTarget, startColony, stockOf,
} from "../../src/sim/colony.ts";
import {
  colonyAlerts, colonyDanger, partyFoodOf, recruitmentOutlook,
} from "../../src/sim/colony-night.ts";
import { DARK_GRACE_STEPS, updateDark } from "../../src/sim/dark.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { allocateId, createState, makeActor, makeEntity } from "../../src/sim/state.ts";

function fresh() {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  const mate = makeActor(allocateId(state), null, "companion",
    hero.x + 1, hero.y, 1.9, "Mara");
  mate.stance = "work";
  state.actors.push(mate);
  startColony(state);
  return { state, hero, mate };
}
const atHour = (state: SimState, h: number, day = 3): void => {
  state.step = day * STEPS_PER_DAY + Math.floor(h * STEPS_PER_OLD_TICK);
};
function storageWith(state: SimState, item: string, count: number) {
  const pit = makeEntity(allocateId(state), "storage", 0, 0);
  pit.stored = [{ item, count, stockedStep: 0, storedStep: 0 }];
  state.entities.push(pit);
  return pit;
}

test("stock counts storage: stashed goods meet the target, feed recruitment", () => {
  const { state } = fresh();
  setStockTarget(state, "chop", "wood", 2);
  storageWith(state, "wood", 5);
  assert.equal(stockOf(state, "wood"), 5);
  assert.equal(colonyRows(state)[0]?.glyph, "✓");
  storageWith(state, "dried", 20);
  assert.ok(partyFoodOf(state) >= 20);
  assert.equal(recruitmentOutlook(state).reason.includes("stores too thin"),
    false, "stored food is stores");
});

test("why-not: pinned to the dead, everyone asleep, current refusal", () => {
  const { state, hero, mate } = fresh();
  pinColonyOrder(state, mate.id, "chop");
  mate.dead = true;
  assert.match(colonyRows(state)[0]?.reason ?? "", /Mara, who is gone/);
  mate.dead = false;
  hero.asleep = mate.asleep = true;
  assert.equal(colonyRows(state)[0]?.reason, "Mara is asleep");
  assert.equal(pullColonyJob(state, mate), null, "asleep never pulls");
  hero.asleep = mate.asleep = false;
  mate.mood = 10;
  assert.match(colonyRows(state)[0]?.reason ?? "", /Mara: too low/);
});

test("why-not: night and fed-fire rows say they are standing by", () => {
  const { state } = fresh();
  addColonyTask(state, "chop", 5);
  addColonyTask(state, "stoke", 9);
  const fire = makeEntity(allocateId(state), "campfire", 0, 0);
  fire.lit = true;
  fire.fuelSteps = 99999;
  state.entities.push(fire);
  atHour(state, 18);
  const rows = colonyRows(state);
  assert.equal(rows.find((r) => r.act === "chop")?.reason, "waits for dawn");
  assert.equal(rows.find((r) => r.act === "stoke")?.reason, "the fire is fed");
  assert.ok(rows.every((r) => r.glyph === "…"), "standby is not blocked");
});

test("refusals: one per person, capped, not a growing log", () => {
  const { state, mate } = fresh();
  const row = addColonyTask(state, "chop", 5);
  mate.mood = 10;
  for (let i = 0; i < 5; i++) {
    state.step += 601;
    pullColonyJob(state, mate);
  }
  assert.equal(row.refusals.length, 1);
});

test("save cleaning: junk cap, duplicate ids, dead claims dropped", () => {
  const { state, hero, mate } = fresh();
  const junk = cleanColony({
    enabled: true, cap: 99, hostId: hero.id, nextTaskId: 2,
    targets: { wood: -2, fish: 3 },
    tasks: [
      { id: 5, act: "chop", priority: 1, claimedBy: 999, pinnedTo: 999,
        stockItem: "wood", stockTarget: -3, refusals: [{ x: 1 }] },
      { id: 5, act: "fish", priority: 2, claimedBy: null, refusals: [] },
    ],
  }, hero.id, [hero.id, mate.id]);
  assert.ok(junk);
  assert.equal(junk.cap, 6);
  // Targets rebuild from rows: the saved fish target has no
  // stock row, and the wood row's target was junk (validate-2).
  assert.deepEqual(junk.targets, {});
  assert.equal(new Set(junk.tasks.map((t) => t.id)).size, 2);
  assert.ok(junk.nextTaskId > Math.max(...junk.tasks.map((t) => t.id)));
  assert.equal(junk.tasks[0]?.claimedBy, null);
  assert.equal(junk.tasks[0]?.pinnedTo, undefined);
  assert.equal(junk.tasks[0]?.stockTarget, undefined);
  assert.deepEqual(junk.tasks[0]?.refusals, []);
});

test("danger: storm overhead holds speed, card says storm", () => {
  const { state } = fresh();
  let step = 0;
  while (!["storm", "thunder"].includes(weatherCodeAtStep(state.seed, step))) {
    step += STEPS_PER_DAY;
    assert.ok(step < STEPS_PER_DAY * 365, "a storm day exists");
  }
  state.step = step;
  assert.equal(colonyDanger(state), true);
  const board = colonyAlerts(state);
  assert.equal(board.speedHeld, true);
  assert.match(board.alerts[0]?.message ?? "", /storm is overhead/);
});

test("fire alert: two dying fires do not sum to a fed fire", () => {
  const { state } = fresh();
  atHour(state, 13); // before dusk, inside the warn window
  for (let i = 0; i < 2; i++) {
    const fire = makeEntity(allocateId(state), "campfire", i, 0);
    fire.lit = true;
    fire.fuelSteps = 4000; // each alone < one night; summed > night
    state.entities.push(fire);
  }
  const card = colonyAlerts(state).alerts.find((a) => a.kind === "fire");
  assert.ok(card, "fire will not last the night");
});

test("alarm with no threshold sleeper says nobody woke", () => {
  const { state, hero, mate } = fresh();
  hero.asleep = mate.asleep = true; // both dusk preset
  const events: { type: string; text?: string }[] = [];
  assert.equal(raiseAlarm(state, events as never, "test"), false);
  assert.match(events[0]?.text ?? "", /No early riser to wake/);
  const card = colonyAlerts(state).alerts.find((a) => a.kind === "alarm");
  assert.match(card?.message ?? "", /nobody woke/);
});

test("dark: a late joiner gets their own grace and warning", () => {
  const { state, hero, mate } = fresh();
  hero.x += 30; mate.x += 32; // out of any light
  atHour(state, 18);
  hero.darkSinceStep = state.step - DARK_GRACE_STEPS; // due a tear
  state.darkSteps = DARK_GRACE_STEPS; // shared cadence: tear step
  const events: { type: string; text?: string }[] = [];
  updateDark(state, events as never);
  assert.ok(hero.needs.hp < hero.needs.maxHp, "long-exposed torn");
  assert.equal(mate.needs.hp, mate.needs.maxHp,
    "late joiner warned, not torn on step one");
  assert.ok(events.some((e) => /close to Mara/.test(e.text ?? "")));
});
