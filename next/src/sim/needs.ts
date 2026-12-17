// The needs/health system: every step, each living actor's needs drain (or
// recover, asleep) at the old per-tick rates rescaled per step, empty needs
// damage HP, fed and watered actors regenerate, exhaustion collapses the
// actor into sleep where they stand, and zero HP kills (plan.md Slice 2;
// rules in rules/needs.ts).
//
// Ambient warmth runs on a neutral sky until weather and seasons port in
// Slice 3: spring daylight from the step count, no chill, wetness, clothing
// or fire. The inputs are already shaped for those systems to fill in.

import type { NeedsInputs } from "../rules/needs.ts";
import {
  COLLAPSE_STEPS,
  LOW,
  WAKE_GRACE_STEPS,
  NEED_NAMES,
  clampNeed,
  damagePerTick,
  daylightAtStep,
  deathCause,
  needDeltasPerTick,
  regenPerStep,
} from "../rules/needs.ts";
import { perStep } from "../rules/time-scale.ts";
import { interruptAction } from "./actions.ts";
import type { SimEvent } from "./events.ts";
import type { ActorState, SimState } from "./state.ts";

// Inputs the sim can already supply. Moving is a live moveTo order; the
// rest stay neutral until their systems port.
function needsInputs(state: SimState, actor: ActorState): NeedsInputs {
  return {
    sleeping: actor.asleep,
    moving: actor.order?.kind === "moveTo",
    daylight: daylightAtStep(state.step),
    // Collapse sleep is rough ground (the default) until beds and shelter
    // land in S2-T4/T8 and restQuality comes from where they sleep.
  };
}

// Wake a collapsed actor (collapse timer out, or an order came in).
export function wakeActor(actor: ActorState, events: SimEvent[]): void {
  if (!actor.asleep) return;
  actor.asleep = false;
  actor.collapseStepsLeft = 0;
  actor.collapseGraceSteps = WAKE_GRACE_STEPS;
  events.push({ type: "woke", actor: actor.id });
}

export function updateNeeds(state: SimState, events: SimEvent[]): void {
  for (const actor of state.actors) {
    if (actor.dead) continue;
    const needs = actor.needs;
    const before = { ...needs };
    const inputs = needsInputs(state, actor);

    const deltas = needDeltasPerTick(inputs);
    for (const name of NEED_NAMES) {
      needs[name] = clampNeed(needs[name] + perStep(deltas[name]));
    }

    // Damage from empty needs; otherwise regen when fed, watered and warm.
    const damage = damagePerTick(needs, inputs);
    if (damage > 0) {
      needs.hp = Math.max(0, needs.hp - perStep(damage));
    } else {
      needs.hp = Math.min(needs.maxHp, needs.hp + regenPerStep(needs, inputs));
    }

    for (const name of NEED_NAMES) {
      if (before[name] >= LOW && needs[name] < LOW) {
        events.push({ type: "needLow", actor: actor.id, need: name, value: needs[name] });
      }
    }

    if (needs.hp <= 0) {
      actor.dead = true;
      actor.asleep = false;
      actor.collapseStepsLeft = 0;
      interruptAction(actor, "died", events);
      actor.order = null;
      events.push({ type: "actorDied", actor: actor.id, cause: deathCause(needs, inputs) });
      continue;
    }

    // Exhaustion: collapse and sleep where they stand (old advance()).
    // Proper sleep, beds and waking rules land in S2-T8.
    if (actor.collapseGraceSteps > 0) actor.collapseGraceSteps -= 1;
    if (!actor.asleep && needs.energy <= 0 && actor.collapseGraceSteps <= 0) {
      interruptAction(actor, "collapsed", events);
      actor.order = null;
      actor.asleep = true;
      actor.collapseStepsLeft = COLLAPSE_STEPS;
      events.push({ type: "collapsed", actor: actor.id });
    } else if (actor.asleep && actor.collapseStepsLeft > 0) {
      actor.collapseStepsLeft -= 1;
      if (actor.collapseStepsLeft <= 0) wakeActor(actor, events);
    }
  }
}
