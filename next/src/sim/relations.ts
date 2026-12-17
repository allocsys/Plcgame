// Relations in the sim (plan.md Slice 4, S4-T3): applying bond
// events, recording conduct (charisma mask included), ration
// policy setting/judging at shared meals, food sharing, and the
// per-tick party upkeep (time together, grievance decay, mood
// drift, daily exposure). Numbers live in rules/bonds.ts and
// rules/conduct.ts, ported from engine/actors/bond.js,
// conduct.js and character/mood.js.

import type { PersonLike } from "../rules/bonds.ts";
import {
  MOOD_START, charisma, clamp, hasTrait, moodAfterTick, moodTarget,
  relAfterEvent,
} from "../rules/bonds.ts";
import type { ConductContext, RationPolicy } from "../rules/conduct.ts";
import {
  CONDUCT_EVENTS, conductLabel, grievanceFactor, justified, maskShare,
  perceivedConduct, shareOutShares,
} from "../rules/conduct.ts";
import { CAMP_RANGE } from "../rules/companions.ts";
import { waterCap } from "../rules/items.ts";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK, dayAtStep } from "../rules/time-scale.ts";
import { weatherCodeAtStep } from "../rules/weather.ts";
import { nearLitFire } from "./context.ts";
import type { SimEvent } from "./events.ts";
import { countOf, readyFoodCount, readyFoodItem, transferItem } from "./inventory.ts";
import { nextFloat } from "./rng.ts";
import type { ActorState, SimState } from "./state.ts";
import { companionsOf, heroOf, livingParty } from "./state.ts";

export const personOf = (actor: ActorState): PersonLike => ({
  traits: actor.traits, background: actor.background, stats: actor.stats,
});
export const heroPerson = (state: SimState): PersonLike => {
  const hero = heroOf(state);
  return hero ? personOf(hero) : { traits: [], background: "", stats: {
    int: 3, intuition: 3, strength: 3, endurance: 3, dex: 3, will: 3 } };
};

export function applyRelEvent(actor: ActorState, kind: string, scale = 1): void {
  actor.rel = relAfterEvent(actor.rel, kind, scale);
}

const note = (events: SimEvent[], actor: ActorState | null, text: string): void => {
  events.push({ type: "note", actor: actor?.id ?? null, text });
};

// Record one conduct event (old recordConduct): the score moves
// in full; companions feel a selfish act scaled by (1 - mask)
// while charisma covers it. A justified choice costs nothing.
export function recordConduct(
  state: SimState,
  kind: string,
  ctx: ConductContext & { targets?: ActorState[] } = {},
  events: SimEvent[] = [],
): { delta: number; justified: boolean } {
  const def = CONDUCT_EVENTS[kind];
  if (!def) return { delta: 0, justified: false };
  if (def.d < 0 && justified(kind, ctx)) return { delta: 0, justified: true };
  const conduct = state.conduct;
  const labelBefore = conductLabel(conduct);
  const delta = clamp(def.d, -12, 6);
  conduct.score = clamp(conduct.score + delta, 0, 100);
  const mask = delta < 0 ? maskShare(conduct, charisma(heroPerson(state))) : 0;
  if (delta < 0) conduct.masked = clamp(conduct.masked - delta * mask, 0, 40);
  else conduct.masked = clamp(conduct.masked - delta * 0.5, 0, 40);
  const felt = delta * (1 - mask);
  const hero = heroOf(state);
  const targets = (ctx.targets ?? companionsOf(state))
    .filter((c) => !c.dead && c.fate !== "deserted" && c !== hero);
  for (const c of targets) {
    if (delta < 0) {
      c.rel.grievance = clamp(
        c.rel.grievance - felt * 1.4 * grievanceFactor(personOf(c), kind, ctx), 0, 100);
    } else {
      c.rel.grievance = clamp(
        c.rel.grievance - delta * (hasTrait(personOf(c), "loyal") ? 2.2 : 1.4), 0, 100);
    }
    c.rel.bond = clamp(c.rel.bond + felt * 0.35, 0, 100);
  }
  if (kind === "promiseKept") for (const c of targets) applyRelEvent(c, "promiseKept", 0.5);
  if (kind === "promiseBroken") {
    for (const c of targets) applyRelEvent(c, "brokenPromise", 0.5 * (1 - mask));
  }
  if (kind === "leftBehind") {
    for (const c of targets) applyRelEvent(c, "leftBehind", 0.5 * (1 - mask));
  }
  const labelAfter = conductLabel(conduct);
  if (labelAfter !== labelBefore) {
    note(events, null, `The party now reads the hero as ${labelAfter}.`);
  } else if (kind === "promiseBroken") note(events, null, "A promise to the party was broken.");
  else if (kind === "leftBehind") note(events, null, "Someone was left behind.");
  else if (kind === "rescueCompanion") note(events, null, "The hero put the party first.");
  return { delta, justified: false };
}

