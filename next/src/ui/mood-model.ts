// Hero mood model (moved out of escape-model.ts, RESCUE-1): the
// mood value, band and named effects the HUD renders.

import { activeEffects, effectDef, moodBandFx } from "../rules/mood.ts";
import type { ActorState, SimState } from "../sim/state.ts";

export interface MoodModel {
  value: number;
  band: string;
  effects: { kind: string; label: string; good: boolean; why: string; ticksLeft: number }[];
  lastRest: number | null;
}

export function moodModel(state: SimState, actor: ActorState): MoodModel {
  return {
    value: Math.round(actor.mood),
    band: moodBandFx(actor.mood).kind,
    effects: activeEffects(actor.effects, state.step).map((e) => {
      const def = effectDef(e.kind);
      return {
        kind: e.kind, label: def?.label ?? e.kind, good: def?.good ?? true,
        why: def?.why ?? "",
        ticksLeft: Math.max(0, Math.ceil((e.untilStep - state.step) / 750)),
      };
    }),
    lastRest: actor.lastRest,
  };
}
