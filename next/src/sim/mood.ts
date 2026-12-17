// Mood in the sim (S6-T1 part B): per-old-tick drift toward
// the full driver target, named effect grant/expire, meals,
// milestones, the dream on waking and rare awake omens.
// Numbers and tables live in rules/mood.ts + rules/dreams.ts,
// ported from engine/character/mood.js, dreams.js and omens.js.
// Dreams/omens/milestones are the hero's journal; companions
// drift and carry effects the same way.

import { clamp, moodAfterTick } from "../rules/bonds.ts";
import { gritOf } from "../rules/character.ts";
import { perceivedConduct } from "../rules/conduct.ts";
import type { Awarded } from "../rules/dreams.ts";
import {
  awardMilestone, pickDream, pickOmen, prophecy,
} from "../rules/dreams.ts";
import { nextShipIn } from "../rules/escape.ts";
import {
  expireEffects, grantEffect, hasEffect, mealAfter, moodTargetFull,
} from "../rules/mood.ts";
import { RATE } from "../rules/needs.ts";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK, dayAtStep, ticksToSteps } from "../rules/time-scale.ts";
import {
  WEATHER, WEATHER_DAILY, isNightAtStep, seasonAtStep, seeded,
  tickAtStep, weatherCodeAtStep, weatherOfDay,
} from "../rules/weather.ts";
import { coverFor } from "./camp.ts";
import { nearLitFire, tileCodeAt } from "./context.ts";
import type { SimEvent } from "./events.ts";
import { countOf } from "./inventory.ts";
import type { ActorState, SimState } from "./state.ts";
import { companionsOf, heroOf, livingParty } from "./state.ts";

const note = (events: SimEvent[], actor: ActorState | null, text: string): void => {
  events.push({ type: "note", actor: actor?.id ?? null, text });
};

// Grant a named effect to an actor, noting the gain line once.
export function grantMood(
  state: SimState, actor: ActorState, kind: string,
  events: SimEvent[], durTicks?: number,
): void {
  const out = grantEffect(actor.effects, kind, state.step, durTicks);
  actor.effects = out.effects;
  for (const text of out.notes) note(events, actor, text);
}

// A meal eaten: variety memory plus well-fed/homesick grants
// (old Mood.ate, fed from effects-food eat).
export function moodAte(
  state: SimState, actor: ActorState, kind: string,
  wellFedTicks: number | undefined, events: SimEvent[],
): void {
  const out = mealAfter(actor.meals, kind, state.step, wellFedTicks);
  actor.meals = out.meals;
  for (const g of out.grants) grantMood(state, actor, g.kind, events, g.durTicks);
}

// Award milestones by kind (transitions the caller saw): mood
// lift plus the effect, once ever. Never once the tale is over.
export function awardMilestones(
  state: SimState, kinds: readonly string[], events: SimEvent[],
): Awarded[] {
  const hero = heroOf(state);
  if (!hero || hero.dead || state.escape.over) return [];
  const out: Awarded[] = [];
  for (const kind of kinds) {
    const res = awardMilestone(state.escape.milestones, kind, dayAtStep(state.step));
    state.escape.milestones = res.list;
    if (!res.awarded) continue;
    out.push(res.awarded);
    hero.mood = clamp(hero.mood + res.awarded.mood, 0, 100);
    note(events, hero, res.awarded.line);
    grantMood(state, hero, res.awarded.effect, events, res.awarded.effectDurTicks);
  }
  return out;
}

// Standing facts a milestone can be read off (old
// milestoneFacts), checked per old tick: in this game every
// first happens in play, and old saves backfill silently in
// parseSave, so a standing hut never re-awards.
function milestoneFacts(state: SimState): Record<string, boolean> {
  const day = dayAtStep(state.step);
  const hero = heroOf(state);
  return {
    fire: state.entities.some((e) => e.kind === "campfire" && e.lit) ||
      state.escape.signalDays.length > 0,
    shelter: state.entities.some((e) => e.kind === "shelter"),
    hut: state.entities.some((e) => e.kind === "shelter" && e.hut),
    dog: state.dog.state === "tamed",
    site: state.entities.some((e) => e.kind === "site" && e.seen),
    signal: state.escape.signalDays.length > 0 ||
      state.entities.some((e) => e.kind === "campfire" && e.signal),
    raftpart: (hero ? countOf(hero, "raftpart") > 0 : false) ||
      state.entities.some((e) => e.kind === "raft"),
    raft: state.entities.some((e) => e.kind === "raft"),
    day7: day >= 7, day30: day >= 30, day100: day >= 100,
    winter: seasonAtStep(state.step) === "winter",
  };
}