// Set the sharing policy (old setRation): declaring is words, not
// conduct -- judged once at the next shared meal under it, so
// toggling farms nothing. Returns objector names.
export function setRationPolicy(
  state: SimState, policy: RationPolicy, events: SimEvent[],
): string[] {
  const changed = state.ration !== policy;
  const from = state.ration;
  state.ration = policy;
  const objectors = companionsOf(state)
    .filter((c) => policy === "heroFirst" &&
      (c.rel.bond < 55 || c.rel.grievance > 20 || c.traits.includes("fairMinded")))
    .map((c) => c.name);
  if (changed && livingParty(state).length > 1) {
    state.conduct.pending = policy;
    state.conduct.pendingFrom = from;
  }
  if (changed) {
    note(events, null, `Rations from now on: ${
      policy === "equal" ? "equal shares" : policy === "need" ? "by need" : "hero first"}.${
      objectors.length ? ` ${objectors.join(" and ")} ${objectors.length > 1 ? "are" : "is"} not pleased.` : ""}`);
  }
  return objectors;
}

export interface RationResult { shares: number[]; ignored: number[] }

// Apply a sharing (old applyRation): pending policy judged once
// here, hero-first shorting judged per meal (not per companion),
// fair shares warm bond, estranged companions may take more.
export function applyRation(
  state: SimState,
  total: number,
  needKind: "hunger" | "thirst",
  events: SimEvent[],
  opts: {
    ateFirst?: boolean; heroNeed?: number;
    compNeeds?: Record<number, number>;
  } = {},
): RationResult {
  const party = livingParty(state);
  const hero = heroOf(state);
  const shares = shareOutShares(
    state.ration, total, party.map((a) => a.needs[needKind]));
  if (!(total > 0) || !hero) return { shares, ignored: [] };
  const heroNeed = opts.heroNeed ?? hero.needs[needKind];
  const needOf = (c: ActorState): number => opts.compNeeds?.[c.id] ?? c.needs[needKind];
  const shareOf = (c: ActorState): number => shares[party.indexOf(c)] ?? 0;
  const companions = party.slice(1);
  const conduct = state.conduct;
  if (conduct.pending && conduct.pending !== state.ration) {
    conduct.pending = null;
    conduct.pendingFrom = null;
  }
  if (conduct.pending && companions.length &&
      (conduct.pending === "heroFirst" || companions.some((c) => shareOf(c) > 0))) {
    const pending = conduct.pending;
    const pendingFrom = conduct.pendingFrom;
    conduct.pending = null;
    conduct.pendingFrom = null;
    // heroFirst penalty judged every time; a fair bonus is reform
    // only (away from heroFirst, owed, once a day): no toggle farm.
    const today = dayAtStep(state.step);
    if (pending === "heroFirst" ||
        (pendingFrom === "heroFirst" && conduct.owed && conduct.policyDay !== today)) {
      if (pending !== "heroFirst") {
        conduct.policyDay = today;
        conduct.owed = false;
      }
      const res = recordConduct(state,
        pending === "heroFirst" ? "rationHeroFirst"
          : pending === "need" ? "rationNeed" : "rationEqual",
        { heroNeed, compNeed: Math.min(...companions.map(needOf)) }, events);
      if (pending === "heroFirst" && res.delta < 0) conduct.owed = true;
    }
  }
  const shorted = state.ration === "heroFirst"
    ? companions.filter((c) => needOf(c) < 40 &&
        (shareOf(c) < (shares[0] ?? 0) || opts.ateFirst))
    : [];
  const unjustified = shorted.filter(
    (c) => !justified("feedSelfFirst", { heroNeed, compNeed: needOf(c) }));
  if (unjustified.length) {
    const res = recordConduct(state, "feedSelfFirst", {
      targets: unjustified, heroNeed,
      compNeed: Math.min(...unjustified.map(needOf)),
    }, events);
    if (res.delta < 0) conduct.owed = true;
  }
  const ignored: number[] = [];
  for (const c of companions) {
    if (!unjustified.includes(c) && shareOf(c) > 0) applyRelEvent(c, "sharedMeal", 0.5);
    const pIgnore = clamp(
      (45 - c.rel.bond) / 150 + c.rel.grievance / 200 -
        (c.traits.includes("loyal") ? 0.1 : 0),
      0, 0.6,
    );
    if (pIgnore > 0 && nextFloat(state) < pIgnore) ignored.push(c.id);
  }
  return { shares, ignored };
}

