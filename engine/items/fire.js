// Fire and wood costs: what a fire, shelter, signal or rack costs in wood, how long
// fires burn, stoking, and the carried torch.
import { isInt } from "../core/util.js";

// A lit torch is carried fire: s.torchUntil is when it burns out (0 = none lit). It lights the dark like a
// small fire and keeps predators at a quarter of their risk, but rain and sleep put it out (tick()).
export const TORCH_TICKS = 10;

export const torchLit = s => isInt(s.torchUntil) && s.torchUntil > s.time;

export const WOOD = { fire: 2, shelter: 4, signal: 10, spear: 1, stoke: 1, rack: 4 };

export const FIRE_TICKS = 20, FIRE_TICKS_PIT = 30, SIGNAL_TICKS = 30, DRINK = 60; // a fire in a stone pit holds half again as much

// Stoking: one wood on a fire adds STOKE_TICKS of burning (a fire never holds more than FIRE_TICKS). A fire next to you with FIRE_LOW ticks or
// fewer left is stoked by the engine on its own when you carry wood and are awake, with no command and no AI call.
export const STOKE_TICKS = 10, FIRE_LOW = 6;
