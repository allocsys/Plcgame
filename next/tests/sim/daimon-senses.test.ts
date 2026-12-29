import assert from "node:assert/strict";
import { test } from "node:test";
import * as D from "../../src/rules/daimon.ts";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import type { Command } from "../../src/sim/commands.ts";
import { daimonOf, distortion } from "../../src/sim/daimon-state.ts";
import { step } from "../../src/sim/step.ts";
import { startColony } from "../../src/sim/colony.ts";
import { createIslandState } from "../helpers/island-state.ts";

function under(kind: D.SlipKind, hold: number) {
  const state = createIslandState(7);
  startColony(state);
  state.step = STEPS_PER_DAY * 3 + 6 * STEPS_PER_OLD_TICK;
  const daimon = daimonOf(state);
  daimon.hold = hold;
  const hero = state.actors[0]!;
  const start = state.step + D.WARN_STEPS;
  daimon.slip = { kind, start, until: start + D.FEELING_LENGTH.shortest, ring: 0, turn: 1 };
  return { state, hero, daimon, id: hero.id };
}

test("feelings come before the legs are taken", () => {
  assert.equal(D.slipBand(24), null);
  assert.equal(D.slipBand(30)?.longest, 0);
  assert.ok(D.slipBand(60)!.longest > 0);
});

test("a feeling or a thought never takes the walk", () => {
  for (const kind of [...D.FEELINGS, "words", "landmark"] as const) {
    const { state, hero } = under(kind, 80);
    state.step = state.daimon!.slip!.start;
    assert.equal(distortion(state), kind);
    assert.equal(hero.order, null, "no walk is taken");
  }
});

test("the true words come after about a second of resisting", () => {
  const { state, daimon, id } = under("words", 100);
  const commands: Command[] = [{ kind: "resist", actor: id, held: true }];
  step(state, commands);
  for (let n = 0; n < D.resistSteps(D.HOLD_START, false); n++) step(state, []);
  assert.equal(daimon.slip, undefined);
});

test("a false landmark is read true after about a second of resisting", () => {
  const { state, daimon, id } = under("landmark", 100);
  state.step = daimon.slip!.start;
  assert.equal(distortion(state), "landmark");
  step(state, [{ kind: "resist", actor: id, held: true }]);
  for (let n = 0; n < D.resistSteps(D.HOLD_START, false); n++) step(state, []);
  assert.equal(daimon.slip, undefined);
});
