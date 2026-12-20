// The dog as a host (P7f-3, plan.md 8c): a tamed dog takes the thread
// like a companion, a carrier dog runs errands and points at what he
// finds, and if the host falls with the dog holding the thread the
// voice rides in him as a lifeboat with a longer window.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ADRIFT_WINDOW_STEPS } from "../../src/rules/adrift.ts";
import {
  DOG_ERRAND_COOLDOWN_STEPS, DOG_ERRAND_FOCUS, DOG_LIFEBOAT_STEPS, DOG_MIN_LEVEL, cleanDogThread,
  dogInfectChance, startDogThread,
} from "../../src/rules/dog-host.ts";
import { EXPOSURE_NEEDED, INCUBATION_HOURS } from "../../src/rules/infection.ts";
import { cleanParasite } from "../../src/rules/parasite.ts";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { adriftStepsLeft, leapCandidates } from "../../src/sim/adrift.ts";
import type { Command } from "../../src/sim/commands.ts";
import { applyDogErrand, dogHolds } from "../../src/sim/dog-host.ts";
import { makeEntity } from "../../src/sim/entity-state.ts";
import { hashState } from "../../src/sim/hash.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { allocateId, createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function run(state: SimState, steps: number, commands: Command[] = []) {
  const events = [...step(state, commands)];
  for (let n = 1; n < steps; n++) events.push(...step(state, []));
  return events;
}
const hour = (n: number): number => n * STEPS_PER_OLD_TICK;

// A host with a tamed dog at his side, level 3 (the gate), full focus.
function dogWorld(seed = 7): { state: SimState; host: ActorState } {
  const state = createState(seed);
  const host = state.actors[0] as ActorState;
  host.needs.hunger = 100;
  host.needs.thirst = 100;
  host.needs.warmth = 100;
  host.needs.energy = 100;
  state.dog.state = "tamed";
  state.dog.hp = Math.max(state.dog.hp, 10);
  state.dog.trust = 80;
  state.dog.name = "Scout";
  state.entities = state.entities.filter((e) => e.kind !== "dog");
  state.entities.push(makeEntity(allocateId(state), "dog", host.x + 1, host.y, ""));
  state.parasite.level = DOG_MIN_LEVEL;
  return { state, host };
}
const dogOf = (state: SimState) => state.entities.find((e) => e.kind === "dog") as NonNullable<ReturnType<SimState["entities"]["find"]>>;
const makeCarrier = (state: SimState): void => {
  const inf = state.parasite.dog.inf;
  inf.stage = "carrier";
  inf.sinceStep = 0;
};

test("rules: the dog's chance rises with level and clamps; junk saves fall back", () => {
  assert.ok(dogInfectChance(DOG_MIN_LEVEL + 3) > dogInfectChance(DOG_MIN_LEVEL));
  assert.ok(dogInfectChance(99) <= 1);
  assert.equal(dogInfectChance(Number.NaN) >= 0, true);
  assert.deepEqual(cleanDogThread("junk", true), startDogThread());
  // He holds the voice only while it is adrift and he is a carrier.
  const carrier = { inf: { stage: "carrier", sinceStep: 5, exposure: 0 }, inside: true, errand: null, last: null };
  assert.equal(cleanDogThread(carrier, true).inside, true);
  assert.equal(cleanDogThread(carrier, false).inside, false, "not adrift: not inside");
  assert.equal(cleanDogThread({ ...carrier, inf: { stage: "seeded", sinceStep: 5, exposure: 0 } }, true).inside, false);
});

test("under the gate level the thread never touches the dog", () => {
  const { state } = dogWorld(11);
  state.parasite.level = DOG_MIN_LEVEL - 1;
  run(state, hour(6));
  assert.equal(state.parasite.dog.inf.stage, "none");
  assert.equal(state.parasite.dog.inf.exposure, 0);
});

test("a tamed dog beside the host is seeded, then matures into a carrier", () => {
  const { state } = dogWorld(11);
  let seeded = false;
  for (let h = 0; h < 80 && !seeded; h++) {
    if (state.parasite.dog.inf.stage === "none") state.parasite.dog.inf.exposure = EXPOSURE_NEEDED;
    run(state, hour(1));
    seeded = state.parasite.dog.inf.stage !== "none";
  }
  assert.ok(seeded, "the roll lands within a few tries");
  run(state, hour(INCUBATION_HOURS + 1));
  assert.equal(state.parasite.dog.inf.stage, "carrier");
  assert.ok(dogHolds(state), "a carrier dog holds the thread");
});

test("errands are refused for a plain dog, too far, no focus, or while resting", () => {
  const { state } = dogWorld();
  const events: never[] = [];
  const dog = dogOf(state);
  assert.match(applyDogErrand(state, { x: dog.x, y: dog.y }, events) ?? "", /does not hear/);
  makeCarrier(state);
  assert.match(applyDogErrand(state, {}, events) ?? "", /place or a thing/);
  assert.match(applyDogErrand(state, { x: dog.x + 200, y: dog.y }, events) ?? "", /too far/);
  state.parasite.focus = 0;
  assert.match(applyDogErrand(state, { x: dog.x, y: dog.y }, events) ?? "", /focus/);
  state.parasite.focus = 100;
  assert.equal(applyDogErrand(state, { x: dog.x, y: dog.y }, events), null);
  assert.match(applyDogErrand(state, { x: dog.x, y: dog.y }, events) ?? "", /already away/);
  state.parasite.dog.errand = null;
  assert.match(applyDogErrand(state, { x: dog.x, y: dog.y }, events) ?? "", /rest/);
  state.step += DOG_ERRAND_COOLDOWN_STEPS;
  assert.equal(applyDogErrand(state, { x: dog.x, y: dog.y }, events), null, "rested");
});

