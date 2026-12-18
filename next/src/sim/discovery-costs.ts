// The ongoing cost of each path (plan.md section 8), paid at noon.
// Partner: corruption grows, the others whisper, and if the voice stops
// feeding him he demands more and in the end turns Hostile. Cowed:
// resentment grows and he may break. Hostile: he fasts to purge the voice.
// Only the Cowed break draws from state.rng, once a day, and only when
// the risk is above zero.

import { clamp } from "../rules/bonds.ts";
import {
  BREAK_LINE, BREAK_MOOD, BREAK_RELIEF, CORRUPT_DAY, COWED_MOOD_DAY, DEMAND_LINE, FAIL_MOOD,
  HOSTILE_SUSPICION, RESENT_DAY, RITUAL_HUNGER, RITUAL_LINE, RITUAL_MIN_HUNGER, TOUCHED_LINE,
  TOUCHED_RESPECT, TURN_LINE, breakChance, clearCosts, demandSteps, turnSteps,
} from "../rules/discovery.ts";
import type { MindState } from "../rules/mind.ts";
import type { SimEvent } from "./events.ts";
import { tryExpel } from "./expel.ts";
import { nextFloat } from "./rng.ts";
import type { ActorState, SimState } from "./state.ts";
import { companionsOf } from "./state.ts";

function note(events: SimEvent[], hero: ActorState, text: string): void {
  events.push({ type: "note", actor: hero.id, text });
}

// A new path starts with clean costs. A Partner begins fed.
export function startPath(state: SimState, mind: MindState): void {
  clearCosts(mind.discovery);
  if (mind.path === "partner") mind.discovery.fed = state.step;
}

// The voice gave him something he took (Insight, Gift, Hunch landed):
// a Partner is fed and stops demanding.
export function feedVoice(state: SimState, mind: MindState): void {
  if (mind.path !== "partner") return;
  mind.discovery.fed = state.step;
  mind.discovery.demanding = false;
}

function partnerDay(state: SimState, hero: ActorState, events: SimEvent[]): void {
  const mind = hero.mind;
  const disc = mind.discovery;
  const first = disc.corruption === 0;
  disc.corruption = clamp(disc.corruption + CORRUPT_DAY, 0, 100);
  for (const mate of companionsOf(state)) mate.rel.respect = Math.max(0, mate.rel.respect - TOUCHED_RESPECT);
  if (first) note(events, hero, TOUCHED_LINE);
  if (disc.fed === null) disc.fed = state.step;
  const unfed = state.step - disc.fed;
  if (disc.demanding && unfed >= turnSteps(disc.corruption)) {
    mind.path = "hostile";
    mind.suspicion = Math.max(mind.suspicion, HOSTILE_SUSPICION);
    disc.lastFail = state.step;
    hero.mood = clamp(hero.mood - FAIL_MOOD, 0, 100);
    startPath(state, mind);
    note(events, hero, TURN_LINE);
  } else if (!disc.demanding && unfed >= demandSteps(disc.corruption)) {
    disc.demanding = true;
    note(events, hero, DEMAND_LINE);
  }
}

function cowedDay(state: SimState, hero: ActorState, events: SimEvent[]): void {
  const mind = hero.mind;
  const disc = mind.discovery;
  disc.resentment = clamp(disc.resentment + RESENT_DAY, 0, 100);
  hero.mood = clamp(hero.mood - COWED_MOOD_DAY, 0, 100);
  const risk = breakChance(disc.resentment);
  if (risk <= 0 || nextFloat(state) >= risk) return;
  disc.resentment = clamp(disc.resentment - BREAK_RELIEF, 0, 100);
  hero.mood = clamp(hero.mood - BREAK_MOOD, 0, 100);
  mind.pending = null;
  note(events, hero, BREAK_LINE);
}

// Each fasting day he may succeed and throw the voice into a companion
// (sim/expel.ts); the rest of the day's upkeep then skips him.
function hostileDay(state: SimState, hero: ActorState, events: SimEvent[]): void {
  if (hero.needs.hunger <= RITUAL_MIN_HUNGER) return;
  hero.needs.hunger = Math.max(RITUAL_MIN_HUNGER, hero.needs.hunger - RITUAL_HUNGER);
  note(events, hero, RITUAL_LINE);
  tryExpel(state, hero, events);
}

// Called once a day at noon from the mind upkeep.
export function discoveryDaily(state: SimState, hero: ActorState, events: SimEvent[]): void {
  switch (hero.mind.path) {
    case "partner": partnerDay(state, hero, events); break;
    case "cowed": cowedDay(state, hero, events); break;
    case "hostile": hostileDay(state, hero, events); break;
    default: break;
  }
}
