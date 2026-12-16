// Needs constants (0 = empty, 100 = full): rates, warmth, damage and severity caps.

// ---- Needs (0 = empty, 100 = full) ----
export const MAX_NEED = 100, HP_MAX = 20, LOW = 20;

export const RATE = { hunger: 1.2, thirst: 1.5, energy: 1, sleepEnergy: 6, sleepRough: 0.5 };

export const WARM = { day: 1, night: -3, fire: 4, shelterKeeps: 0.4 }; // shelter keeps 40% of the cold; fire adds heat

export const DMG = { thirst: 2, hunger: 1, cold: 2, bleed: 1, sick: 1 }; // HP lost per tick while the cause lasts

export const MAX_LEVEL = 3; // injury and illness severity 0..3

export const REGEN_EVERY = 3, REGEN_AT = 40;

export const COLLAPSE_TICKS = 6;
