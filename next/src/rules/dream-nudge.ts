// Whispered dreams (plan.md 8c): nudging a sleeping host costs half
// the strain and half the suspicion and lands more easily. The thought
// waits and lands on waking as an urge, then fades after a few game
// hours. One dream a night. Too many dreams in a row trip the odd-dream
// tell. Leaf: numbers and small formulas, the sim owns the effect.
// (Not the passive night dreams of rules/dreams.ts: those are flavour.)
import { ticksToSteps } from "./time-scale.ts";

export const DREAM_STRAIN = 0.5; // x strain
export const DREAM_SUSPICION = 0.5; // x suspicion gained
export const DREAM_ACCEPT = 0.15; // added to the odds he takes it
export const DREAM_WINDOW_STEPS = ticksToSteps(4); // the urge lasts this long after he wakes
export const DREAM_GAP_STEPS = ticksToSteps(12); // one dream a night
export const DREAM_TELL_AT = 3; // dreams in a short run that look odd
export const DREAM_TELL_SUSPICION = 2; // each dream past that
export const DREAM_FADE_PER_DAY = 1; // the count falls by this each day

// Kinds of thought a sleeper can be given: ones that become an act on
// waking. Sleep, suggest, invite, hush and the revelations are not
// dreams.
const DREAMABLE: readonly string[] = ["go", "do", "make", "use"];

export function dreamable(kind: string): boolean {
  return DREAMABLE.includes(kind);
}

// Why a dream cannot be given now, or null when it can.
export function dreamRefusal(kind: string, sinceLast: number | null): string | null {
  if (!dreamable(kind)) return "that cannot be dreamed";
  if (sinceLast !== null && sinceLast < DREAM_GAP_STEPS) return "he has dreamed enough tonight";
  return null;
}

// Dreams in a run that has gone on past the point of looking natural.
export function dreamsOdd(dreams: number): boolean {
  return dreams >= DREAM_TELL_AT;
}

export function fadeDreams(dreams: number): number {
  return Math.max(0, dreams - DREAM_FADE_PER_DAY);
}
