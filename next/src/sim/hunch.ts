// Hunch in play (plan.md section 7): in a real game (heroAuto) the host
// cannot make a gated recipe until he has thought of it, either from a
// Hunch nudge (sim/revelation.ts) or unaided at noon (below). Direct
// commands in tests (heroAuto off) and companions are never gated.
import { GATED_RECIPES, closeness, discoversUnaided, eraReached, gatedDef, prerequisiteKnown, waitedDays } from "../rules/hunch.ts";
import { STEPS_PER_DAY } from "../rules/time-scale.ts";
import type { SimEvent } from "./events.ts";
import { hostOf } from "./colony-roster.ts";
import type { ActorState, SimState } from "./state.ts";

// Why this recipe is out of reach for him, or null when it is not.
export function notThoughtOf(state: SimState, actor: ActorState, recipe: string): string | null {
  if (!state.heroAuto || actor.id !== hostOf(state)?.id) return null;
  const def = gatedDef(recipe);
  if (!def || actor.mind.known.includes(recipe)) return null;
  return `You have not thought how to make a ${def.label} yet.`;
}

// Once a day he may work one out himself: no RNG, a fixed rule.
export function discoverDaily(state: SimState, hero: ActorState, events: SimEvent[]): void {
  const day = Math.floor(state.step / STEPS_PER_DAY);
  for (const recipe of GATED_RECIPES) {
    if (hero.mind.known.includes(recipe)) continue;
    if (!prerequisiteKnown(recipe, hero.mind.known)) continue;
    if (!eraReached(recipe, state.parasite.era.index)) continue;
    const close = closeness(recipe, hero.stats, hero.skillXp, hero.inv);
    const { index, since } = state.parasite.era;
    if (!discoversUnaided(recipe, close, waitedDays(recipe, day, index, since))) continue;
    hero.mind.known.push(recipe);
    const label = gatedDef(recipe)?.label ?? recipe;
    events.push({ type: "note", actor: hero.id, text: `It comes to you how a ${label} is made.` });
  }
}
