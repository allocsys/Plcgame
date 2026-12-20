// The echo bank in play (ECHOES-2): for the host only, a thought or a
// revelation on a banked domain lands easier and costs less strain, and a
// new host starts with half of what the voice learned about food. Pure
// apart from inheritEchoFood and foldEchoFood. No RNG.

import { echoFitBonus, echoStrainFactor, domainOfAct, domainOfSkill, foldFood, inheritFood } from "../rules/echo-use.ts";
import type { EchoDomain } from "../rules/echo-bank.ts";
import type { NudgeAct } from "../rules/mind.ts";
import type { ActorState, SimState } from "./state.ts";

const isHost = (state: SimState, actor: ActorState): boolean => actor.id === state.actors[0]?.id;

function bankOf(state: SimState, domain: EchoDomain | null): number | undefined {
  return domain === null ? undefined : state.parasite.echo.skills[domain];
}

const clampFit = (fit: number): number => Math.max(0, Math.min(1, fit));

// His idea of a nudge, eased by what the voice has learned about it.
export function echoFit(state: SimState, actor: ActorState, act: NudgeAct, fit: number): number {
  if (!isHost(state, actor)) return fit;
  return clampFit(fit + echoFitBonus(bankOf(state, domainOfAct(act))));
}

// x strain for a nudge on a banked domain.
export function echoStrain(state: SimState, actor: ActorState, act: NudgeAct): number {
  return isHost(state, actor) ? echoStrainFactor(bankOf(state, domainOfAct(act))) : 1;
}

// A revelation (Insight on a skill, Hunch on a recipe's craft) clicks
// sooner on a banked domain.
export function echoReveal(state: SimState, actor: ActorState, skill: unknown, fit: number): number {
  if (!isHost(state, actor)) return fit;
  return clampFit(fit + echoFitBonus(bankOf(state, domainOfSkill(skill))));
}

// The voice enters a new host: he starts with half of what it learned
// about food. His own tries soon outweigh it.
export function inheritEchoFood(state: SimState, to: ActorState): void {
  const echo = state.parasite.echo;
  to.mind.forage.memory = inheritFood(echo.food, state.step);
  echo.foodAt = state.step; // what he was just given is not folded back in
}

// Once an hour: what the host learned about food since the last fold.
export function foldEchoFood(state: SimState, host: ActorState): void {
  const echo = state.parasite.echo;
  foldFood(echo.food, host.mind.forage.memory, echo.foodAt, state.step);
  echo.foodAt = state.step;
}
