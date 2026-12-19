import assert from "node:assert/strict";
import { test } from "node:test";
import { LEVEL_CAP, XP_AT } from "../../src/rules/parasite.ts";
import { TONE_MILESTONES } from "../../src/rules/tone.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { toneModel, voiceModel } from "../../src/ui/voice-model.ts";

test("tone: the first choice is open, nothing is chosen, no warning", () => {
  const model = toneModel(null, 1, 1);
  assert.equal(model.firstChoice, true);
  assert.equal(model.canChange, true);
  assert.equal(model.warn, null);
  assert.equal(model.options.length, 3);
  assert.equal(model.options.some((o) => o.active), false);
});

test("tone: after a choice it is locked until a milestone level, then costs suspicion", () => {
  const first = TONE_MILESTONES[0] ?? 3;
  const locked = toneModel("kind", 1, first - 1);
  assert.equal(locked.canChange, false);
  assert.equal(locked.nextChangeLevel, first);
  assert.equal(locked.warn, null);
  const open = toneModel("kind", 1, first);
  assert.equal(open.canChange, true);
  assert.ok(open.warn);
  assert.deepEqual(open.options.filter((o) => o.active).map((o) => o.tone), ["kind"]);
});

test("tone: past the last milestone nothing reopens it", () => {
  const last = TONE_MILESTONES[TONE_MILESTONES.length - 1] ?? 9;
  const model = toneModel("stern", last, LEVEL_CAP);
  assert.equal(model.canChange, false);
  assert.equal(model.nextChangeLevel, null);
});

test("voice: a fresh game is level 1 at the start of its bar", () => {
  const model = voiceModel(createState(7));
  assert.equal(model.level, 1);
  assert.equal(model.xpShare, 0);
  assert.equal(model.hosts, 1);
  assert.equal(model.adrift, false);
  assert.equal(model.tone.firstChoice, true);
});

test("voice: progress runs between level floors and tops out at the cap", () => {
  const state = createState(7);
  state.parasite.xp = ((XP_AT[0] ?? 0) + (XP_AT[1] ?? 30)) / 2;
  assert.ok(Math.abs(voiceModel(state).xpShare - 0.5) < 1e-9);
  state.parasite.level = LEVEL_CAP;
  const top = voiceModel(state);
  assert.equal(top.atCap, true);
  assert.equal(top.xpShare, 1);
});

test("voice: the tone command from the picker sets the tone, and a locked change is refused", () => {
  const state = createState(7);
  step(state, [{ kind: "tone", tone: "cunning" }]);
  assert.equal(voiceModel(state).tone.current, "cunning");
  assert.equal(voiceModel(state).tone.canChange, false);
  step(state, [{ kind: "tone", tone: "stern" }]);
  assert.equal(state.parasite.tone, "cunning");
});
