// Daily rhythm rules (FLOW-3): phase boundaries and the talk lines.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { gatherTickAtStep, nightFromAtStep, phaseAt, talkLine } from "../../src/rules/rhythm.ts";

const at = (tick: number, day = 0): number => (day * 24 + tick) * STEPS_PER_OLD_TICK;

test("rhythm: a spring day runs dawn, work, midday, work, dusk, night", () => {
  assert.equal(nightFromAtStep(at(0)), 16);
  const seen = [0, 1.9, 2, 4.9, 5, 8.9, 9, 12.9, 13, 15.9, 16, 23.9].map((t) => phaseAt(at(t)));
  assert.deepEqual(seen, [
    "dawn", "dawn", "work", "work", "midday", "midday", "work", "work",
    "dusk", "dusk", "night", "night",
  ]);
  assert.equal(phaseAt(at(0, 1)), "dawn", "the next morning starts again");
});

test("rhythm: dusk moves with the season and the talk sits in the middle of it", () => {
  const winter = 30 * 3 + 1; // day index inside winter
  assert.equal(nightFromAtStep(at(0, winter)), 14);
  assert.equal(phaseAt(at(10.9, winter)), "work");
  assert.equal(phaseAt(at(11, winter)), "dusk");
  assert.equal(gatherTickAtStep(at(0)), 14);
  assert.equal(phaseAt(at(gatherTickAtStep(at(0)))), "dusk");
  assert.equal(phaseAt(at(gatherTickAtStep(at(0, winter)), winter)), "dusk");
});

test("rhythm: the phase is a pure function of the step", () => {
  for (const step of [0, 12345, 99999]) assert.equal(phaseAt(step), phaseAt(step));
});

test("rhythm: talk lines follow the trait pair, and are stable", () => {
  const a = { name: "Mira", traits: ["reckless"] };
  const b = { name: "Bram", traits: ["cautious"] };
  assert.match(talkLine(a, b, 0.1), /Mira laughs about a close call/);
  assert.equal(talkLine(b, a, 0.1), talkLine(a, b, 0.1), "order does not matter here");
  assert.match(talkLine({ name: "A", traits: ["loyal"] }, { name: "B", traits: [] }, 0), /A says/);
  assert.match(talkLine({ name: "A", traits: ["stubborn"] }, { name: "B", traits: ["proud"] }, 0), /argue/);
  const plain = [{ name: "A", traits: [] }, { name: "B", traits: [] }] as const;
  assert.notEqual(talkLine(plain[0], plain[1], 0.1), talkLine(plain[0], plain[1], 0.9));
});
