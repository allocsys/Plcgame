// Pushing on at the refusal line (P8-3): a thought refused because his
// head is pounding still stirs him; below the line it does not.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STRAIN_REFUSE, WALL_SUSPICION } from "../../src/rules/mind.ts";
import { gainSuspicion } from "../../src/sim/parasite.ts";
import type { ActorState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

const nudged = (strain: number): { before: number; after: number; refused: boolean } => {
  const state = createState(5);
  const hero = state.actors[0] as ActorState;
  hero.mind.strain = strain;
  const before = hero.mind.suspicion;
  const events = step(state, [{ kind: "nudge", actor: hero.id, nudge: "go", x: hero.x + 3, y: hero.y }]);
  const refused = events.some((e) => e.type === "note" && /pounding/.test(String((e as { text?: string }).text)));
  return { before, after: hero.mind.suspicion, refused };
};

test("wall: a thought refused at the strain line adds suspicion", () => {
  const r = nudged(STRAIN_REFUSE + 5);
  assert.ok(r.refused, "he says his head is pounding");
  assert.ok(r.after > r.before, `suspicion rose ${r.before} -> ${r.after}`);
});

test("wall: the same thought below the line does not use the wall rule", () => {
  const r = nudged(STRAIN_REFUSE - 40);
  assert.ok(!r.refused, "not refused for the pounding head");
});

test("wall: the cost is small, half a point at the default setting", () => {
  assert.equal(WALL_SUSPICION, 0.5);
  const state = createState(5);
  const hero = state.actors[0] as ActorState;
  gainSuspicion(state, hero.mind, WALL_SUSPICION);
  assert.ok(hero.mind.suspicion > 0 && hero.mind.suspicion <= WALL_SUSPICION);
});