function moodContext(state: SimState, actor: ActorState) {
  const hero = heroOf(state);
  const party = livingParty(state);
  const companions = companionsOf(state);
  const isHero = actor === hero;
  const cover = coverFor(state, actor);
  const dogNear = state.dog.state === "tamed" && (state.dog.following ||
    state.entities.some((e) => e.kind === "dog" &&
      Math.hypot(e.x - actor.x, e.y - actor.y) <= 1.6));
  const raft = state.entities.some((e) => e.kind === "raft")
    ? 1 : Math.min(1, (hero ? countOf(hero, "raftpart") : 0) / 3);
  return {
    weather: weatherCodeAtStep(state.seed, state.step),
    sheltered: cover.sheltered, hut: cover.hut, bed: cover.bed,
    fire: nearLitFire(state, actor.x, actor.y) !== null,
    discoveries: state.entities.filter((e) => e.kind === "site" && e.seen).length,
    signals: state.escape.signalDays.length,
    raft,
    day: dayAtStep(state.step),
    party: party.length,
    dog: dogNear, dogName: state.dog.name,
    bond: party.length > 1
      ? isHero
        ? (companions.length
          ? companions.reduce((n, c) => n + c.rel.bond, 0) / companions.length
          : undefined)
        : actor.rel.bond
      : undefined,
    grievance: isHero ? undefined : actor.rel.grievance,
    sharedMeal: isHero
      ? companions.some((c) => c.rel.meals > 0) : actor.rel.meals > 0,
    conduct: party.length > 1 ? perceivedConduct(state.conduct) : undefined,
    losses: state.actors.filter((a) => a.dead && a !== hero).length,
    restQ: actor.lastRest ?? undefined,
    grit: gritOf(actor.stats),
    traits: actor.traits, injury: actor.injury, illness: actor.illness,
    needs: actor.needs, meals: actor.meals, effects: actor.effects,
    step: state.step,
  };
}

// The dream on waking (old dreamNotes): once a day, seeded
// from seed+day so the same night dreams the same and no sim
// dice are spent. A prophetic dream hints at the true tomorrow.
function dreamOnWake(state: SimState, hero: ActorState, events: SimEvent[]): void {
  const day = dayAtStep(state.step);
  const omens = state.escape.omens;
  if (state.escape.over || hero.dead || omens.dreamDay === day) return;
  const recent = state.escape.milestones.some((m) =>
    ["site", "signal"].includes(m.kind) && day - m.day <= 2) ||
    state.escape.signalDays.some((d) => day - d <= 1);
  const rng = seeded(state.seed * 6151 + day * 31337 + 11);
  const dream = pickDream({
    mood: hero.mood, hunger: hero.needs.hunger, thirst: hero.needs.thirst,
    illness: hero.illness, injury: hero.injury,
    dog: state.dog.state, dogName: state.dog.name,
    season: seasonAtStep(state.step),
    homesick: hasEffect(hero.effects, state.step, "homesick"),
    lonely: hasEffect(hero.effects, state.step, "lonely"),
    recentDiscovery: recent, signals: state.escape.signalDays.length,
    predatorKnown: state.predators.signDay > 0 || state.predators.met,
    intuition: hero.stats.intuition,
  }, rng);
  omens.dreamDay = day;
  omens.dreamKind = dream.kind;
  let line = dream.line;
  if (dream.kind === "omen") {
    const tomorrow = weatherOfDay(state.seed, day + 1);
    const ship = nextShipIn(state.seed, day + 1, 1);
    line = prophecy({
      intuition: hero.stats.intuition,
      weatherName: WEATHER[tomorrow].name,
      foul: ["rain", "storm", "thunder", "cold", "fog", "heat"].includes(tomorrow),
      shipIn: ship === null ? null : ship + 1,
      predator: day >= 4 && state.predators.signDay > 0,
      weatherNames: WEATHER_DAILY.map((k) => WEATHER[k].name),
    }, rng).text;
  }
  hero.mood = clamp(hero.mood + dream.mood, 0, 100);
  if (dream.clear) {
    hero.effects = hero.effects.filter((e) => e.kind !== dream.clear);
  }
  if (line) note(events, hero, line);
  if (dream.effect) {
    grantMood(state, hero, dream.effect, events, dream.effectDurTicks ?? undefined);
  }
}

