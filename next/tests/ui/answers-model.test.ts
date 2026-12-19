import assert from "node:assert/strict";
import { test } from "node:test";
import { EXPEL_FOCUS } from "../../src/rules/rival.ts";
import { EXPOSE_HEAT, SOFTEN_FOCUS, TEST_HEAT } from "../../src/rules/purger.ts";
import { step } from "../../src/sim/step.ts";
import { purgerModel, stageOf } from "../../src/ui/purger-model.ts";
import { rivalModel } from "../../src/ui/rival-model.ts";
import { voiceModel } from "../../src/ui/voice-model.ts";
import { hunting, levelTo, party, rejected } from "../sim/purger-helpers.ts";

// A known rival sitting in the first companion.
function rivalled(seed: number): ReturnType<typeof party> {
  const p = party(seed);
  const rival = p.state.parasite.rival;
  rival.on = true;
  rival.known = true;
  rival.host = p.crew[0].id;
  rival.level = 2;
  return p;
}

test("rival: the setting is always there and off by default, with no answers", () => {
  const { state } = party(11);
  const model = rivalModel(state);
  assert.equal(model.on, false);
  assert.deepEqual(model.options, []);
  assert.deepEqual(model.setting.command, { kind: "rival", action: "on" });
  assert.equal(rejected(step(state, [model.setting.command])).length, 0);
  const after = rivalModel(state);
  assert.equal(after.on, true);
  assert.deepEqual(after.setting.command, { kind: "rival", action: "off" });
  assert.match(after.setting.warn ?? "", /for good/);
  assert.deepEqual(after.options, [], "allowed but unnoticed: no answers yet");
});

test("rival: a known rival offers four answers, each with a command the sim takes", () => {
  const { state } = rivalled(12);
  levelTo(state, 5);
  state.parasite.focus = 60;
  const model = rivalModel(state);
  assert.deepEqual(model.options.map((o) => o.action), ["cooperate", "outcompete", "expel", "absorb"]);
  assert.ok(model.options.every((o) => o.reason === null));
  assert.match(model.options[2]?.info ?? "", new RegExp(`${EXPEL_FOCUS} focus, about \\d+%`));
  const cooperate = model.options[0];
  assert.ok(cooperate);
  assert.equal(rejected(step(state, [cooperate.command])).length, 0);
  const after = rivalModel(state);
  assert.equal(after.stance, "cooperate");
  assert.equal(after.options[0]?.active, true);
  assert.match(after.options[0]?.reason ?? "", /already your answer/);
});

test("rival: short of focus, or weaker than it, the answer says why and the sim agrees", () => {
  const { state } = rivalled(13);
  levelTo(state, 2);
  state.parasite.rival.level = 5;
  state.parasite.focus = EXPEL_FOCUS - 1;
  const model = rivalModel(state);
  const byAction = Object.fromEntries(model.options.map((o) => [o.action, o]));
  assert.equal(byAction.expel?.reason, "not enough focus");
  assert.equal(byAction.absorb?.reason, "the other voice is stronger than yours");
  for (const action of ["expel", "absorb"]) {
    const option = byAction[action];
    assert.ok(option);
    assert.equal(rejected(step(state, [option.command])).length, 1, action);
  }
});

test("rival: when it is gone, unknown, or the voice is adrift there is nothing to answer", () => {
  const { state } = rivalled(14);
  state.parasite.rival.known = false;
  assert.deepEqual(rivalModel(state).options, []);
  state.parasite.rival.known = true;
  state.parasite.rival.gone = true;
  state.parasite.rival.host = null;
  const gone = rivalModel(state);
  assert.deepEqual(gone.options, []);
  assert.equal(gone.gone, true);
});

test("purger: nothing shows until the player has seen him watching", () => {
  const { state, crew } = party(21);
  state.parasite.purger.hunter = crew[0].id;
  const model = purgerModel(state);
  assert.equal(model.known, false);
  assert.deepEqual(model.options, []);
});

test("purger: a known hunter has four answers with costs and odds, and the sim takes each", () => {
  const { state, crew } = hunting(22);
  levelTo(state, 6);
  state.parasite.focus = 100;
  state.parasite.purger.heat = TEST_HEAT + 1;
  const model = purgerModel(state);
  assert.equal(model.known, true);
  assert.equal(model.hunter, crew[0].name);
  assert.deepEqual(model.options.map((o) => o.action), ["soften", "scare", "forget", "infect"]);
  assert.ok(model.options.every((o) => o.reason === null), JSON.stringify(model.options.map((o) => o.reason)));
  assert.match(model.options[0]?.info ?? "", new RegExp(`${SOFTEN_FOCUS} focus, about \\d+%`));
  for (const option of model.options) {
    const { state: fresh } = hunting(22);
    levelTo(fresh, 6);
    fresh.parasite.focus = 100;
    assert.equal(rejected(step(fresh, [option.command])).length, 0, option.action);
  }
});

test("purger: short of focus, a weak voice, or a frightened hunter each give a reason", () => {
  const { state } = hunting(23);
  levelTo(state, 2);
  state.parasite.focus = 0;
  const model = purgerModel(state);
  assert.ok(model.options.every((o) => o.reason !== null));
  assert.equal(model.options[3]?.reason, "the voice is too weak to seed anyone");
  levelTo(state, 5);
  state.parasite.focus = 100;
  state.parasite.purger.silencedUntil = state.step + 100;
  const scared = purgerModel(state);
  assert.equal(scared.options[3]?.reason, "the voice cannot hold another thread", "one carrier already fills a level 5 voice");
  assert.equal(scared.silenced, true);
  assert.equal(scared.options[1]?.reason, "he is already frightened quiet");
  assert.equal(scared.options[1]?.active, true);
});

test("purger: the stage names what he is doing as heat and marks change", () => {
  assert.equal(stageOf(0, null, false), "He is watching.");
  assert.match(stageOf(TEST_HEAT, null, false), /testing/);
  assert.match(stageOf(EXPOSE_HEAT, null, false), /sure someone carries it/);
  assert.match(stageOf(95, null, false), /about to act/);
  assert.match(stageOf(60, "Ana", false), /Ana failed his test/);
  assert.match(stageOf(60, "Ana", true), /warned the host about Ana/);
});

test("voice model carries both answers models", () => {
  const { state } = hunting(24);
  const model = voiceModel(state);
  assert.equal(model.rival.on, false);
  assert.equal(model.purger.known, true);
});
