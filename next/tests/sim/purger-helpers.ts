// Shared setup for the Purger tests (P7g-2).
import assert from "node:assert/strict";
import { XP_AT } from "../../src/rules/parasite.ts";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

export type Events = ReturnType<typeof step>;

export const rejected = (events: Events): string[] =>
  events.flatMap((e) => e.type === "commandRejected" ? [e.reason] : []);
export const notes = (events: Events): string[] =>
  events.flatMap((e) => e.type === "note" ? [e.text] : []);

export function levelTo(state: SimState, level: number): void {
  state.parasite.xp = XP_AT[level - 1] ?? 0;
  state.parasite.level = level;
}

export function party(seed: number, make: (seed: number) => SimState = createState): { state: SimState; host: ActorState; crew: [ActorState, ActorState] } {
  const state = make(seed);
  const host = state.actors[0] as ActorState;
  step(state, [
    { kind: "recruit", actor: host.id, candidate: 0 },
    { kind: "recruit", actor: host.id, candidate: 1 },
  ]);
  const crew = state.actors.slice(1) as [ActorState, ActorState];
  assert.equal(crew.length, 2);
  return { state, host, crew };
}

export const makeCarrier = (mate: ActorState): void => {
  mate.mind.infection.stage = "carrier";
  mate.mind.infection.sinceStep = 0;
};

export const hourAt = (state: SimState, hours: number): void => {
  state.step = hours * STEPS_PER_OLD_TICK;
};

// A sharp, wary man.
export function keen(who: ActorState): void {
  who.stats.intuition = 5;
  who.traits = ["wary"];
}

// A hunt under way: crew[0] hunts, crew[1] is a carrier, the player knows.
export function hunting(seed: number): ReturnType<typeof party> {
  const p = party(seed);
  keen(p.crew[0]);
  makeCarrier(p.crew[1]);
  const purger = p.state.parasite.purger;
  purger.hunter = p.crew[0].id;
  purger.known = true;
  return p;
}
