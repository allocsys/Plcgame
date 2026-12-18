// P5 stage 3: a suspicious host tests a Go thought by walking the
// other way the first time; insisting gets his real answer.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActorState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

const SUSPICIOUS = 65; // stage 3

test("stage 3: the first Go lands mirrored, the repeat lands as asked", () => {
  let mirrored = 0;
  let straight = 0;
  for (let seed = 1; seed <= 24; seed++) {
    const state = createState(seed);
    const hero = state.actors[0] as ActorState;
    hero.mind.suspicion = SUSPICIOUS;
    hero.mind.residue = SUSPICIOUS;
    const startX = hero.x;
    const startY = hero.y;
    step(state, [{ kind: "nudge", actor: hero.id, nudge: "go", x: startX + 5, y: startY }]);
    const first = hero.mind.pending;
    if (first?.act.t === "go" && !first.waitIdle) {
      assert.ok(first.act.x < startX, `seed ${seed}: the first thought is mirrored`);
      mirrored += 1;
    }
    step(state, [{ kind: "nudge", actor: hero.id, nudge: "hush" }]);
    step(state, [{ kind: "nudge", actor: hero.id, nudge: "go", x: startX + 5, y: startY }]);
    const second = hero.mind.pending;
    if (first?.act.t === "go" && !first.waitIdle && second?.act.t === "go" && !second.waitIdle) {
      assert.ok(second.act.x > startX, `seed ${seed}: the repeat is not mirrored`);
      straight += 1;
    }
  }
  assert.ok(mirrored > 0, "at least one host tests the thought");
  assert.ok(straight > 0, "at least one host then follows it");
});

test("below stage 3 a Go thought is never mirrored", () => {
  for (let seed = 1; seed <= 24; seed++) {
    const state = createState(seed);
    const hero = state.actors[0] as ActorState;
    const startX = hero.x;
    step(state, [{ kind: "nudge", actor: hero.id, nudge: "go", x: startX + 5, y: hero.y }]);
    const pending = hero.mind.pending;
    if (pending?.act.t === "go") assert.ok(pending.act.x > startX, `seed ${seed}`);
  }
});
