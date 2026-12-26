// Real combat in new play (plan.md section 5). Leaf module: numbers only.
import { STEP_HZ } from "./time-scale.ts";

const steps = (seconds: number): number => Math.round(seconds * STEP_HZ);

export const STRIKE_DAMAGE = { fists: 1, knife: 2, spear: 4, bow: 3 } as const;
export const STRIKE_WINDUP = steps(0.2);
export const STRIKE_GAP = steps(0.6); // between the starts of two strikes
export const STRIKE_REACH = 1; // tiles
export const GAME_LUNGE = 0.6; // game starts to bolt as the blow falls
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

// Game that can be struck or shot (fish and crabs are gathered instead).
export const ANIMAL_HEALTH: Readonly<Record<string, number>> = {
  deer: 6, boar: 12, goat: 6, snake: 3, turtle: 8, bird: 2,
};

// A wounded boar stands, then rushes in a straight line: step aside or dodge.
export const BOAR_WINDUP = steps(0.7);
export const BOAR_CHARGE_STEPS = steps(0.6);
export const BOAR_CHARGE_SPEED = 7; // tiles per second
export const BOAR_HIT_RADIUS = 0.6;
export const BOAR_DAMAGE = 5;

export const WOLF_HEALTH = 8;
export const WOLF_WINDUP = steps(0.7);
export const WOLF_RECOVER = steps(0.8);
export const WOLF_DAMAGE = 3;
export const WOLF_LUNGE = 0.35; // how far past its reach the bite still lands
export const WOLF_INJURY_CHANCE = 0.35;

// Companions beside him in a fight.
export const ALLY_RANGE = 6; // tiles from him or the wolf
export const ALLY_GAP = steps(1.5); // slower strikes than the player's
export const ALLY_HURT = 0.35; // share of health under which they hang back
