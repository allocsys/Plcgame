// Fast-forward (plan.md 17, 3b). Pure functions over the sim state and the
// step's events: the time scale the frame loop should run at, given the
// player's setting. Nothing here is saved or hashed; the sim step itself
// never changes length. Sleep keeps its own x8 (sim/sleep.ts).
import { LOW } from "../rules/needs.ts";
import { ALERT_HOLD_STEPS, AUTO_PACE, CALM_HP_SHARE } from "../rules/pace.ts";
import type { PaceSetting } from "../rules/pace.ts";
import type { SimEvent } from "./events.ts";
import { timeScaleFor } from "./sleep.ts";
import type { SimState } from "./state.ts";

export interface PaceState {
  setting: PaceSetting;
  // No speed-up before this sim step (set by an alert).
  alertUntil: number;
}

export function createPace(): PaceState {
  return { setting: 1, alertUntil: 0 };
}

// Events that end a fast stretch at once: danger, hurt, hunger, a death,
// someone arriving or answering, a director beat.
export function isAlert(event: SimEvent): boolean {
  switch (event.type) {
    case "needLow": case "actorSick": case "actorDied": case "collapsed":
    case "newcomerArrived": case "newcomerLeft": case "companionRefused":
    case "companionLeft": case "proposalAnswered": case "beatFired":
    case "tookOver": case "gameOver":
      return true;
    case "woke":
      return event.reason === "danger" || event.reason === "critical";
    case "actionInterrupted":
      return event.reason === "danger" || event.reason === "collapsed";
    default:
      return false;
  }
}

// Called with each step's events. An alert holds the speed-up off for a
// while and drops a fixed speed back to x1, so the player chooses to go
// fast again; "auto" simply waits out the hold.
export function noteAlerts(pace: PaceState, state: SimState, events: readonly SimEvent[]): void {
  if (!events.some(isAlert)) return;
  pace.alertUntil = state.step + ALERT_HOLD_STEPS;
  if (pace.setting !== "auto") pace.setting = 1;
}

// A calm world: a host to watch, nobody hurt, hungry, thirsty, cold or
// ill, and no voice waiting to choose a host.
export function calm(state: SimState): boolean {
  if (state.parasite.adrift) return false;
  let living = 0;
  for (const actor of state.actors) {
    if (actor.dead) continue;
    living += 1;
    const needs = actor.needs;
    if (needs.maxHp > 0 && needs.hp < needs.maxHp * CALM_HP_SHARE) return false;
    if (needs.hunger < LOW || needs.thirst < LOW || needs.warmth < LOW) return false;
    if (actor.illness > 0) return false;
  }
  return living > 0;
}

// The time scale for this frame. Sleep (everyone asleep) always wins with
// its own x8. Otherwise the player's setting applies only in a calm world,
// outside an alert hold, and with no menu open; anything else is x1.
export function paceScale(state: SimState, pace: PaceState, menuOpen: boolean): number {
  const base = timeScaleFor(state);
  if (base > 1) return base;
  if (pace.setting === 1 || menuOpen) return 1;
  if (state.step < pace.alertUntil || !calm(state)) return 1;
  return pace.setting === "auto" ? AUTO_PACE : pace.setting;
}
