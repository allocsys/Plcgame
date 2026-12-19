// P3 input flip: hero taps become nudges only in a real game, and Stop
// doubles as Hush.
import assert from "node:assert/strict";
import { test } from "node:test";
import { toNudge } from "../../src/app/nudge-input.ts";
import type { Command } from "../../src/sim/commands.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

const HOST = 1;

test("toNudge: a real game turns hero taps into nudges", () => {
  assert.deepEqual(toNudge({ kind: "moveTo", actor: HOST, x: 3, y: 4 }, HOST, true),
    { kind: "nudge", actor: HOST, nudge: "go", x: 3, y: 4 });
  assert.deepEqual(toNudge({ kind: "interact", actor: HOST, target: 9 }, HOST, true),
    { kind: "nudge", actor: HOST, nudge: "do", target: 9 });
  assert.deepEqual(toNudge({ kind: "interact", actor: HOST, target: 9, action: "chop" }, HOST, true),
    { kind: "nudge", actor: HOST, nudge: "do", target: 9, action: "chop" });
  assert.deepEqual(toNudge({ kind: "craft", actor: HOST, recipe: "bow" }, HOST, true),
    { kind: "nudge", actor: HOST, nudge: "make", recipe: "bow" });
  assert.deepEqual(toNudge({ kind: "use", actor: HOST, item: "berries" }, HOST, true),
    { kind: "nudge", actor: HOST, nudge: "use", item: "berries" });
});

test("toNudge: tests, scenarios and other actors keep direct commands", () => {
  const move: Command = { kind: "moveTo", actor: HOST, x: 3, y: 4 };
  assert.equal(toNudge(move, HOST, false), move, "heroAuto off: unchanged");
  const other: Command = { kind: "moveTo", actor: 2, x: 3, y: 4 };
  assert.equal(toNudge(other, HOST, true), other, "a companion is not the host");
  for (const keep of [
    { kind: "stop", actor: HOST },
    { kind: "doAction", actor: HOST, action: "fill", target: 5 },
  ] as Command[]) assert.equal(toNudge(keep, HOST, true), keep, `${keep.kind} stays direct`);
});

test("toNudge: the Sleep tap becomes a sleep nudge", () => {
  assert.deepEqual(toNudge({ kind: "sleep", actor: HOST }, HOST, true),
    { kind: "nudge", actor: HOST, nudge: "sleep" });
});

test("a sleep thought: refused when rested by day, taken when tired", () => {
  const rested = createState(7);
  const a = rested.actors[0];
  if (!a) throw new Error("no hero");
  a.needs.energy = 95;
  rested.step = 100; // morning
  step(rested, [{ kind: "nudge", actor: a.id, nudge: "sleep" }]);
  assert.equal(a.mind.pending, null);
  assert.equal(a.mind.strain, 0);

  const tired = createState(7);
  const b = tired.actors[0];
  if (!b) throw new Error("no hero");
  b.needs.energy = 40;
  step(tired, [{ kind: "nudge", actor: b.id, nudge: "sleep" }]);
  assert.equal(b.mind.pending?.kind, "sleep");
  assert.ok(b.mind.strain > 0 && b.mind.strain < 2);
  for (let n = 0; n < 200 && !b.asleep; n++) step(tired, []);
  assert.ok(b.asleep, "he lies down once the lag has passed");
});

test("Stop drops a pending thought", () => {
  const state = createState(7);
  const hero = state.actors[0];
  if (!hero) throw new Error("no hero");
  hero.mind.pending = {
    kind: "go", act: { t: "go", x: 5, y: 5 },
    due: state.step + 500, waitIdle: false, until: state.step + 5000,
  };
  step(state, [{ kind: "stop", actor: hero.id }]);
  assert.equal(hero.mind.pending, null);
});

// Plan 14.6: Wake is always accepted and costs nothing, so a refusal
// can never trap the player in fast-forward. Stop is the Wake button.
test("Wake always works: a strained, uneasy sleeper wakes free", () => {
  const state = createState(7);
  const hero = state.actors[0];
  if (!hero) throw new Error("no hero");
  hero.mind.strain = 90; // past the refuse line
  hero.mind.suspicion = 60;
  hero.asleep = true;
  hero.order = { kind: "sleep" };
  const strain = hero.mind.strain;
  const suspicion = hero.mind.suspicion;
  step(state, [{ kind: "stop", actor: hero.id }]);
  assert.equal(hero.asleep, false, "he wakes");
  assert.ok(hero.mind.strain <= strain, "waking adds no strain");
  assert.ok(hero.mind.suspicion <= suspicion, "waking adds no suspicion");
});

test("toNudge: a drink is a thought too (carried water or a water body)", () => {
  assert.deepEqual(toNudge({ kind: "doAction", actor: HOST, action: "drink" }, HOST, true),
    { kind: "nudge", actor: HOST, nudge: "use", item: "water" });
  assert.deepEqual(toNudge({ kind: "doAction", actor: HOST, action: "drink", target: 5 }, HOST, true),
    { kind: "nudge", actor: HOST, nudge: "do", target: 5, action: "drink" });
  const direct: Command = { kind: "doAction", actor: HOST, action: "drink" };
  assert.equal(toNudge(direct, HOST, false), direct, "tests keep the direct drink");
  const other: Command = { kind: "doAction", actor: 2, action: "drink" };
  assert.equal(toNudge(other, HOST, true), other, "a companion drinks on his own order");
  const fill: Command = { kind: "doAction", actor: HOST, action: "fill", target: 5 };
  assert.equal(toNudge(fill, HOST, true), fill, "only drink flips here");
});

test("a use-water thought makes a thirsty host with carried water drink", () => {
  let drank = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const state = createState(seed);
    const hero = state.actors[0];
    assert.ok(hero);
    hero.needs.thirst = 10;
    hero.water.clean = 2;
    hero.inv.flask = 1;
    step(state, [{ kind: "nudge", actor: hero.id, nudge: "use", item: "water" }]);
    for (let n = 0; n < 400 && hero.needs.thirst <= 10; n++) step(state, []);
    if (hero.needs.thirst > 10) drank += 1;
  }
  assert.ok(drank >= 15, `a thirsty host mostly takes the thought (${drank}/20)`);
});
