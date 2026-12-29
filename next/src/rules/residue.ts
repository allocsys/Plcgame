// Host residue (E-2): what the voice leaves in a living former
// host after a leap — not the taint floor a new host starts with
// (rules/taint.ts), but the old host's own hangover. He remembers
// being ridden: mood sours, grievance grows, he talks (belief
// gossip), and the voice finds him harder to re-enter until it
// fades. Leaf: numbers in, answers out; sim/host-residue.ts ticks.
import { STEPS_PER_DAY } from "./time-scale.ts";

export const RESIDUE_BASE = 6; // strength from any living hand-over
export const RESIDUE_MAX = 16; // cap, with taint added on top
export const RESIDUE_DECAY_DAY = 2; // strength lost per day
export const RESIDUE_MOOD_DAY = 2; // mood lost per day while it lasts
export const RESIDUE_GRIEVANCE_DAY = 1; // grievance gained per day
export const RESIDUE_UNCANNY = 3; // belief he carries as a witness
export const RESIDUE_SIGNS = 2; // signs he starts with (hunt level)

// Strength from the taint the voice carried out of him.
export function residueStrength(taintResidueFloor: number): number {
  return Math.min(RESIDUE_MAX, RESIDUE_BASE + Math.max(0, taintResidueFloor));
}

// Whole days it lasts: strength 6-11 -> 3 days, 12-16 -> 4 days
// (decay 2/day reaches zero inside the last day).
export function residueDays(strength: number): number {
  return 2 + Math.floor(Math.max(0, strength) / 6);
}

export function residueUntil(step: number, strength: number): number {
  return step + residueDays(strength) * STEPS_PER_DAY;
}

// Leap-back penalty while residue lasts: up to -16% odds.
export function residueLeapFactor(strength: number): number {
  return 1 - Math.min(RESIDUE_MAX, Math.max(0, strength)) / 100;
}
