// The needs/health system: every step, each living actor's needs drain (or
// recover, asleep) at the old per-tick rates rescaled per step, empty needs
// damage HP, fed and watered actors regenerate, exhaustion collapses the
// actor into sleep where they stand, and zero HP kills (plan.md Slice 2;
// rules in rules/needs.ts).
//
// Ambient warmth runs on the real sky (S3-T1): seasonal daylight,
// weather chill/thirst/rest multipliers, wetness and overheating
// from rules/weather.ts, derived from seed + step. Clothing and
// shelter arrive in S3-T3/buildings, so their shares stay neutral.
// A lit campfire nearby and a carried torch warm (S2-T4).

import { hardness } from "./hardness.ts";
import { colonyBegun, rosterWakeEnergy, rosterWantsWake } from "./colony-roster.ts";
import { fleetSpeed, sparedNeed } from "./daimon-state.ts";
import type { NeedsInputs } from "../rules/needs.ts";
import {
  COLLAPSE_STEPS,
  LOW,
  MAX_NEED,
  NEED_NAMES,
  clampNeed,
  damagePerTick,
  deathCause,
  needDeltasPerTick,
  regenPerStep,
} from "../rules/needs.ts";
import {
  daylightAtStep,
  overheatingAt,
  wetChill,
  wetDeltaPerTick,
  isRaining,
  wxAtStep,
} from "../rules/weather.ts";
import { perStep } from "../rules/time-scale.ts";
import { interruptAction } from "./actions.ts";
import { perkWarmth } from "../rules/levels.ts";
import { clothesShare, garmentDef, garmentWearPerTick } from "../rules/gear.ts";
import { COLD_WAKE, CRITICAL_NEED, RESTED_ENERGY, wakeActor } from "./sleep.ts";
import { nearLitFire } from "./context.ts";
import { moodModifier } from "../rules/mood.ts";
import { coverFor } from "./camp.ts";
import { nextFloat } from "./rng.ts";
import type { SimEvent } from "./events.ts";
import type { ActorState, SimState } from "./state.ts";

// Inputs the sim can already supply. Moving is a live moveTo order; the
// rest stay neutral until their systems port.
function moodDrainRest(state: SimState, actor: ActorState):
  { drainMul: number; restMul: number } {
  return {
    drainMul: moodModifier(actor.mood, actor.effects, state.step, "drain"),
    restMul: moodModifier(actor.mood, actor.effects, state.step, "rest"),
  };
}
function needsInputs(state: SimState, actor: ActorState): NeedsInputs & { rainShare: number } {
  const wx = wxAtStep(state.seed, state.step);
  const nearFire = nearLitFire(state, actor.x, actor.y) !== null;
  const clothes = clothesShare(actor.worn, actor.gearWear);
  const cover = coverFor(state, actor);
  return {
    sleeping: actor.asleep,
    moving:
      actor.order?.kind === "moveTo" ||
      (actor.order?.kind === "interact" && !actor.action && !actor.order.arrived),
    daylight: daylightAtStep(state.step),
    chill: wx.chill,
    weatherThirstMul: wx.thirst,
    weatherRestMul: wx.rest,
    wetChill: wetChill(actor.wet ?? 0, cover.wetChillShare),
    clothingWarm: clothes.warm + perkWarmth(actor.growth),
    injury: actor.injury,
    overheating: overheatingAt(state.seed, state.step,
      { nearFire, clothingWarm: clothes.warm + perkWarmth(actor.growth), sheltered: cover.sheltered }),
    nearFire,
    torchLit: actor.torchUntilStep > state.step,
    illness: actor.illness,
    // Cover (S6-T1): shelter/hut/cave warmth, rest and weather
    // shares, capacity enforced in coverFor.
    sheltered: cover.sheltered,
    coverKeeps: cover.coverKeeps,
    restQuality: cover.restQuality,
    // Mood (S6-T1 part B): band + named effects bend drain/rest.
    ...moodDrainRest(state, actor),
    rainShare: clothes.rain, // reused by the wetness update below
  };
}

// Illness easing in sleep (old tick recover chances per old tick,
// rescaled per step; care, cover and hardship bends land with
// conditions in Slice 3).
const ILLNESS_RECOVER_PER_TICK = [0, 0.09, 0.045, 0.018];

export { wakeActor } from "./sleep.ts";