test("an errand costs focus, ends, and the host reads what the dog points at as his own find", () => {
  const { state, host } = dogWorld();
  makeCarrier(state);
  const dog = dogOf(state);
  const tree = makeEntity(allocateId(state), "tree", dog.x + 0.5, dog.y, "");
  state.entities.push(tree);
  state.parasite.focus = 100;
  const xp = state.parasite.xp;
  run(state, 1, [{ kind: "dogErrand", x: dog.x, y: dog.y }]);
  assert.equal(state.parasite.focus < 100, true);
  assert.ok(100 - state.parasite.focus <= DOG_ERRAND_FOCUS + 1, "only the errand's focus is spent");
  run(state, 10);
  assert.equal(state.parasite.dog.errand, null, "he arrived and stopped");
  assert.ok(state.parasite.xp > xp, "the voice earned a little xp");
  const pending = host.mind.pending;
  assert.ok(pending && pending.kind === "do", "the host is turned toward it");
  assert.equal(pending.act.t === "do" ? pending.act.target : -1, tree.id);
});

test("a dog the voice cannot hear rejects the command through step", () => {
  const { state } = dogWorld();
  const events = run(state, 1, [{ kind: "dogErrand", x: 1, y: 1 }]);
  assert.ok(events.some((e) => e.type === "commandRejected" && e.commandKind === "dogErrand"));
});

test("the host falls with the dog holding the thread: a lifeboat with a longer window", () => {
  const { state, host } = dogWorld(7);
  run(state, 1, [
    { kind: "recruit", actor: host.id, candidate: 0 },
    { kind: "recruit", actor: host.id, candidate: 1 },
  ]);
  const crew = state.actors.slice(1);
  assert.equal(crew.length, 2);
  makeCarrier(state);
  host.needs.hp = 0.001;
  host.needs.thirst = 0;
  run(state, 200);
  assert.equal(host.dead, true);
  const adrift = state.parasite.adrift;
  assert.ok(adrift, "adrift");
  assert.equal(state.parasite.dog.inside, true, "the voice rides in the dog");
  assert.ok(ADRIFT_WINDOW_STEPS < DOG_LIFEBOAT_STEPS);
  // Past the ordinary window the run is still on.
  adrift.sinceStep = state.step - ADRIFT_WINDOW_STEPS - 5;
  run(state, 3);
  assert.equal(state.escape.over, false, "the dog's window is longer");
  assert.ok((adriftStepsLeft(state) ?? 0) > 0);
  // The lifeboat window does end.
  adrift.sinceStep = state.step - DOG_LIFEBOAT_STEPS;
  run(state, 2);
  assert.equal(state.escape.over, false, "nothing ends");
  assert.ok(state.parasite.adrift?.dormant, "the voice goes dormant");
  assert.equal(state.parasite.dog.inside, false, "and leaves the dog");
});

test("a leap from the dog reaches from where he stands and ends the lifeboat", () => {
  const { state, host } = dogWorld(7);
  run(state, 1, [{ kind: "recruit", actor: host.id, candidate: 0 }]);
  makeCarrier(state);
  host.needs.hp = 0.001;
  host.needs.thirst = 0;
  run(state, 200);
  assert.equal(state.parasite.dog.inside, true);
  const mate = state.actors.find((a) => !a.dead && a.id !== host.id) as ActorState;
  const dog = dogOf(state);
  dog.x = mate.x + 0.5;
  dog.y = mate.y;
  assert.ok(leapCandidates(state).some((c) => c.actor.id === mate.id), "in reach of the dog");
  const hosts = state.parasite.hosts;
  for (let n = 0; n < 30 && state.parasite.adrift; n++) run(state, 1, [{ kind: "leap", target: mate.id }]);
  assert.equal(state.parasite.adrift, null, "a leap eventually lands");
  assert.equal(state.parasite.dog.inside, false);
  assert.equal(state.parasite.hosts, hosts + 1);
});

test("losing the dog with the voice inside sets it drifting with a fresh window", () => {
  const { state, host } = dogWorld(7);
  run(state, 1, [{ kind: "recruit", actor: host.id, candidate: 0 }]);
  makeCarrier(state);
  host.needs.hp = 0.001;
  host.needs.thirst = 0;
  run(state, 200);
  assert.equal(state.parasite.dog.inside, true);
  state.dog.hp = 0;
  run(state, 2);
  assert.equal(state.parasite.dog.inside, false);
  assert.equal(state.parasite.dog.inf.stage, "none");
  assert.ok(state.parasite.adrift, "still adrift, looking for a head");
});

test("the dog thread survives a save and is part of the state hash", () => {
  const { state } = dogWorld();
  makeCarrier(state);
  state.parasite.dog.last = 40;
  const clean = cleanParasite(JSON.parse(JSON.stringify(state.parasite)));
  assert.deepEqual(clean.dog, state.parasite.dog);
  const before = hashState(state);
  state.parasite.dog.last = 41;
  assert.notEqual(hashState(state), before);
  assert.deepEqual(cleanParasite({}).dog, startDogThread(), "old saves backfill");
});
