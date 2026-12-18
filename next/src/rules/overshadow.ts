// Overshadow (plan.md 8c): emergency control of a carrier for a few
// seconds, through the direct command layer, with no accept or resist.
// Carriers only; the hero only on the Partner path. It spends a lot of
// focus, has a cooldown, adds suspicion, and leaves the one taken
// remembering a blackout gap and paying strain afterwards. Use it to
// pull a carrier out of a boar's path or grab the fire in time.
// Leaf: numbers and small formulas; the sim owns the effect.
import { STEPS_PER_DAY } from "./time-scale.ts";

export const OVERSHADOW_FOCUS = 40; // a lot of the pool (the cap starts at 40)
export const OVERSHADOW_STEPS = 150; // 5-10 seconds is 100-200 steps
export const OVERSHADOW_COOLDOWN_STEPS = STEPS_PER_DAY / 2; // half a day between takings
export const OVERSHADOW_SUSPICION = 15; // on the one taken
export const OVERSHADOW_STRAIN = 20; // he pays this when it lets go

// The direct orders the voice may give while it holds him.
const ORDERS: readonly string[] = ["moveTo", "interact", "use", "doAction", "stop"];

export function overshadowOrder(kind: string): boolean {
  return ORDERS.includes(kind);
}

export interface OvershadowAsk {
  carrier: boolean; // a full carrier of the voice
  hero: boolean; // the host himself
  partner: boolean; // the host is on the Partner path
  focus: number;
  sinceLast: number | null; // steps since the last taking, null if never
  holding: boolean; // already holding this one (a follow-up order)
}

// Why he cannot be taken now, or null when he can. A follow-up order
// while the voice still holds him is free.
export function overshadowRefusal(ask: OvershadowAsk): string | null {
  if (ask.hero ? !ask.partner : !ask.carrier) {
    return ask.hero ? "he has not let the voice in" : "only a carrier can be taken";
  }
  if (ask.holding) return null;
  if (ask.sinceLast !== null && ask.sinceLast < OVERSHADOW_COOLDOWN_STEPS) return "the voice needs to rest";
  if (!(ask.focus >= OVERSHADOW_FOCUS)) return "the voice has no focus to spare";
  return null;
}