// A rare omen while awake (old omenNotes): seeded from seed+
// tick, at most one in three days, none on day 1. Strange
// tracks feed the predator-sign state a day early.
const OMEN_P = 0.008;
const OMEN_GAP_DAYS = 3;
function omenTick(state: SimState, hero: ActorState, events: SimEvent[]): void {
  const day = dayAtStep(state.step);
  const omens = state.escape.omens;
  if (hero.asleep || state.escape.over || hero.dead || day < 2) return;
  if (day - omens.omenDay < OMEN_GAP_DAYS) return;
  const tick = tickAtStep(state.step);
  if (seeded(state.seed * 97 + tick * 131 + 17)() >= OMEN_P) return;
  const code = tileCodeAt(state, hero.x, hero.y);
  const tomorrow = weatherOfDay(state.seed, day + 1);
  const omen = pickOmen({
    hour: tick % 24,
    weather: weatherCodeAtStep(state.seed, state.step),
    code,
    nearWater: code === "S" || state.world.tiles.some((row, j) =>
      Math.abs(j - Math.floor(hero.y)) <= 1 &&
      [...row].some((c, i) => c === "W" && Math.abs(i - Math.floor(hero.x)) <= 1)),
    signKnown: state.predators.signDay > 0 || state.predators.met,
    shipSoon: (nextShipIn(state.seed, day, 1) ?? 99) <= 1,
    tomorrowFoul: ["rain", "storm", "thunder", "cold", "fog", "heat"].includes(tomorrow),
  }, seeded(state.seed * 271 + tick * 17 + 3));
  if (!omen) return;
  omens.omenDay = day;
  omens.omenKind = omen.kind;
  if (omen.sky) omens.skyUntilStep = state.step + STEPS_PER_DAY;
  if (omen.sign && state.predators.signDay === 0) {
    state.predators.signDay = day;
  }
  hero.mood = clamp(hero.mood + omen.mood, 0, 100);
  note(events, hero, omen.line);
  if (omen.effect) {
    grantMood(state, hero, omen.effect, events, omen.effectDurTicks ?? undefined);
  }
}

// Sleep bookkeeping every step: count the sleep, and on waking
// settle lastRest + rested/sore/warmed, then the hero's dream
// (old doact sleep tail). A doze under an old tick earns none.
function sleepTransitions(state: SimState, events: SimEvent[]): void {
  for (const actor of state.actors) {
    if (actor.dead || actor.fate) continue;
    if (actor.asleep) {
      actor.sleepSteps += 1;
      continue;
    }
    if (actor.sleepSteps <= 0) continue;
    const slept = actor.sleepSteps;
    actor.sleepSteps = 0;
    if (slept < STEPS_PER_OLD_TICK) continue;
    const cover = coverFor(state, actor);
    actor.lastRest = cover.restQuality;
    if (cover.restQuality >= 1) grantMood(state, actor, "rested", events);
    else if (cover.restQuality <= RATE.sleepRough) grantMood(state, actor, "sore", events);
    if (nearLitFire(state, actor.x, actor.y)) grantMood(state, actor, "warmed", events);
    if (actor === heroOf(state)) dreamOnWake(state, actor, events);
  }
}

// Per-old-tick mood (old Mood.age + tick tail): expire, drift,
// standing grants (chilled, feverish, lonely, warmed by the
// fire, sore from a fresh injury, homesick from a storm night
// in the open), milestones and omens.
export function updateMood(state: SimState, events: SimEvent[]): void {
  sleepTransitions(state, events);
  if (state.step === 0 || state.step % STEPS_PER_OLD_TICK !== 0) return;
  const weather = weatherCodeAtStep(state.seed, state.step);
  const day = dayAtStep(state.step);
  for (const actor of livingParty(state)) {
    const expired = expireEffects(actor.effects, state.step);
    actor.effects = expired.effects;
    for (const text of expired.notes) note(events, actor, text);
    const ctx = moodContext(state, actor);
    actor.mood = moodAfterTick(actor.mood, moodTargetFull(ctx).target);
    const fire = nearLitFire(state, actor.x, actor.y) !== null;
    if ((actor.needs.warmth < 20 ||
      (actor.wet >= 60 && ["cold", "rain", "storm", "thunder", "fog"].includes(weather))) &&
      !fire) {
      grantMood(state, actor, "chilled", events);
    }
    if (actor.illness >= 2) grantMood(state, actor, "feverish", events, 6);
    if (fire && !actor.asleep) grantMood(state, actor, "warmed", events);
    if (actor.injury > 0 && !hasEffect(actor.effects, state.step, "sore") &&
      !hasEffect(actor.effects, state.step, "rested")) {
      grantMood(state, actor, "sore", events);
    }
    if (actor.asleep && !ctx.sheltered && isNightAtStep(state.step) &&
      ["storm", "thunder"].includes(weather)) {
      grantMood(state, actor, "homesick", events);
      grantMood(state, actor, "chilled", events);
    }
    if (state.step % STEPS_PER_DAY === 0 && day >= 4 && actor.mood < 60 &&
      !ctx.dog && livingParty(state).length <= 1 &&
      !hasEffect(actor.effects, state.step, "hopeful") &&
      !hasEffect(actor.effects, state.step, "inspired")) {
      grantMood(state, actor, "lonely", events);
    }
  }
  const facts = milestoneFacts(state);
  awardMilestones(state,
    Object.keys(facts).filter((k) => facts[k]), events);
  const hero = heroOf(state);
  if (hero && !hero.dead) omenTick(state, hero, events);
}
