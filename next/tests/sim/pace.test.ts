// Fast-forward (plan.md 17, 3b): the time scale follows the player's
// setting only in a calm world, drops at once on an alert, and never
// touches the sim itself.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ALERT_HOLD_STEPS, AUTO_PACE, cleanPace, nextPace } from "../../src/rules/pace.ts";
import { hashState } from "../../src/sim/hash.ts";
import { calm, createPace, isAlert, noteAlerts, paceScale } from "../../src/sim/pace.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function hero(state: ReturnType<typeof createState>) {
  const actor = state.actors[0];
  assert.ok(actor);
  return actor;
}

test("setting cycles 1, 2, 4, 8, auto, 1 and bad input is x1", () => {
  const seen = [] as unknown[];
  let setting = nextPace(1);
  for (let n = 0; n < 5; n++) { seen.push(setting); setting = nextPace(setting); }
  assert.deepEqual(seen, [2, 4, 8, "auto", 1]);
  assert.equal(cleanPace(3), 1);
  assert.equal(cleanPace("auto"), "auto");
  assert.equal(cleanPace(undefined), 1);
});

test("a calm world follows the setting; x1 and open menus stay at 1", () => {
  const state = createState(42);
  const pace = createPace();
  assert.equal(calm(state), true);
  assert.equal(paceScale(state, pace, false), 1);
  pace.setting = 4;
  assert.equal(paceScale(state, pace, false), 4);
  assert.equal(paceScale(state, pace, true), 1);
  pace.setting = "auto";
  assert.equal(paceScale(state, pace, false), AUTO_PACE);
});

test("hurt, hungry, ill or adrift is not calm", () => {
  const state = createState(42);
  const actor = hero(state);
  const pace = createPace();
  pace.setting = 8;
  actor.needs.hp = actor.needs.maxHp * 0.3;
  assert.equal(paceScale(state, pace, false), 1);
  actor.needs.hp = actor.needs.maxHp;
  actor.needs.thirst = 5;
  assert.equal(calm(state), false);
  actor.needs.thirst = 100;
  actor.illness = 1;
  assert.equal(calm(state), false);
  actor.illness = 0;
  assert.equal(calm(state), true);
});

test("an alert drops a fixed speed to x1 and holds the speed-up off", () => {
  const state = createState(42);
  const pace = createPace();
  pace.setting = 8;
  const event = { type: "needLow", actor: hero(state).id, need: "hunger", value: 10 } as const;
  assert.equal(isAlert(event), true);
  noteAlerts(pace, state, [event]);
  assert.equal(pace.setting, 1);
  assert.equal(pace.alertUntil, state.step + ALERT_HOLD_STEPS);
  // Auto keeps its setting but waits out the hold.
  pace.setting = "auto";
  noteAlerts(pace, state, [event]);
  assert.equal(pace.setting, "auto");
  assert.equal(paceScale(state, pace, false), 1);
  state.step += ALERT_HOLD_STEPS;
  assert.equal(paceScale(state, pace, false), AUTO_PACE);
});

test("plain events are not alerts; danger wakes and interrupts are", () => {
  assert.equal(isAlert({ type: "orderCleared", actor: 1 }), false);
  assert.equal(isAlert({ type: "woke", actor: 1, reason: "rested" }), false);
  assert.equal(isAlert({ type: "woke", actor: 1, reason: "danger" }), true);
  assert.equal(isAlert({ type: "actionInterrupted", actor: 1, action: "chop", target: null, reason: "danger", progressSteps: 0, kept: false }), true);
  assert.equal(isAlert({ type: "actionInterrupted", actor: 1, action: "chop", target: null, reason: "stopped", progressSteps: 0, kept: false }), false);
});

test("sleep keeps its own x8 whatever the setting", () => {
  const state = createState(42);
  const actor = hero(state);
  actor.needs.energy = 40;
  step(state, [{ kind: "sleep", actor: actor.id }]);
  const pace = createPace();
  assert.equal(paceScale(state, pace, false), 8);
  pace.setting = 2;
  assert.equal(paceScale(state, pace, true), 8);
});

test("the pace never changes the sim: nothing is hashed or saved", () => {
  const a = createState(7);
  const b = createState(7);
  const pace = createPace();
  pace.setting = 8;
  for (let n = 0; n < 200; n++) { paceScale(a, pace, false); step(a, []); step(b, []); }
  assert.equal(hashState(a), hashState(b));
});
