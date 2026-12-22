// Crossroads (FEEL-CHOICE): a moment where the host leans to the worse
// choice and a thought can turn him. The first is a storm on the way with
// too little wood laid in. At most one a day. Leaf module.

export interface Crossroads {
  day: number; // the day the last one opened, -1 if none yet
  live: boolean; // he is still leaning away from the wood
}

export const TURN_ACCEPT = 0.25; // added to the odds of a turning thought
export const TURN_STRAIN = 0.5; // ... and x the strain it costs him

export const startCrossroads = (): Crossroads => ({ day: -1, live: false });

// Save backfill: older saves have none.
export function cleanCrossroads(value: unknown): Crossroads {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const day = typeof raw.day === "number" && Number.isFinite(raw.day) ? Math.max(-1, Math.floor(raw.day)) : -1;
  return { day, live: raw.live === true };
}
