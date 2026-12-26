// The evening talk (FLOW-3): once a day, in the middle of dusk, when two
// or more people sit within reach of a lit fire, they talk. Mood lifts a
// little, one companion's bond warms, one journal line says who talked.
// Derived, not stored: it fires on the one old-tick boundary of the day,
// so it cannot repeat. Nothing happens while anyone there is asleep, ill,
// hurt or holding a hard grievance. The day's seeded stream picks the pair.

import { relieve } from "./daimon-state.ts";
import { TOGETHER_BOND_CAP, clamp, relAfterEvent } from "../rules/bonds.ts";
import { HELP_RANGE } from "../rules/companions.ts";
import { GATHER_BOND_SCALE, GATHER_MOOD, gatherTickAtStep, talkLine } from "../rules/rhythm.ts";
import { dayAtStep, STEPS_PER_OLD_TICK } from "../rules/time-scale.ts";
import { seeded, tickAtStep, tickOfDay } from "../rules/weather.ts";
import type { SimEvent } from "./events.ts";
import { entitiesOfKind } from "./spatial.ts";
import type { ActorState, SimState } from "./state.ts";
import { livingParty } from "./state.ts";

const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number =>
  Math.hypot(a.x - b.x, a.y - b.y);

export function eveningGathering(state: SimState, events: SimEvent[]): void {
  if (state.step % STEPS_PER_OLD_TICK !== 0) return;
  if (tickOfDay(tickAtStep(state.step)) !== gatherTickAtStep(state.step)) return;
  const party = livingParty(state);
  let group: ActorState[] = [];
  for (const fire of entitiesOfKind(state, "campfire")) {
    if (!fire.lit) continue;
    const near = party.filter((p) => dist(p, fire) <= HELP_RANGE);
    if (near.length > group.length) group = near;
  }
  if (group.length < 2) return;
  const unwell = group.some((p) => p.asleep || p.injury > 0 || p.illness > 0 || p.rel.grievance >= 35);
  if (unwell) return;
  const rng = seeded(state.seed * 7919 + dayAtStep(state.step));
  const ordered = [...group].sort((a, b) => a.id - b.id);
  const a = ordered[Math.floor(rng() * ordered.length)] as ActorState;
  const rest = ordered.filter((p) => p !== a);
  const b = rest[Math.floor(rng() * rest.length)] as ActorState;
  for (const p of group) p.mood = clamp(p.mood + GATHER_MOOD, 0, 100);
  const hero = state.actors[0];
  const friend = [a, b].find((p) => p !== hero);
  if (friend && hero && group.includes(hero)) relieve(state, friend); // a shared meal by the fire
  if (friend && friend.rel.bond < TOGETHER_BOND_CAP) friend.rel = relAfterEvent(friend.rel, "timeTogether", GATHER_BOND_SCALE);
  events.push({ type: "note", actor: a.id, text: talkLine(a, b, rng()) });
}
