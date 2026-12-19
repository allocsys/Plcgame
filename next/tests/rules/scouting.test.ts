// Scouting rules (FLOW-4): who may go, back by dusk, outcomes, bias.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FINDS, backBeforeDusk, fitToScout, mishapChance, outcomeFor, scoutBias, storyLine,
} from "../../src/rules/scouting.ts";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";

const ok = { daylight: 1, hunger: 90, thirst: 90, energy: 90, hurt: false };
const at = (tick: number): number => tick * STEPS_PER_OLD_TICK;

test("scouting: only the fed, watered, rested and unhurt go out in daylight", () => {
  assert.equal(fitToScout(ok), true);
  assert.equal(fitToScout({ ...ok, hunger: 59 }), false);
  assert.equal(fitToScout({ ...ok, thirst: 40 }), false);
  assert.equal(fitToScout({ ...ok, energy: 50 }), false);
  assert.equal(fitToScout({ ...ok, hurt: true }), false);
  assert.equal(fitToScout({ ...ok, daylight: 0.4 }), false);
});

test("scouting: the trip must end before dusk begins", () => {
  assert.equal(backBeforeDusk(at(3), 30, 1.9), true, "morning, a short walk");
  assert.equal(backBeforeDusk(at(11), 30, 1.9), false, "too late in the day");
  assert.equal(backBeforeDusk(at(3), 3000, 1.9), false, "too far");
  assert.equal(backBeforeDusk(at(3), 10, 0), false, "no speed, no trip");
});

test("scouting: outcomes follow the roll, news needs somewhere new", () => {
  assert.equal(outcomeFor(0.05, 0.12, true), "mishap");
  assert.equal(outcomeFor(0.2, 0.12, true), "news");
  assert.equal(outcomeFor(0.2, 0.12, false), "find", "nothing new to hear of");
  assert.equal(outcomeFor(0.9, 0.12, true), "find");
});

test("scouting: traits and a spear move the odds of a mishap", () => {
  const base = mishapChance([], false);
  assert.ok(mishapChance(["reckless"], false) > base);
  assert.ok(mishapChance(["cautious"], false) < base);
  assert.ok(mishapChance([], true) < base);
  assert.ok(mishapChance(["cautious"], true) >= 0.02);
});

test("scouting: reckless go eagerly, cautious and wary hang back", () => {
  assert.ok(scoutBias(["reckless"]) > 0);
  assert.ok(scoutBias(["cautious"]) < 0);
  assert.ok(scoutBias(["wary"]) < 0);
  assert.equal(scoutBias(["loyal"]), 0);
});

test("scouting: every find names things, every story names the scout", () => {
  for (const kind of ["wreck", "cave"]) assert.ok((FINDS[kind] ?? []).length > 0);
  assert.match(storyLine("Mira", "the wreck", "find", "3 wood"), /^Mira is back from the wreck with 3 wood\.$/);
  assert.match(storyLine("Mira", "the wreck", "news", "the cave"), /word of the cave/);
  assert.match(storyLine("Mira", "the wreck", "mishap", ""), /limps home/);
});
