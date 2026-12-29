// The `purger` command: answers to the hunter (sim/hunter.ts).
import { isPurgerAction } from "../rules/purger.ts";
import type { SimEvent } from "./events.ts";
import { answerHunter } from "./hunter.ts";
import type { SimState } from "./state.ts";

export function applyPurger(state: SimState, action: unknown, events: SimEvent[]): string | null {
  if (!isPurgerAction(action)) return "there is no such answer";
  return answerHunter(state, action, events);
}
