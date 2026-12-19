// The suspicion-rate difficulty (P8-2): gentle, normal, harsh scale the
// suspicion the voice gains and nothing else; normal is the default and
// changes nothing; the setting saves and rejects junk.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_DIFFICULTY, DIFFICULTIES, SUSPICION_RATE, cleanDifficulty, difficultyOf, suspicionRate,
} from "../../src/rules/difficulty.ts";
import { cleanParasite, startParasite } from "../../src/rules/parasite.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { hashState } from "../../src/sim/hash.ts";
import { gainSuspicion } from "../../src/sim/parasite.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

const fresh = (seed: number): { state: SimState; hero: ActorState } => {
  const state = createState(seed);
  return { state, hero: state.actors[0] as ActorState };
};
const gained = (level: unknown): number => {
  const { state, hero } = fresh(9);
  step(state, [{ kind: "difficulty", level } as never]);
  gainSuspicion(state, hero.mind, 10);
  return hero.mind.suspicion;
};

test("rules: three levels, normal in the middle and the default, rates rise with the level", () => {
  assert.deepEqual([...DIFFICULTIES], ["gentle", "normal", "harsh"]);
  assert.equal(DEFAULT_DIFFICULTY, "normal");
  assert.equal(SUSPICION_RATE.normal, 1);
  assert.ok(suspicionRate("gentle") < suspicionRate("normal"));
  assert.ok(suspicionRate("normal") < suspicionRate("harsh"));
  assert.equal(difficultyOf("harsh"), "harsh");
  assert.equal(difficultyOf("brutal"), null);
  assert.equal(difficultyOf(3), null);
  assert.equal(cleanDifficulty("nonsense"), "normal");
  assert.equal(cleanDifficulty(undefined), "normal");
});

test("a new voice is on normal and a plain run gains suspicion as before", () => {
  assert.equal(startParasite().difficulty, "normal");
  const { state, hero } = fresh(9);
  gainSuspicion(state, hero.mind, 10);
  assert.equal(hero.mind.suspicion, gained("normal"));
});

test("gentle gains less suspicion, harsh more, in proportion to the rate", () => {
  const normal = gained("normal");
  assert.ok(normal > 0);
  assert.ok(Math.abs(gained("gentle") - normal * SUSPICION_RATE.gentle) < 1e-9);
  assert.ok(Math.abs(gained("harsh") - normal * SUSPICION_RATE.harsh) < 1e-9);
});

test("the command can be given at any time and can change back", () => {
  const { state } = fresh(2);
  step(state, [{ kind: "difficulty", level: "harsh" }]);
  assert.equal(state.parasite.difficulty, "harsh");
  step(state, [{ kind: "difficulty", level: "gentle" }]);
  assert.equal(state.parasite.difficulty, "gentle");
  step(state, [{ kind: "difficulty", level: "normal" }]);
  assert.equal(state.parasite.difficulty, "normal");
});

test("an unknown level is rejected and changes nothing", () => {
  const { state } = fresh(2);
  const events: SimEvent[] = step(state, [{ kind: "difficulty", level: "brutal" } as never]);
  assert.equal(state.parasite.difficulty, "normal");
  assert.ok(events.some((e) => e.type === "commandRejected"), "the player is told it was refused");
});

test("save: the setting round-trips and junk loads as normal", () => {
  const { state } = fresh(4);
  state.parasite.difficulty = "harsh";
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  if (loaded.ok) {
    assert.equal(loaded.state.parasite.difficulty, "harsh");
    assert.equal(hashState(loaded.state), hashState(state));
  }
  assert.equal(cleanParasite({ difficulty: "brutal" }).difficulty, "normal");
  assert.equal(cleanParasite({ difficulty: 7 }).difficulty, "normal");
  assert.equal(cleanParasite({ difficulty: "gentle" }).difficulty, "gentle");
});
