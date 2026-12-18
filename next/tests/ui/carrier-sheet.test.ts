// A carrier's party card offers whispers (plan.md 8b, P7c-3c).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActorState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { companionSheetModel } from "../../src/ui/party-model.ts";

test("only a carrier has a whisper point, and it is where the host stands", () => {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  step(state, [{ kind: "recruit", actor: hero.id, candidate: 0 }]);
  const mate = state.actors[1] as ActorState;
  assert.equal(companionSheetModel(state)[0]?.whisper, null);
  mate.mind.infection.stage = "seeded";
  assert.equal(companionSheetModel(state)[0]?.whisper, null, "seeded is not yet a carrier");
  mate.mind.infection.stage = "carrier";
  assert.deepEqual(companionSheetModel(state)[0]?.whisper, { x: hero.x, y: hero.y });
  hero.dead = true;
  assert.equal(companionSheetModel(state)[0]?.whisper, null, "no host, no reach");
});
