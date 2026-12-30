// Strain break / harmonise (E-4 list, overnight): the two ends of
// living with the voice. Kept at refusing strain too long, the host
// breaks — he drops what he is doing, the pressure vents, and he
// notices the shape of it. Left in peace under a headache for half
// a day, head and voice harmonise: strain heals faster and his
// suspicion fades faster, until the strain pounds again. Pure
// constants and formulas; sim/strain-break.ts owns mutation. No RNG.
import { STRAIN_HEADACHE, STRAIN_POUNDING, STRAIN_REFUSE } from "./mind.ts";
import type { MindState } from "./mind.ts";
import { STEPS_PER_DAY, ticksToSteps } from "./time-scale.ts";

// Break: one game hour spent awake at refusing strain (85+). The
// vent drops him to the pounding line, not to calm: relief, not a
// reset. Suspicion rises less than a full collapse (+15), and a
// break can only happen once a day, so it cannot be farmed as a
// cheap strain dump.
export const BREAK_AT = STRAIN_REFUSE;
export const BREAK_AFTER_STEPS = ticksToSteps(1); // one game hour
export const BREAK_VENT_TO = STRAIN_POUNDING;
export const BREAK_SUSPICION = 8;
export const BREAK_COOLDOWN_STEPS = STEPS_PER_DAY;

// Harmonise: half a game day under a headache (30), awake or
// asleep. While it lasts strain recovery is half again as fast
// (awake 3 -> 4.5 an hour, asleep 12 -> 18) and suspicion fades
// twice as fast (0.5 -> 1 an hour). It ends the moment strain
// reaches pounding (60).
export const HARMONISE_UNDER = STRAIN_HEADACHE;
export const HARMONISE_AFTER_STEPS = STEPS_PER_DAY / 2;
export const HARMONISE_ENDS_AT = STRAIN_POUNDING;
export const HARMONISE_RECOVERY_MULT = 1.5;
export const HARMONISE_SUSPICION_MULT = 2;

export function harmonised(mind: MindState): boolean {
  return mind.strainWatch.harmonised;
}

export function strainRecoveryMult(mind: MindState): number {
  return harmonised(mind) ? HARMONISE_RECOVERY_MULT : 1;
}

export function suspicionDecayMult(mind: MindState): number {
  return harmonised(mind) ? HARMONISE_SUSPICION_MULT : 1;
}

// Whether the break cooldown has passed at this step.
export function breakReady(mind: MindState, step: number): boolean {
  const last = mind.strainWatch.lastBreakStep;
  return last === null || step - last >= BREAK_COOLDOWN_STEPS;
}
