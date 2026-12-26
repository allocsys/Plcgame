// The tutorial hints (plan.md roadmap P8-1). A guided fresh game
// reminds a player who has not yet planted a thought; the first
// accepted thought ends the lesson (sim/nudge.ts). No RNG.
import { HINT_STEPS, HINT_TEXT, lessonPending } from "../rules/onboarding.ts";
import type { SimEvent } from "./events.ts";
import type { SimState } from "./state.ts";

// Turn the guided start on: the app calls it for a brand-new game.
export function startGuided(state: SimState): void {
  state.parasite.guided = true;
  state.parasite.taught = false;
}

// Once per step: a hint on the fixed hint steps while the lesson waits.
export function updateLesson(state: SimState, events: SimEvent[]): void {
  const voice = state.parasite;
  if (state.newPlay || !lessonPending(voice.guided, voice.taught)) return;
  const hero = state.actors[0];
  if (!hero || hero.dead || voice.adrift) return;
  const at = HINT_STEPS.indexOf(state.step);
  if (at >= 0) events.push({ type: "note", actor: hero.id, text: HINT_TEXT[at] ?? "" });
}
