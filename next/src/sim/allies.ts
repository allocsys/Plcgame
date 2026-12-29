// New play: companions stand with him against the night hunter (plan.md
// RW-6). Those told to guard close in; those following strike if it comes
// within reach. A badly hurt one stays out of it.
import { skillLevelFromXp } from "../rules/actions.ts";
import * as C from "../rules/combat.ts";
import { PREDATOR_COOLDOWN_SECONDS } from "../rules/predators.ts";
import { passable } from "../rules/terrain.ts";
import { STEP_HZ } from "../rules/time-scale.ts";
import { inHand } from "../rules/tools.ts";
import type { SimEvent } from "./events.ts";
import { clearMovement } from "./movement.ts";
import { trainSkill } from "./skill-xp.ts";
import { companionsOf, type ActorState, type EntityState, type SimState } from "./state.ts";
import { entitiesOfKind } from "./spatial.ts";

function close(state: SimState, mate: ActorState, wolf: EntityState): void {
  clearMovement(mate);
  const length = Math.hypot(wolf.x - mate.x, wolf.y - mate.y);
  const step = mate.speed / STEP_HZ;
  const x = mate.x + ((wolf.x - mate.x) / length) * step;
  const y = mate.y + ((wolf.y - mate.y) / length) * step;
  if (passable(state.world, Math.floor(x), Math.floor(mate.y))) mate.x = x;
  if (passable(state.world, Math.floor(mate.x), Math.floor(y))) mate.y = y;
  mate.facing = Math.atan2(wolf.y - mate.y, wolf.x - mate.x);
}

export function updateAllies(state: SimState, events: SimEvent[]): void {
  const hero = state.actors[0];
  if (!state.newPlay || !hero || hero.dead) return;
  for (const mate of companionsOf(state)) {
    const wolf = entitiesOfKind(state, "predator")[0];
    if (!wolf || wolf.animalMode === "flee" || wolf.animalMode === "stalk") return;
    if (mate.asleep || mate.stance === "work" || mate.needs.hp <= mate.needs.maxHp * C.ALLY_HURT) continue;
    // Only a fight near him is his friends' fight.
    if (Math.hypot(wolf.x - hero.x, wolf.y - hero.y) > C.ALLY_RANGE) continue;
    const distance = Math.hypot(wolf.x - mate.x, wolf.y - mate.y);
    if (distance > C.STRIKE_REACH) {
      if (mate.stance === "guard" && distance <= C.ALLY_RANGE) close(state, mate, wolf);
      continue;
    }
    const fight = (mate.fight ??= {});
    if (state.step < (fight.readyAt ?? 0)) continue;
    fight.readyAt = state.step + C.ALLY_GAP;
    const held = inHand(mate);
    const weapon = (held.spear ?? 0) > 0 ? "spear" : (held.knife ?? 0) > 0 ? "knife" : "fists";
    const skill = 1 + C.FIGHT_SKILL_SHARE * skillLevelFromXp(mate.skillXp.fighting);
    wolf.hp = (wolf.hp ?? C.WOLF_HEALTH) - C.STRIKE_DAMAGE[weapon] * skill;
    trainSkill(state, mate, "fighting", 1, events);
    if (wolf.hp > 0) {
      events.push({ type: "note", actor: mate.id, text: `${mate.name} strikes at the wolf.` });
      continue;
    }
    state.entities = state.entities.filter((e) => e !== wolf);
    state.predators.cooldownUntilStep = state.step + PREDATOR_COOLDOWN_SECONDS * STEP_HZ;
    events.push({ type: "note", actor: mate.id, text: `${mate.name} brings the wolf down.` });
  }
}
