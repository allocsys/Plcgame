// Colony C-6 prep onboarding: stage order, progressive unlock
// cards -> tasks -> alerts -> roster, first-day only, flag off
// by default (colonyEnabled with no storage/param is false).
import assert from "node:assert/strict";
import { test } from "node:test";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import { createState } from "../../src/sim/state.ts";
import {
  EMPTY_ALERTS, EMPTY_TASKS, ONBOARD_HINTS, hintFor, nextStage,
  onboardStage, parseStage, unlocksFor,
} from "../../src/ui/colony-onboarding-model.ts";

test("stages walk opening to done, hints cover every stage", () => {
  let stage = parseStage(null);
  assert.equal(stage, "opening");
  const seen: string[] = [];
  while (stage !== "done") {
    const hint = hintFor(stage);
    assert.ok(hint, stage);
    assert.ok(hint.title.length > 0 && hint.body.length > 0);
    seen.push(stage);
    stage = nextStage(stage);
  }
  assert.deepEqual(seen, ["opening", "cards", "tasks", "alerts", "roster"]);
  assert.equal(nextStage("done"), "done");
  assert.equal(hintFor("done"), null);
  assert.equal(ONBOARD_HINTS.length, 5);
  assert.equal(parseStage("bogus"), "opening");
  assert.equal(parseStage("tasks"), "tasks");
});

test("opening sells colony premise, not direct control", () => {
  const opening = hintFor("opening");
  assert.match(opening?.body ?? "", /village/);
  assert.match(opening?.body ?? "", /watch/);
  assert.doesNotMatch(opening?.body ?? "", /joystick|walk with|stick/i);
});

test("progressive unlock: cards, tasks, alerts, roster in order", () => {
  assert.deepEqual(unlocksFor("opening"),
    { cards: false, tasks: false, alerts: false, roster: false });
  assert.deepEqual(unlocksFor("cards"),
    { cards: true, tasks: false, alerts: false, roster: false });
  assert.deepEqual(unlocksFor("tasks"),
    { cards: true, tasks: true, alerts: false, roster: false });
  assert.deepEqual(unlocksFor("alerts"),
    { cards: true, tasks: true, alerts: true, roster: false });
  assert.deepEqual(unlocksFor("roster"),
    { cards: true, tasks: true, alerts: true, roster: true });
  assert.deepEqual(unlocksFor("done"),
    { cards: true, tasks: true, alerts: true, roster: true });
});

test("first day only: older save skips tour, stored stage resumes", () => {
  const state = createState(7);
  assert.equal(onboardStage(state, null), "opening");
  assert.equal(onboardStage(state, "alerts"), "alerts");
  assert.equal(onboardStage(state, "done"), "done");
  state.step = STEPS_PER_DAY; // day 2
  assert.equal(onboardStage(state, null), "done");
  assert.equal(onboardStage(state, "cards"), "done");
});

test("empty states say what to do / that all is quiet", () => {
  assert.match(EMPTY_TASKS, /No work declared/);
  assert.match(EMPTY_TASKS, /stock target/);
  assert.match(EMPTY_ALERTS, /All quiet/);
});
