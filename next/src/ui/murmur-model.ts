// Quiet stretches (FEEL-PACE): when nothing has been said for a while,
// one line about him or the place, so x1 is not dead air. Warnings come
// before a need is low, leaving time to nudge; otherwise a little
// scenery, more rarely. Reads state only, never saved, no rng.
import { LOW } from "../rules/needs.ts";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK } from "../rules/time-scale.ts";
import { isNightAtStep } from "../rules/weather.ts";
import type { SimState } from "../sim/state.ts";
import { heroOf } from "../sim/state.ts";

export const QUIET_STEPS = 600; // 30 s at x1
export const SCENE_STEPS = 2400; // 2 min between scenery lines
const REPEAT_STEPS = STEPS_PER_DAY / 4; // a warning again after 6 game hours
const EARLY = LOW + 20;

const DAY_SCENES = [
  "A crow watches him from a fence post.",
  "Smoke and baking drift over from the village.",
  "Somewhere a mallet knocks on wood.",
  "He hums something he half remembers.",
  "Geese pass overhead, arguing.",
];
const NIGHT_SCENES = [
  "An owl calls from the dark.",
  "Somewhere a dog barks twice and gives up.",
  "He glances at the stars.",
];

export interface MurmurWatch {
  heard: string | undefined; // the last feed line seen
  since: number; // the step it appeared
  scene: number; // the step of the last scenery line
  said: Map<string, number>; // warning key -> step
  scenes: number;
}

export function murmurWatch(): MurmurWatch {
  return { heard: undefined, since: -1, scene: 0, said: new Map(), scenes: 0 };
}

function warnings(state: SimState): [string, string][] {
  const hero = heroOf(state);
  if (!hero) return [];
  const { hunger, thirst, warmth, energy } = hero.needs;
  const soon = (v: number) => v >= LOW && v < EARLY;
  const out: [string, string][] = [];
  if (soon(thirst)) out.push(["thirst", "His mouth is getting dry."]);
  if (soon(hunger)) out.push(["hunger", "His thoughts keep drifting to food."]);
  if (soon(warmth)) out.push(["warmth", "He rubs his arms against the chill."]);
  if (soon(energy)) out.push(["energy", "His steps are getting heavy."]);
  const fading = state.entities.some((e) =>
    e.kind === "campfire" && e.lit && e.fuelSteps < STEPS_PER_OLD_TICK * 2);
  if (fading) out.push(["fire", "The fire is burning low."]);
  // The hour and a half before dark.
  if (!isNightAtStep(state.step) && isNightAtStep(state.step + STEPS_PER_OLD_TICK * 1.5)) {
    out.push(["dusk", "The shadows are getting long."]);
  }
  return out;
}

// `heard` is the newest line in the feed, whoever wrote it.
export function murmurLine(watch: MurmurWatch, state: SimState, heard: string | undefined): string | null {
  const step = state.step;
  if (heard !== watch.heard || watch.since < 0 || step < watch.since) {
    watch.heard = heard;
    watch.since = step;
    return null;
  }
  if (step - watch.since < QUIET_STEPS) return null;
  const hero = heroOf(state);
  if (!hero || hero.dead || hero.asleep || state.parasite.adrift) return null;
  for (const [key, line] of warnings(state)) {
    const last = watch.said.get(key);
    if (last !== undefined && step >= last && step - last < REPEAT_STEPS) continue;
    watch.said.set(key, step);
    watch.since = step;
    return line;
  }
  if (step >= watch.scene && step - watch.scene < SCENE_STEPS) return null;
  const pool = isNightAtStep(step) ? NIGHT_SCENES : DAY_SCENES;
  watch.scene = watch.since = step;
  return pool[watch.scenes++ % pool.length] ?? null;
}
