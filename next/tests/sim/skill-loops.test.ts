// Chicken-and-egg skills (todo #17): fighting and medicine must be trainable
// without already being good at them.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FLEE_FIGHT_XP, MAKE_MEDICINE_XP, MELEE_HUNT_FIGHT_XP, skillLevelFromXp,
} from "../../src/rules/actions.ts";
import { predatorOdds } from "../../src/rules/predators.ts";
import { trainSkill } from "../../src/sim/skill-xp.ts";
import { createState } from "../../src/sim/state.ts";

test("trainSkill adds xp and levels up", () => {
  const state = createState(7);
  const hero = state.actors[0];
  assert.ok(hero);
  hero.skillXp.fighting = 0;
  trainSkill(state, hero, "fighting", 40, []);
  assert.equal(skillLevelFromXp(hero.skillXp.fighting), 2);
});

test("a spear hero out-fights a sneaking-3 flee within a dozen or so encounters", () => {
  let fightXp = 0;
  let n = 0;
  for (; n < 40; n++) {
    const odds = predatorOdds({
      fightingLevel: skillLevelFromXp(fightXp), sneakingLevel: 3, spear: true,
    });
    if (odds.fight > odds.flee) break;
    fightXp += FLEE_FIGHT_XP;
  }
  assert.ok(n <= 20, `fights after ${n} encounters`);
});

test("fleeing alone eventually makes an unarmed hero stand and fight", () => {
  // Unarmed: fight 0.25 + 0.06 f vs flee 0.45 + 0.04 s. Fleeing teaches both
  // fighting (FLEE_FIGHT_XP) and sneaking; fighting must still overtake.
  let fightXp = 0;
  let sneakXp = 0;
  let fights = false;
  for (let n = 0; n < 120 && !fights; n++) {
    fightXp += FLEE_FIGHT_XP;
    sneakXp += 3;
    const odds = predatorOdds({
      fightingLevel: skillLevelFromXp(fightXp),
      sneakingLevel: skillLevelFromXp(sneakXp),
    });
    fights = odds.fight > odds.flee;
  }
  assert.ok(fights, "fighting level catches up with flee odds");
});

test("a melee boar encounter and grinding medicine both teach", () => {
  assert.ok(MELEE_HUNT_FIGHT_XP > 0);
  assert.ok(MAKE_MEDICINE_XP > 0);
});
