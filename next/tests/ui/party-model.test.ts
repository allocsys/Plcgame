// Party strip/sheet model (S4-T4): avatar initial, colour,
// warning dot, stance and progress on the strip; stats, bars,
// bond/respect/mood labels, task/queue/counter on the sheet;
// conduct, ration and crisis rows. Pure model, no DOM.
import assert from "node:assert/strict";
import { test } from "node:test";
import { makeProposal } from "../../src/rules/persuasion.ts";
import type { ActorState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import {
  candidateModel, companionSheetModel, newcomerModel, partyModel, partySheetModel,
} from "../../src/ui/party-model.ts";
import { eventMessage } from "../../src/ui/model.ts";

function setup() {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  step(state, [
    { kind: "recruit", actor: hero.id, candidate: 0 },
    { kind: "recruit", actor: hero.id, candidate: 1 },
  ]);
  return { state, hero, crew: state.actors.slice(1) };
}

test("strip rows: initial, colour, stance, warning dot, progress", () => {
  const { state, crew } = setup();
  const [a, b] = crew as [ActorState, ActorState];
  a.needs.hunger = 10;
  a.action = {
    actionId: "chop", targetId: null, item: null,
    progressSteps: 90, totalSteps: 180, keepProgress: true,
  };
  b.rel.grievance = 50;
  const rows = partyModel(state);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.initial, a.name[0]?.toUpperCase());
  assert.match(rows[0]?.colour ?? "", /^#/);
  assert.notEqual(rows[0]?.colour, rows[1]?.colour);
  assert.equal(rows[0]?.warning, true, "low need warns");
  assert.equal(rows[1]?.warning, true, "held grievance warns");
  assert.equal(rows[0]?.progress, 0.5);
  assert.equal(rows[0]?.stance, "follow");
  a.needs.hunger = 90;
  b.rel.grievance = 0;
  assert.ok(partyModel(state).every((row) => !row.warning));
});

test("sheet model: stats, bars, labels, task, queue, counter, reaction", () => {
  const { state, crew } = setup();
  const [a] = crew as [ActorState];
  a.rel = { bond: 82, respect: 66, grievance: 20, together: 24, meals: 3 };
  a.mood = 72;
  a.queue = [{ kind: "do", action: "chop" }, { kind: "rest" }];
  a.counter = makeProposal("rest");
  const [sheet] = companionSheetModel(state);
  assert.ok(sheet);
  assert.match(sheet.detail, new RegExp(`${a.age}`));
  assert.match(sheet.stats, /Int \d/);
  assert.match(sheet.stats, /Wil \d/);
  assert.equal(sheet.bars.length, 5);
  assert.ok(sheet.bars.every((bar) => Number.isInteger(bar.value)));
  assert.match(sheet.bond, /devoted/);
  assert.match(sheet.respect, /trusted/);
  assert.equal(sheet.grievance, "held");
  assert.match(sheet.mood, /hopeful/);
  assert.deepEqual(sheet.queue, ["chopping wood", "rest"]);
  assert.equal(sheet.counter, "rest");
  assert.ok(sheet.doing.length > 0);
});

test("party sheet model: conduct line, ration, crisis, deserted", () => {
  const { state, crew } = setup();
  const [a, b] = crew as [ActorState, ActorState];
  state.ration = "heroFirst";
  state.conduct.score = 25;
  state.crisis = {
    kind: "desertion", stage: "warning", actorId: a.id,
    sinceStep: state.step, untilStep: state.step + 36000, stolen: {}, triedStep: -1,
  };
  b.fate = "deserted";
  const model = partySheetModel(state);
  assert.equal(model.ration, "heroFirst");
  assert.equal(model.rationLabel, "Hero first");
  assert.match(model.conductLine, /read you as/);
  assert.equal(model.crisis?.name, a.name);
  assert.match(model.crisis?.text ?? "", /desert/);
  assert.deepEqual(model.deserted, [b.name]);
  assert.equal(partyModel(state).length, 1, "deserted leave the strip");
  assert.match(model.heroMood, /steady/);
});

test("candidate and newcomer details carry age, traits, stats", () => {
  const { state, hero } = setup();
  const candidates = candidateModel(state);
  assert.equal(candidates.length, 4);
  assert.match(candidates[0]?.detail ?? "", /Int \d/);
  state.newcomer = {
    kind: "neighbour", name: "Testa", age: 33, background: "fisher",
    traits: ["loyal"],
    stats: { int: 3, intuition: 4, strength: 3, endurance: 3, dex: 3, will: 3 },
    rel: { bond: 62, respect: 55, grievance: 0, together: 0, meals: 0 },
    mood: 55, x: hero.x + 1, y: hero.y, arrivedStep: 0,
    leavesStep: 36000, askWaitStep: 0, counter: false,
  };
  const newcomer = newcomerModel(state);
  assert.match(newcomer?.detail ?? "", /33 · fisher · loyal/);
  assert.match(newcomer?.detail ?? "", /bond close/);
});

test("a dead companion leaves the strip and sheet; the feed names them", () => {
  const { state, hero, crew } = setup();
  const [a, b] = crew as [ActorState, ActorState];
  a.dead = true;
  assert.deepEqual(partyModel(state).map((row) => row.id), [b.id]);
  assert.deepEqual(companionSheetModel(state).map((row) => row.id), [b.id]);
  assert.equal(
    eventMessage({ type: "actorDied", actor: a.id, cause: "hunger" }, state),
    `${a.name} died (hunger).`);
  assert.equal(
    eventMessage({ type: "actorDied", actor: hero.id, cause: "hunger" }, state),
    "You died (hunger).");
});
