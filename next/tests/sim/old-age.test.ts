// Old age (PACE-AGE): a host is worn out after a seeded span of play days.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanEchoBank, startEchoBank } from "../../src/rules/echo-bank.ts";
import {
  LIFESPAN_DAYS_MAX, LIFESPAN_DAYS_MIN, lifespanDays, lifespanSteps, wornOut,
} from "../../src/rules/old-age.ts";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { updateEchoBank } from "../../src/sim/echo-bank.ts";
import { updateOldAge } from "../../src/sim/old-age.ts";
import type { ActorState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

test("the span is 20 to 30 play days, seeded by world and host", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const days = lifespanDays(seed, 1);
    assert.ok(days >= LIFESPAN_DAYS_MIN && days <= LIFESPAN_DAYS_MAX);
    assert.equal(days, lifespanDays(seed, 1));
    assert.equal(lifespanSteps(seed, 1), days * STEPS_PER_DAY);
  }
  const spread = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((id) => lifespanDays(9, id)));
  assert.ok(spread.size > 1, "hosts differ");
});

test("worn out only once counted and past the span", () => {
  const span = lifespanSteps(5, 1);
  assert.equal(wornOut(5, 1, -1, span * 3), false, "never counted");
  assert.equal(wornOut(5, 1, 100, 100 + span - 1), false);
  assert.equal(wornOut(5, 1, 100, 100 + span), true);
});

test("the echo bank keeps the host's start step, old saves default to none", () => {
  assert.equal(startEchoBank().since, -1);
  assert.equal(cleanEchoBank({ host: 2 }).since, -1);
  assert.equal(cleanEchoBank({ host: 2, since: 900.8 }).since, 900);
});

function ripe(seed = 7) {
  const state = createState(seed);
  const host = state.actors[0] as ActorState;
  state.step = STEPS_PER_OLD_TICK * 10;
  updateEchoBank(state); // counts him as host
  assert.equal(state.parasite.echo.host, host.id);
  assert.equal(state.parasite.echo.since, state.step);
  return { state, host };
}

test("a fed host is struck down at his span, through the normal death road", () => {
  const { state, host } = ripe();
  const span = lifespanSteps(state.seed, host.id);
  const since = state.parasite.echo.since;
  const events: Parameters<typeof updateOldAge>[1] = [];
  state.step = since + span - STEPS_PER_OLD_TICK; // an hour mark, one hour early
  updateOldAge(state, events);
  assert.equal(host.deathCause, "", "not before the span");
  state.step = since + span; // since is an hour mark, so this is one too
  updateOldAge(state, events);
  assert.equal(host.deathCause, "age");
  const after = step(state, []);
  assert.equal(host.dead, true);
  assert.ok(after.some((e) => e.type === "actorDied" && e.cause === "age"));
});

test("nothing happens while the voice is adrift or the host is dead", () => {
  const { state, host } = ripe();
  state.step = state.parasite.echo.since + lifespanSteps(state.seed, host.id);
  state.step -= state.step % STEPS_PER_OLD_TICK;
  state.parasite.adrift = { sinceStep: state.step };
  const events: Parameters<typeof updateOldAge>[1] = [];
  updateOldAge(state, events);
  assert.equal(events.length, 0);
  assert.equal(host.deathCause, "");
});
