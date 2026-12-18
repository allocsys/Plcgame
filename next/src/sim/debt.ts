// Debt in the sim (plan.md 8c, P7e-3b). Once a game hour, a host who
// knows the voice and is hurt or low may ask it for an answer (one ask a
// day, open a few hours). Any thought he takes while the ask is open is
// a favor: no strain, and it builds debt. We can collect on the debt
// (command `collect`): a guaranteed-accept thought, paid for in debt,
// suspicion and his mood; collect too often and he turns Hostile.
// Numbers live in rules/debt.ts. No RNG here.
import { clamp } from "../rules/bonds.ts";
import {
  ASK_WINDOW_STEPS, askNeeded, collectRefusal, debtAfterCollect, debtAfterFavor,
  knowsVoice, sourAfterCollect, turnsHostile, COLLECT_MOOD, COLLECT_SUSPICION,
} from "../rules/debt.ts";
import { HOSTILE_SUSPICION } from "../rules/discovery.ts";
import { STEPS_PER_OLD_TICK, dayAtStep } from "../rules/time-scale.ts";
import { startPath } from "./discovery-costs.ts";
import type { SimEvent } from "./events.ts";
import { gainSuspicion } from "./parasite.ts";
import type { ActorState, SimState } from "./state.ts";

export const ASK_LINE = "He frowns at nothing. \"What should I do?\"";
export const FAVOR_LINE = "He leans on the voice, and it feels like a debt.";
export const COLLECT_LINE = "The voice calls in what he owes. He does it, and resents it.";
export const SOUR_LINE = "Enough. He will not be ordered about by a voice in his head.";

const note = (events: SimEvent[], actor: ActorState, text: string): void => {
  events.push({ type: "note", actor: actor.id, text });
};

// Once a game hour: an old ask closes, and a new one may open.
export function updateDebt(state: SimState, events: SimEvent[]): void {
  if (state.step === 0 || state.step % STEPS_PER_OLD_TICK !== 0) return;
  const host = state.actors[0];
  const parasite = state.parasite;
  if (!host || host.dead || parasite.adrift) return;
  if (parasite.ask !== null && state.step - parasite.ask >= ASK_WINDOW_STEPS) parasite.ask = null;
  const day = dayAtStep(state.step);
  if (parasite.ask !== null || parasite.askDay === day) return;
  if (host.asleep || !knowsVoice(host.mind.path)) return;
  if (!askNeeded(host.needs.hp / host.needs.maxHp, host.mood)) return;
  parasite.ask = state.step;
  parasite.askDay = day;
  note(events, host, ASK_LINE);
}

// Is he asking right now? Only the host asks.
export const isAsking = (state: SimState, actor: ActorState): boolean =>
  state.parasite.ask !== null && actor === state.actors[0];

// A thought he took while asking: a favor. Closes the ask.
export function answerFavor(state: SimState, events: SimEvent[]): void {
  const host = state.actors[0];
  const parasite = state.parasite;
  parasite.ask = null;
  parasite.debt = debtAfterFavor(parasite.debt);
  if (host) note(events, host, FAVOR_LINE);
}

// Why the voice cannot collect through this nudge, or null.
export function collectBlocked(state: SimState, actor: ActorState, kind: string): string | null {
  if (actor !== state.actors[0] || state.parasite.adrift) return "only the host owes the voice";
  return collectRefusal({ path: actor.mind.path, debt: state.parasite.debt, asleep: actor.asleep, kind });
}

// The thought was taken as a collection: pay the debt, and he pays too.
export function collected(state: SimState, host: ActorState, events: SimEvent[]): void {
  const parasite = state.parasite;
  const mind = host.mind;
  parasite.debt = debtAfterCollect(parasite.debt);
  parasite.sour = sourAfterCollect(parasite.sour);
  host.mood = clamp(host.mood - COLLECT_MOOD, 0, 100);
  gainSuspicion(state, mind, COLLECT_SUSPICION);
  note(events, host, COLLECT_LINE);
  if (!turnsHostile(parasite.sour, mind.path)) return;
  mind.path = "hostile";
  mind.suspicion = Math.max(mind.suspicion, HOSTILE_SUSPICION);
  startPath(state, mind);
  note(events, host, SOUR_LINE);
}
