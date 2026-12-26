// The comfort setting (plan.md section 7, rule 7): a plain label in
// place of the screen distortion of a takeover. Set by app/prefs.ts.
import { distortion } from "../sim/daimon-state.ts";
import type { SimState } from "../sim/state.ts";

export const comfort = { plain: false };

export const screenDistortion = (state: SimState): ReturnType<typeof distortion> =>
  comfort.plain ? null : distortion(state);

export const plainLabel = (state: SimState): string =>
  comfort.plain && distortion(state) ? "It is bending what you sense" : "";