export function updateNeeds(state: SimState, events: SimEvent[]): void {
  for (const actor of state.actors) {
    if (actor.dead || actor.fate === "deserted") continue; // gone: not simulated
    const needs = actor.needs;
    const before = { ...needs };
    const inputs = needsInputs(state, actor);

    // Wetness moves after warmth reads it, as in old tickOne: rain
    // soaks at wx.wet per tick, fire or dry air dries it back.
    const wx = wxAtStep(state.seed, state.step);
    actor.wet = Math.min(
      100,
      Math.max(0, (actor.wet ?? 0) + perStep(wetDeltaPerTick(wx, {
        // Cover keeps rain off entirely (old tick.js: soak only
        // when wet weather and no cover, else dry by cover rate).
        nearFire: inputs.nearFire, sheltered: inputs.sheltered,
        rainShare: inputs.rainShare,
      }))),
    );
    // Worn garments wear down (old tick.js); at a quarter left they
    // keep only half out (rules/gear.ts wearFactor), never nothing.
    const wearRate = garmentWearPerTick({
      asleep: actor.asleep, working: actor.action !== null, weatherWet: wx.wet,
      sheltered: inputs.sheltered,
    });
    if (wearRate > 0) {
      for (const slot of ["body", "head"] as const) {
        const id = actor.worn[slot];
        const def = garmentDef(id);
        if (!id || !def) continue;
        const before = actor.gearWear[id] ?? def.life;
        actor.gearWear[id] = Math.max(0, before - perStep(wearRate));
        if (actor === state.actors[0] && before > 0 && actor.gearWear[id] === 0) {
          actor.worn[slot] = null;
          delete actor.gearWear[id];
          events.push({ type: "note", actor: actor.id, text: `Your ${def.name} falls apart.` });
          continue;
        }
        if (before > def.life / 4 && (actor.gearWear[id] as number) <= def.life / 4) {
          events.push({ type: "note", actor: actor.id,
            text: `Your ${def.name} is wearing thin; it keeps only half the cold and rain out now.` });
        }
      }
    }
    if (isRaining(wx.code)) actor.torchUntilStep = 0; // rain kills a carried torch
    const deltas = needDeltasPerTick(inputs);
    if (fleetSpeed(state, actor) !== null) deltas.energy = Math.max(0, deltas.energy);
    const spared = sparedNeed(state, actor);
    const hard = hardness(state, actor);
    for (const name of NEED_NAMES) {
      needs[name] = clampNeed(needs[name] + perStep(deltas[name] < 0 ? deltas[name] * hard : deltas[name]));
    }

    // Damage from empty needs; otherwise regen when fed, watered and warm.
    const damage = damagePerTick(spared ? { ...needs, [spared]: MAX_NEED } : needs, inputs);
    if (damage > 0) {
      needs.hp = Math.max(0, needs.hp - perStep(damage) * hard);
    } else if (needs.hp > 0) {
      needs.hp = Math.min(needs.maxHp, needs.hp + regenPerStep(needs, inputs));
    }

    for (const name of NEED_NAMES) {
      if (before[name] >= LOW && needs[name] < LOW) {
        events.push({ type: "needLow", actor: actor.id, need: name, value: needs[name] });
      }
    }

    if (needs.hp <= 0 || actor.deathCause === "age") {
      needs.hp = 0;
      actor.dead = true;
      actor.asleep = false;
      actor.collapseStepsLeft = 0;
      interruptAction(actor, "died", events);
      actor.order = null;
      const cause = actor.deathCause === "age" || actor.deathCause === "dark" || actor.deathCause === "wolf" || actor.deathCause === "boar" ? actor.deathCause : deathCause(needs, inputs);
      actor.deathCause = cause;
      events.push({ type: "actorDied", actor: actor.id, cause });
      continue;
    }

    if (actor.asleep && actor.illness > 0) {
      const chance = perStep(ILLNESS_RECOVER_PER_TICK[actor.illness] ?? 0);
      if (nextFloat(state) < chance) {
        actor.illness -= 1;
        events.push({ type: "illnessEased", actor: actor.id, illness: actor.illness });
      }
    }

    // Sleep by order (S2-T8, plan.md 12.16): wake rested, or when a
    // need hits critical. Danger and orders wake from sim/sleep.ts
    // and sim/step.ts. Collapse sleep below runs its own timer.
    if (actor.asleep && actor.order?.kind === "sleep") {
      // C-3 roster: threshold sleepers rise at WAKE_AT, dusk/watch
      // at dawn; direct mode keeps RESTED_ENERGY exactly.
      if (needs.energy >= (colonyBegun(state) ? Math.min(RESTED_ENERGY, rosterWakeEnergy(state, actor)) : RESTED_ENERGY) ||
          rosterWantsWake(state, actor)) wakeActor(actor, events, "rested");
      else if (
        needs.hunger <= CRITICAL_NEED ||
        needs.thirst <= CRITICAL_NEED ||
        needs.warmth <= (inputs.nearFire ? CRITICAL_NEED : COLD_WAKE)
      ) {
        wakeActor(actor, events, "critical");
      }
    }

    // Exhaustion: collapse and sleep where they stand (old advance()).
    if (actor.collapseGraceSteps > 0) actor.collapseGraceSteps -= 1;
    if (!actor.asleep && needs.energy <= 0 && actor.collapseGraceSteps <= 0 && spared !== "energy") {
      interruptAction(actor, "collapsed", events);
      actor.order = null;
      actor.asleep = true;
      actor.collapseStepsLeft = COLLAPSE_STEPS;
      events.push({ type: "collapsed", actor: actor.id });
    } else if (actor.asleep && actor.collapseStepsLeft > 0) {
      actor.collapseStepsLeft -= 1;
      if (actor.collapseStepsLeft <= 0) wakeActor(actor, events, "collapseEnd");
    }
  }
}