export interface MealSnapshot {
  pool: number;
  heroNeed: number;
  compNeeds: Record<number, number>;
  packBefore: Record<string, number>;
}

// Snapshot before an eat/drink completes: ready pool and needs as
// they stood, so rationing judges who was worst off (#175/#179).
export function mealSnapshot(
  state: SimState, eater: ActorState, needKind: "hunger" | "thirst",
): MealSnapshot {
  const packBefore: Record<string, number> = {};
  for (const item of Object.keys(eater.inv)) packBefore[item] = countOf(eater, item);
  return {
    pool: readyFoodCount(eater),
    heroNeed: heroOf(state)?.needs[needKind] ?? 80,
    compNeeds: Object.fromEntries(
      companionsOf(state).map((c) => [c.id, c.needs[needKind]])),
    packBefore,
  };
}

const nearParty = (state: SimState, actor: ActorState): ActorState[] =>
  livingParty(state).filter((c) => c !== actor &&
    Math.abs(c.x - actor.x) + Math.abs(c.y - actor.y) <= 2);

// Eating/drinking beside the party is a shared meal (old doact):
// the hero's meal shares the ready pool out under the policy and
// surplus portions move; a companion's meal warms bond and shares
// surplus one each. Personal packs, no common stock.
export function applySharedMeal(
  state: SimState,
  eater: ActorState,
  actionId: string,
  before: MealSnapshot,
  events: SimEvent[],
): void {
  if (livingParty(state).length < 2) return;
  const needKind = actionId === "eat" ? "hunger" : "thirst";
  const near = nearParty(state, eater);
  if (!near.length) return;
  const eaten = Object.keys(before.packBefore).find(
    (k) => countOf(eater, k) < (before.packBefore[k] ?? 0)) ?? null;
  if (eater === heroOf(state)) {
    const { shares, ignored } = applyRation(
      state, actionId === "eat" ? before.pool : near.length + 1, needKind, events,
      { ateFirst: true, heroNeed: before.heroNeed, compNeeds: before.compNeeds });
    if (actionId !== "eat") return;
    const party = livingParty(state);
    for (const c of near) {
      let share = shares[party.indexOf(c)] ?? 0;
      if (ignored.includes(c.id)) share += 1; // they take more
      const food = readyFoodItem(eater, eaten);
      if (share > 0 && food) {
        const moved = transferItem(eater, c, food, share);
        if (moved) note(events, c, `${c.name} takes their share (${moved} ${food}).`);
      }
    }
  } else {
    applyRelEvent(eater, "sharedMeal", 0.5);
    if (actionId === "eat" && before.pool > near.length) {
      for (const c of near) {
        const food = readyFoodItem(eater, eaten);
        if (food && transferItem(eater, c, food, 1)) {
          note(events, eater, `${eater.name} shares ${food} with ${c.name}.`);
        }
      }
    }
  }
}

