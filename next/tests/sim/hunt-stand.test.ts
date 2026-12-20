// HUNT-STAND: a tired animal with a hunter still on its heels does not
// stand and wait for the strike. When its bolt runs out it may bolt again
// (second wind); with nobody close it settles as before.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FLEE_STEPS } from "../../src/rules/animals.ts";
import { updateAnimals } from "../../src/sim/animals.ts";
import type { EntityState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";

function tired(seed: number, gap: number): { state: SimState; goat: EntityState } {
  const state = createState(seed);
  const goat = state.entities.find((e) => e.kind === "animal" && e.species === "goat")
    ?? state.entities.find((e) => e.kind === "animal" && e.species === "deer");
  const hero = state.actors[0];
  assert.ok(goat && hero, "an animal and a hero");
  for (const other of state.entities) {
    if (other.kind === "animal" && other !== goat) other.animalMode = "gone"; // quiet: only this one acts
  }
  hero.x = goat.x + gap;
  hero.y = goat.y;
  goat.animalMode = "flee";
  goat.modeSteps = 1; // the bolt runs out this step
  return { state, goat };
}

test("second wind: with a hunter on its heels some tired animals bolt again, some settle", () => {
  let again = 0;
  let settled = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const { state, goat } = tired(seed, 1);
    updateAnimals(state);
    if (goat.animalMode === "flee") {
      again += 1;
      assert.equal(goat.modeSteps, FLEE_STEPS, "a fresh bolt");
    } else {
      settled += 1;
      assert.equal(goat.animalMode, "graze");
    }
  }
  assert.ok(again >= 10, `bolted again ${again} of 40`);
  assert.ok(settled >= 5, `settled ${settled} of 40`);
});

test("second wind: with nobody close the bolt just ends", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { state, goat } = tired(seed, 12);
    updateAnimals(state);
    assert.equal(goat.animalMode, "graze");
  }
});

test("second wind: it bolts away from the hunter", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { state, goat } = tired(seed, 1);
    const hero = state.actors[0];
    assert.ok(hero);
    updateAnimals(state);
    if (goat.animalMode !== "flee") continue;
    const away = Math.atan2(goat.y - hero.y, goat.x - hero.x);
    assert.ok(Math.abs(Math.cos(goat.heading - away)) > 0.99, "heading is away from him");
    return;
  }
  assert.fail("no animal bolted again in 40 seeds");
});
