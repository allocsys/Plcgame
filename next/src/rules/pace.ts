// Fast-forward settings (plan.md 17, 3b): the player's speed choice. The
// sim step never changes length; a faster setting only runs more fixed
// steps per real second (the same mechanism as the sleep speed-up in
// rules/time-scale.ts), so determinism is untouched. Leaf module.

export const PACES = [1, 2, 4, 8] as const;
export type FixedPace = (typeof PACES)[number];
// "auto" runs at AUTO_PACE while the world is calm and at 1 otherwise.
export type PaceSetting = FixedPace | "auto";

export const AUTO_PACE: FixedPace = 4;
// After an alert the speed-up stays off for this many sim steps
// (30 s of game time at 20 steps a second).
export const ALERT_HOLD_STEPS = 600;
// A person below this share of health is not a calm moment.
export const CALM_HP_SHARE = 0.6;

const ORDER: readonly PaceSetting[] = [1, 2, 4, 8, "auto"];

// The next setting when the player taps the control: 1, 2, 4, 8, auto, 1.
export function nextPace(setting: PaceSetting): PaceSetting {
  const at = ORDER.indexOf(setting);
  return ORDER[(at + 1) % ORDER.length] as PaceSetting;
}

// Unknown input becomes 1 (never a fast start from a bad value).
export function cleanPace(value: unknown): PaceSetting {
  return ORDER.includes(value as PaceSetting) ? (value as PaceSetting) : 1;
}
