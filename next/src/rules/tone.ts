// The voice's tone (plan.md 8c). Chosen once, changed only at a level
// milestone for a suspicion bump. A leaf: no imports of the other
// parasite rules, strings in and numbers out. No tone chosen (null)
// plays exactly as before tones existed.
//
//   Kind    safe and helpful thoughts fit better, Soften works better,
//           Scare works worse.
//   Cunning less suspicion gained, cheaper Hunches, Seduce works better.
//   Stern   low-will hosts take thoughts more readily, Scare works
//           better, resentment builds, Soften works worse.

export type VoiceTone = "kind" | "cunning" | "stern";
export const TONES: readonly VoiceTone[] = ["kind", "cunning", "stern"];

export const TONE_MILESTONES: readonly number[] = [3, 6, 9]; // levels that open a change
export const TONE_CHANGE_SUSPICION = 10; // the host senses the voice changing
export const KIND_ACCEPT = 0.05; // a thought that fits this well or better
export const KIND_FIT = 0.6;
export const STERN_ACCEPT = 0.08; // a host whose will is this low or lower
export const STERN_WILL = 2;
export const CUNNING_QUIET = 0.85; // x suspicion gained
export const CUNNING_HUNCH = 0.8; // x strain of a Hunch
export const STERN_RESENT = 0.5; // resentment the voice gathers per thought he takes
export const APPROACH_LEAN = 0.08; // shift to a Discovery approach

export function toneOf(value: unknown): VoiceTone | null {
  return TONES.find((t) => t === value) ?? null;
}

// Extra odds that he takes a thought as his own.
export function toneAccept(tone: VoiceTone | null, fit: number, will: number): number {
  if (tone === "kind") return fit >= KIND_FIT ? KIND_ACCEPT : 0;
  if (tone === "stern") return will <= STERN_WILL ? STERN_ACCEPT : 0;
  return 0;
}

// Factor on suspicion the voice gains.
export function toneQuiet(tone: VoiceTone | null): number {
  return tone === "cunning" ? CUNNING_QUIET : 1;
}

// Factor on the strain of one kind of nudge.
export function toneStrain(tone: VoiceTone | null, kind: string): number {
  return tone === "cunning" && kind === "hunch" ? CUNNING_HUNCH : 1;
}

// Resentment the voice gathers when a thought lands.
export function toneResent(tone: VoiceTone | null): number {
  return tone === "stern" ? STERN_RESENT : 0;
}

// Shift to a Discovery approach's odds.
export function toneLean(tone: VoiceTone | null, approach: string): number {
  if (tone === "kind") return approach === "soften" ? APPROACH_LEAN : approach === "scare" ? -APPROACH_LEAN : 0;
  if (tone === "cunning") return approach === "seduce" ? APPROACH_LEAN : 0;
  if (tone === "stern") return approach === "scare" ? APPROACH_LEAN : approach === "soften" ? -APPROACH_LEAN : 0;
  return 0;
}

// Whether the tone may be set now. The first choice is free (nothing
// is chosen yet); after that it takes a milestone level passed since
// the last choice.
export function canChangeTone(current: VoiceTone | null, chosenAt: number, level: number): boolean {
  if (current === null) return true;
  return TONE_MILESTONES.some((m) => m > chosenAt && m <= level);
}

// How the hero's inner thought reads in each tone, by act. Unknown
// acts and no tone fall back to the plain wording the caller holds.
const WORDING: Readonly<Record<VoiceTone, Readonly<Record<string, string>>>> = {
  kind: {
    go: "It would be good to go over there.",
    do: "It would be kind to see to that.",
    make: "I could make something useful.",
    use: "That might help us, if I use it.",
    sleep: "A rest would do me good.",
    suggest: "Perhaps they would like a hand.",
    invite: "They look lost. I should hear them out.",
  },
  cunning: {
    go: "There is something over there worth a look.",
    do: "That is worth my while.",
    make: "I have a notion what to make.",
    use: "I know just how to use that.",
    sleep: "I should rest while I can.",
    suggest: "They could be put to use.",
    invite: "It does no harm to hear them out.",
  },
  stern: {
    go: "Get over there. Now.",
    do: "That has to be done. I will do it.",
    make: "I must make something. No more waiting.",
    use: "Use it. Stop dithering.",
    sleep: "Enough. I rest.",
    suggest: "They will do their share.",
    invite: "I will hear them out, and decide.",
  },
};

export function toneThought(tone: VoiceTone | null, act: string, plain: string): string {
  return tone === null ? plain : WORDING[tone][act] ?? plain;
}

export function cleanToneAt(value: unknown, level: number): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : 1;
  return Math.min(Math.max(1, n), Math.max(1, level));
}
