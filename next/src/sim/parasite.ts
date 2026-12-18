// Parasite growth (plan.md section 8a). The voice earns xp when a
// nudge lands and fits, when a revelation lands, when a day passes
// with a living, well host, and when a Discovery outcome settles.
// No RNG here, so replays and hashes stay stable. Nothing is earned
// for refused or overridden nudges, and none while he is at his
// limit: the nudge entry points already stop at the refuse band, so
// a thought heard there never reaches these calls.
import { STRAIN_REFUSE } from "../rules/mind.ts";
import { WELL_HP_SHARE, XP_DAY, addXp } from "../rules/parasite.ts";
import type { SimEvent } from "./events.ts";
import type { ActorState, SimState } from "./state.ts";

// Adds xp for the voice and says so when it gains a level. Nothing
// is earned while there is no living host (dead, or adrift).
export function earnXp(state: SimState, amount: number, events: SimEvent[]): void {
  const host = state.actors[0];
  const parasite = state.parasite;
  if (!host || host.dead || parasite.adrift) return;
  if (addXp(parasite, amount) > 0) {
    events.push({ type: "note", actor: host.id, text: `The voice grows stronger. (level ${parasite.level})` });
  }
}

// A day survived with the host alive and well: at least half his
// health, and his head clear enough to listen. Called at noon.
export function parasiteDaily(state: SimState, host: ActorState, events: SimEvent[]): void {
  const well = host.needs.hp >= host.needs.maxHp * WELL_HP_SHARE && host.mind.strain < STRAIN_REFUSE;
  if (well) earnXp(state, XP_DAY, events);
}
