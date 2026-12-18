// Parasite growth (plan.md section 8a). The voice earns xp when a
// nudge lands and fits, when a revelation lands, when a day passes
// with a living, well host, and when a Discovery outcome settles.
// No RNG here, so replays and hashes stay stable. Nothing is earned
// for refused or overridden nudges, and none while he is at his
// limit: the nudge entry points already stop at the refuse band, so
// a thought heard there never reaches these calls.
import { STRAIN_REFUSE, addSuspicion } from "../rules/mind.ts";
import { regenFocus } from "../rules/focus.ts";
import { isCarrier, xpUpkeep } from "../rules/infection.ts";
import type { MindState } from "../rules/mind.ts";
import { WELL_HP_SHARE, XP_DAY, addXp, perksAt } from "../rules/parasite.ts";
import { STEPS_PER_OLD_TICK } from "../rules/time-scale.ts";
import type { SimEvent } from "./events.ts";
import type { ActorState, SimState } from "./state.ts";

// Full carriers the voice holds: each splits its attention (upkeep).
export function carrierCount(state: SimState): number {
  return state.actors.slice(1).filter((a) => !a.dead && isCarrier(a.mind.infection)).length;
}

// Adds xp for the voice and says so when it gains a level. Nothing
// is earned while there is no living host (dead, or adrift).
export function earnXp(state: SimState, amount: number, events: SimEvent[]): void {
  const host = state.actors[0];
  const parasite = state.parasite;
  if (!host || host.dead || parasite.adrift) return;
  // Each carrier splits the voice's attention, so xp comes slower.
  const carriers = carrierCount(state);
  if (addXp(parasite, amount * xpUpkeep(carriers)) > 0) {
    events.push({ type: "note", actor: host.id, text: `The voice grows stronger. (level ${parasite.level})` });
  }
}

// Once a game hour the pool refills a little, twice as fast while
// the host sleeps (plan.md 8c). Nothing while there is no living host.
export function updateFocus(state: SimState): void {
  if (state.step === 0 || state.step % STEPS_PER_OLD_TICK !== 0) return;
  const host = state.actors[0];
  const parasite = state.parasite;
  if (!host || host.dead || parasite.adrift) return;
  parasite.focus = regenFocus(parasite.focus, parasite.level, host.asleep);
}

// Suspicion a nudge earns, scaled by the quieter perk. Only gains
// pass through here; decay stays in sim/mind.ts.
export function gainSuspicion(state: SimState, mind: MindState, amount: number): void {
  if (amount > 0) addSuspicion(mind, amount * perksAt(state.parasite.level).quiet);
}

// A day survived with the host alive and well: at least half his
// health, and his head clear enough to listen. Called at noon.
export function parasiteDaily(state: SimState, host: ActorState, events: SimEvent[]): void {
  const well = host.needs.hp >= host.needs.maxHp * WELL_HP_SHARE && host.mind.strain < STRAIN_REFUSE;
  if (well) earnXp(state, XP_DAY, events);
}
