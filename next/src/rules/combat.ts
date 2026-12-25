// Real combat in new play (plan.md section 5). Leaf module: numbers only.
import { STEP_HZ } from "./time-scale.ts";

const steps = (seconds: number): number => Math.round(seconds * STEP_HZ);

export const STRIKE_DAMAGE = { fists: 1, knife: 2, spear: 4, bow: 3 } as const;
export const STRIKE_WINDUP = steps(0.2);
export const STRIKE_GAP = steps(0.6); // between the starts of two strikes
export const STRIKE_REACH = 1; // tiles
export const HEAVY_DAMAGE_FACTOR = 2;
export const HEAVY_GAP = steps(1.2); // the long recovery after a heavy strike
export const HEAVY_HOLD_MS = 500; // hold the button this long, then let go
export const FIGHT_SKILL_SHARE = 0.05; // damage per fighting level

export const BOW_DRAW = steps(0.5);
export const BOW_GAP = steps(1.2);
export const BOW_AIM_SLACK = 0.1; // tiles moved while drawing before the shot goes wide

export const DODGE_DISTANCE = 1.2; // tiles
export const DODGE_SAFE = steps(0.25);
export const DODGE_GAP = steps(1);
export const DODGE_ENERGY = 8;

export const WOLF_HEALTH = 8;
export const WOLF_WINDUP = steps(0.7);
export const WOLF_RECOVER = steps(0.8);
export const WOLF_DAMAGE = 3;
export const WOLF_LUNGE = 0.35; // how far past its reach the bite still lands
export const WOLF_INJURY_CHANCE = 0.35;
