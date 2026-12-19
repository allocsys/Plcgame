// He notices the berries thinning (FORAGE-1): once per spell of food
// running low, a far-sighted person thinks it through and says where
// his mind goes, by temperament and by what suits him. The thought
// clears once the forage has grown back, so the next shortage speaks
// again. Checked once a game hour. No RNG: same state, same line.

import { foresightOf, plans } from "../rules/foresight.ts";
import { memoryScore, memoryWords } from "../rules/forage-memory.ts";
import { ponderLine } from "../rules/forage-mind.ts";
import { STEPS_PER_OLD_TICK } from "../rules/time-scale.ts";
import type { SimEvent } from "./events.ts";
import { foodRunningLow, leaningSource, missingIdea } from "./food-foresight.ts";
import { campCentre } from "./party-ai.ts";
import type { SimState } from "./state.ts";
import { livingParty } from "./state.ts";

export function updateForagePonder(state: SimState, events: SimEvent[]): void {
  if (state.step === 0 || state.step % STEPS_PER_OLD_TICK !== 0) return;
  const party = livingParty(state);
  if (!party.length || state.parasite.adrift) return;
  for (const actor of party) {
    const foresight = foresightOf(actor);
    const forage = actor.mind.forage;
    if (!plans(foresight)) { forage.pondering = false; continue; }
    const low = foodRunningLow(state, campCentre(state, actor), party.length);
    if (!low) { forage.pondering = false; continue; }
    if (forage.pondering) continue;
    forage.pondering = true;
    const lean = leaningSource(actor, foresight, state.step);
    const past = memoryWords(memoryScore(forage.memory, lean, state.step));
    events.push({
      type: "note", actor: actor.id,
      text: `${actor.name} thinks: ${ponderLine(actor.traits, lean, missingIdea(state, actor, lean), past)}`,
    });
  }
}