// Hero feeds a companion from their own pack (dialogue "feed" /
// crisis share): up to two ready portions and a clean drink.
// Sharing nothing is not sharing. Returns what moved.
export function shareSuppliesWith(
  state: SimState, companion: ActorState, events: SimEvent[], maxFood = 2,
): { food: number; water: number } {
  const hero = heroOf(state);
  if (!hero) return { food: 0, water: 0 };
  let food = 0;
  while (food < maxFood) {
    const item = readyFoodItem(hero);
    if (!item) break;
    food += transferItem(hero, companion, item, 1);
  }
  let water = 0;
  if (hero.water.clean > 0 &&
      waterCap(companion.inv) > companion.water.clean + companion.water.dirty) {
    hero.water.clean -= 1;
    companion.water.clean += 1;
    water = 1;
  }
  if (food || water) {
    note(events, companion, `You share supplies with ${companion.name}.`);
  }
  return { food, water };
}

// Per-tick party upkeep at old-tick boundaries: time together
// near the hero warms bond daily, grievances cool, mood drifts
// toward its target, and at dawn charisma's mask may slip.
export function updateRelations(state: SimState, events: SimEvent[]): void {
  if (state.step === 0 || state.step % STEPS_PER_OLD_TICK !== 0) return;
  const hero = heroOf(state);
  const party = livingParty(state);
  const companions = companionsOf(state);
  if (hero && party.length > 1) {
    for (const c of companions) {
      if (Math.abs(c.x - hero.x) + Math.abs(c.y - hero.y) > CAMP_RANGE) continue;
      c.rel.together += 1;
      if (c.rel.together % 24 === 0) applyRelEvent(c, "timeTogether");
    }
    for (const c of companions) {
      if (c.rel.grievance > 0) {
        c.rel.grievance = clamp(
          c.rel.grievance - (c.traits.includes("loyal") ? 0.02 : 0.01), 0, 100);
      }
    }
  }
  const weather = weatherCodeAtStep(state.seed, state.step);
  for (const actor of party) {
    const isHero = actor === hero;
    const bond = isHero
      ? (companions.length
        ? companions.reduce((n, c) => n + c.rel.bond, 0) / companions.length
        : undefined)
      : actor.rel.bond;
    actor.mood = moodAfterTick(actor.mood ?? MOOD_START, moodTarget({
      weather,
      fire: nearLitFire(state, actor.x, actor.y) !== null,
      party: party.length,
      bond,
      grievance: isHero ? undefined : actor.rel.grievance,
      sharedMeal: isHero
        ? companions.some((c) => c.rel.meals > 0)
        : actor.rel.meals > 0,
      conduct: party.length > 1 ? perceivedConduct(state.conduct) : undefined,
      traits: actor.traits,
      dog: state.dog.state === "tamed",
      injury: actor.injury,
      illness: actor.illness,
      needs: actor.needs,
    }));
  }
  // Daily exposure (old exposureCheck): chance rises with the
  // masked amount and the sharpest companion's intelligence.
  if (state.step % STEPS_PER_DAY === 0 && party.length > 1 && state.conduct.masked > 0) {
    const sharpest = Math.max(3, ...companions.map((c) => c.stats.int));
    const p = clamp(state.conduct.masked / 60 + (sharpest - 3) * 0.03, 0, 0.8);
    if (nextFloat(state) < p) {
      state.conduct.masked = 0;
      state.conduct.exposures += 1;
      note(events, null,
        "Your companions have seen through the fine words: the mask slips, and it will not cover you again.");
    }
  }
}
