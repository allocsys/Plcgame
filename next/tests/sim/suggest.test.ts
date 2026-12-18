// P3 leftovers: party-sheet work orders reach the host as a suggest
// nudge in a real game. He may tell the crew (after a lag) or not.
import assert from "node:assert/strict";
import { test } from "node:test";
import { toNudge } from "../../src/app/nudge-input.ts";
import type { Command } from "../../src/sim/commands.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

const HOST = 1;

function party(): { state: SimState; hero: ActorState; mate: ActorState } {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  step(state, [{ kind: "recruit", actor: hero.id, candidate: 0 }]);
  return { state, hero, mate: state.actors[1] as ActorState };
}

test("toNudge: delegate and delegateAll become suggestions only in a real game", () => {
  const one: Command = { kind: "delegate", actor: 2, action: "chop" };
  assert.deepEqual(toNudge(one, HOST, true),
    { kind: "nudge", actor: HOST, nudge: "suggest", who: 2, action: "chop" });
  assert.equal(toNudge(one, HOST, false), one, "heroAuto off: unchanged");
  const queued: Command = { kind: "delegate", actor: 2, action: "fish", queue: true };
  assert.deepEqual(toNudge(queued, HOST, true),
    { kind: "nudge", actor: HOST, nudge: "suggest", who: 2, action: "fish", queue: true });
  const together: Command = { kind: "delegate", actor: 2, action: "chop", together: true };
  assert.equal(toNudge(together, HOST, true), together, "together stays direct");
  assert.deepEqual(toNudge({ kind: "delegateAll", actor: HOST, action: "forage" }, HOST, true),
    { kind: "nudge", actor: HOST, nudge: "suggest", action: "forage" });
});

test("a suggestion is rejected for a missing action or a non-companion", () => {
  const { state, hero } = party();
  const events = step(state, [{ kind: "nudge", actor: hero.id, nudge: "suggest", who: 999, action: "chop" }]);
  assert.ok(events.some((e) => e.type === "commandRejected"), "unknown companion");
  const none = step(state, [{ kind: "nudge", actor: hero.id, nudge: "suggest", who: hero.id, action: "chop" }]);
  assert.ok(none.some((e) => e.type === "commandRejected"), "the host is not a companion");
  assert.equal(hero.mind.pending, null);
});

test("an accepted suggestion becomes the hero's order to the companion", () => {
  let landed = 0;
  let asked = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const state = createState(seed);
    const hero = state.actors[0] as ActorState;
    step(state, [{ kind: "recruit", actor: hero.id, candidate: 0 }]);
    const mate = state.actors[1];
    if (!mate) continue;
    asked += 1;
    step(state, [{ kind: "nudge", actor: hero.id, nudge: "suggest", who: mate.id, action: "chop" }]);
    if (hero.mind.pending?.kind !== "suggest") continue;
    assert.ok(hero.mind.strain > 0, "the thought costs him");
    for (let n = 0; n < 400; n++) step(state, []);
    if (mate.task !== null || mate.action !== null || mate.queue.length > 0 || mate.order !== null) landed += 1;
  }
  assert.ok(asked > 0);
  assert.ok(landed > 0, "at least one host passes the suggestion on");
});
