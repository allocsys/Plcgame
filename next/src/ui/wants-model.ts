// What the host wants (FLOW-6, WANTS-2): his dream, his fear and whether he
// is restless, in plain words for the Voice sheet. Reads wantsOf, so before
// his first nudge it shows the same pair that will be drawn. Pure: state in,
// plain data out; it never changes state.
import { hasEffect } from "../rules/mood.ts";
import { WANT_LABEL } from "../rules/wants.ts";
import type { SimState } from "../sim/state.ts";
import { wantsOf } from "../sim/wants.ts";

export interface WantsModel {
  hasHost: boolean;
  dream: string | null; // "making things with his hands"
  fear: string | null;
  restless: boolean; // the restless mood is running
}

export function wantsModel(state: SimState): WantsModel {
  const host = state.actors[0];
  if (!host || host.dead || state.parasite.adrift) return { hasHost: false, dream: null, fear: null, restless: false };
  const wants = wantsOf(host);
  const dream = wants.find((w) => w.kind === "dream");
  const fear = wants.find((w) => w.kind === "fear");
  return {
    hasHost: true,
    dream: dream ? WANT_LABEL[dream.id] : null,
    fear: fear ? WANT_LABEL[fear.id] : null,
    restless: hasEffect(host.effects, state.step, "restless"),
  };
}
