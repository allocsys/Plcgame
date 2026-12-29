// Host residue tick (E-2, rules/residue.ts): a living former
// host carries the voice's hangover for a few days after a leap.
// Once a day it sours him a little and decays; when it runs out
// he is himself again. Deterministic: day-gated, no RNG.
import {
  RESIDUE_DECAY_DAY, RESIDUE_GRIEVANCE_DAY, RESIDUE_MOOD_DAY,
} from "../rules/residue.ts";
import { dayAtStep } from "../rules/time-scale.ts";
import type { SimEvent } from "./events.ts";
import type { ActorState, SimState } from "./state.ts";

export interface HostResidue { until: number; strength: number; day: number }

export const residueOf = (actor: ActorState): HostResidue | null =>
  actor.hostResidue && actor.hostResidue.strength > 0 ? actor.hostResidue : null;

// Save cleaning (sim/save.ts): junk/absent = no residue, which is
// also what every old save loads as.
export function cleanHostResidue(actor: ActorState): void {
  const r = actor.hostResidue as Partial<HostResidue> | undefined;
  const ok = r && [r.until, r.strength, r.day].every(
    (n) => typeof n === "number" && Number.isFinite(n));
  if (!ok || (r.strength as number) <= 0) delete actor.hostResidue;
  else actor.hostResidue = {
    until: r.until as number,
    strength: Math.min(16, Math.max(0, r.strength as number)),
    day: r.day as number,
  };
}

export function updateHostResidue(state: SimState, events: SimEvent[]): void {
  const day = dayAtStep(state.step);
  for (const actor of state.actors) {
    const residue = residueOf(actor);
    if (!residue || actor.dead) continue;
    if (state.step >= residue.until || residue.strength <= 0) {
      delete actor.hostResidue;
      events.push({ type: "note", actor: actor.id,
        text: `${actor.name} shakes off the last of the voice's residue. ` +
          `He is himself again.` });
      continue;
    }
    if (residue.day === day) continue;
    residue.day = day;
    residue.strength = Math.max(0, residue.strength - RESIDUE_DECAY_DAY);
    actor.mood = Math.max(0, actor.mood - RESIDUE_MOOD_DAY);
    actor.rel.grievance = Math.min(100, actor.rel.grievance + RESIDUE_GRIEVANCE_DAY);
    if (residue.strength <= 0) {
      delete actor.hostResidue;
      events.push({ type: "note", actor: actor.id,
        text: `${actor.name} shakes off the last of the voice's residue. ` +
          `He is himself again.` });
    }
  }
}
