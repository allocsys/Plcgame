// Daily rhythm (FLOW-3): the day as work, a meal and talk at the fire,
// then sleep. Phase comes from the game time of day alone (leaf module,
// pure, no RNG); sim/rhythm.ts turns it into jobs and sim/evening.ts into
// the evening talk.

import { SEASONS, seasonAtTick, tickAtStep, tickOfDay } from "./weather.ts";

export type Phase = "dawn" | "work" | "midday" | "dusk" | "night";

// Hours since dawn. Dusk is the last DUSK_LEN hours before night falls
// (which moves with the season); midday is a fixed spell in the middle.
export const DAWN_END = 2;
export const MIDDAY_FROM = 5;
export const MIDDAY_TO = 9;
export const DUSK_LEN = 3;

export const nightFromAtStep = (step: number): number =>
  SEASONS[seasonAtTick(tickAtStep(step))].nightFrom;

export function phaseAt(step: number): Phase {
  const h = tickOfDay(tickAtStep(step));
  const nightFrom = nightFromAtStep(step);
  if (h >= nightFrom) return "night";
  if (h >= nightFrom - DUSK_LEN) return "dusk";
  if (h < DAWN_END) return "dawn";
  if (h >= MIDDAY_FROM && h < MIDDAY_TO) return "midday";
  return "work";
}

// The hour of the evening talk: the middle of dusk, always a whole tick.
export const gatherTickAtStep = (step: number): number => nightFromAtStep(step) - 2;

// Scores: above routine work and the role-biased fallbacks, below needs.
export const MIDDAY_BONUS = 8; // forage, hunt, gather
export const MIDDAY_ACTS: readonly string[] = ["forage", "hunt", "gather"];
export const DUSK_HOME_SCORE = 62;
export const SIT_SCORE = 61;
export const SUPPER_SCORE = 69;
export const SUPPER_BELOW = 85; // hunger under this: sits down to eat
export const TURN_IN_SCORE = 60;
export const GATHER_MOOD = 2; // once per evening, so capped by nature
export const GATHER_BOND_SCALE = 2;

interface Talker { name: string; traits: readonly string[] }
const has = (p: Talker, ...traits: string[]): boolean => traits.some((t) => p.traits.includes(t));

// One journal line for the evening, chosen by the pair's traits.
export function talkLine(a: Talker, b: Talker, roll: number): string {
  const pair: [Talker, Talker][] = [[a, b], [b, a]];
  for (const [x, y] of pair) {
    if (has(x, "reckless") && has(y, "cautious", "wary")) {
      return `${x.name} laughs about a close call; ${y.name} listens with arms crossed, then smiles.`;
    }
  }
  if (has(a, "stubborn", "proud") && has(b, "stubborn", "proud")) {
    return `${a.name} and ${b.name} argue over whose way is better, and both end up grinning.`;
  }
  for (const [x, y] of pair) {
    if (has(x, "loyal")) return `${x.name} says it is good to be here with ${y.name}.`;
  }
  for (const [x, y] of pair) {
    if (has(x, "pragmatic")) return `${x.name} talks through tomorrow's work with ${y.name}.`;
  }
  for (const [x, y] of pair) {
    if (has(x, "fairMinded")) return `${x.name} sorts out who carries what tomorrow, and ${y.name} does not mind.`;
  }
  for (const [x, y] of pair) {
    if (has(x, "cautious", "wary")) return `${x.name} watches the dark beyond the fire while ${y.name} talks.`;
  }
  return roll < 0.5
    ? `${a.name} and ${b.name} trade stories about home.`
    : `${a.name} and ${b.name} sit quietly, watching the fire.`;
}
