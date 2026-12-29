// Balance harness (plan.md 12.3, S3-T6): headless bots that drive the
// sim through commands only, on fixed seeds, to check the starting
// targets -- an idle bot dies on day 2 to 4; a reference bot (satisfies
// the lowest need, otherwise gathers wood and forages) survives 7 days
// on at least 70% of seeds and spends 40% to 70% of waking time keeping
// itself alive.
//
// The reference bot stockpiles to a modest target (FOOD_STOCK hunger
// points of food, WOOD_STOCK wood: roughly a day of food and a couple
// of nights of fire) and idles beyond it; that idle time is the proxy
// for the building and exploring the target leaves room for. Waking
// time is split into need (drink/eat/treat/sleep travel), gather
// (forage/chop, immediate or stockpile), fire (light/stoke/cook) and
// other (idle); "keeping itself alive" is need + gather + fire.
// Decisions run every DECISION_STEPS steps and only when the actor is
// idle and awake, so a job under way is never interrupted (the same
// rule companions will use in Slice 4).
//
// Run the full 50 seeds with tools/balance-run.ts; the unit test runs
// a reduced seed set with the same assertions scaled (see
// tests/sim/balance.test.ts).

import { stockAvailable } from "../src/rules/entities.ts";
import { canStokeFuel } from "../src/rules/fire.ts";
import { FOOD, isRaw, itemDef } from "../src/rules/items.ts";
import {
  STEPS_PER_DAY,
  dayAtStep,
  tickOfDayAtStep,
  ticksToSteps,
} from "../src/rules/time-scale.ts";
import { daylightAtStep, isNightAtStep } from "../src/rules/weather.ts";
import type { Command } from "../src/sim/commands.ts";
import { countOf, rawCount } from "../src/sim/inventory.ts";
import type { ActorState, EntityState, SimState } from "../src/sim/state.ts";
import type { Difficulty } from "../src/rules/difficulty.ts";
import { enterNewPlay } from "../src/sim/enter-play.ts";
import { inLight } from "../src/sim/dark.ts";
import { addColonyTask, setStockTarget, startColony } from "../src/sim/colony.ts";
import { setNightPreset } from "../src/sim/colony-night.ts";
import { allocateId, createState, makeActor } from "../src/sim/state.ts";
import { startVillage } from "../src/sim/village-start.ts";
import { step } from "../src/sim/step.ts";

export const BALANCE_SEEDS: readonly number[] = Array.from({ length: 50 }, (_, i) => i + 1);
export const HORIZON_DAYS = 7;
export const DECISION_STEPS = 20;

// Reference-bot policy constants. These are the bot, not the game:
// tuning to the targets changes game constants, never these, so runs
// stay comparable before and after a tuning pass.
export const NEED_AT = 45; // satisfy thirst/hunger below this
export const WARM_AT = 50; // tend the fire below this warmth
export const SLEEP_ENERGY_AT = 30; // sleep below this energy, or at night
export const FOOD_STOCK = 60; // hunger points of food to keep in the pack
export const WOOD_STOCK = 8; // wood to keep in the pack
export const STOKE_BELOW_TICKS = 9; // top the fire up below this fuel

export type Category = "need" | "gather" | "fire" | "other";

export interface BotResult {
  seed: number;
  survived: boolean;
  deathDay: number | null;
  deathCause: string | null;
  deathStep: number | null;
  stepsRun: number;
  wakingSteps: number;
  sleepSteps: number;
  categorySteps: Record<Category, number>;
  // (need + gather + fire) / waking, 0..1.
  survivalShare: number;
  finalNeeds: { hunger: number; thirst: number; warmth: number; energy: number; hp: number };
  commandsIssued: number;
}

export interface BalanceSummary {
  seeds: number;
  idleDeathDays: (number | null)[];
  idleMedianDeathDay: number | null;
  idleMinDeathDay: number | null;
  idleMaxDeathDay: number | null;
  referenceSurvived: number;
  referenceSurvivalShare: number;
  // Mean over seeds of each bot's survival share of waking time.
  meanSurvivalShare: number;
  minSurvivalShare: number;
  maxSurvivalShare: number;
  categoryShares: Record<Category, number>;
}

function hero(state: SimState): ActorState {
  const actor = state.actors[0];
  if (!actor) throw new Error("state has no hero");
  return actor;
}

function result(
  seed: number,
  state: SimState,
  actor: ActorState,
  deathStep: number | null,
  waking: number,
  sleeping: number,
  categories: Record<Category, number>,
  commands: number,
): BotResult {
  const survival = categories.need + categories.gather + categories.fire;
  return {
    seed,
    survived: deathStep === null,
    deathDay: deathStep === null ? null : dayAtStep(deathStep),
    deathCause: deathStep === null ? null : actor.deathCause ?? null,
    deathStep,
    stepsRun: state.step,
    wakingSteps: waking,
    sleepSteps: sleeping,
    categorySteps: categories,
    survivalShare: waking > 0 ? survival / waking : 0,
    finalNeeds: { ...actor.needs },
    commandsIssued: commands,
  };
}

// The idle bot: no commands ever. It collapses from exhaustion and
// sleeps where it stands, as any actor does, but never eats, drinks
// or lights a fire.
export function runIdleBot(seed: number, days: number = HORIZON_DAYS): BotResult {
  const state = createState(seed);
  const actor = hero(state);
  const horizon = days * STEPS_PER_DAY;
  let waking = 0;
  let sleeping = 0;
  let deathStep: number | null = null;
  while (state.step < horizon && !actor.dead) {
    if (actor.asleep) sleeping += 1;
    else waking += 1;
    step(state, []);
    if (actor.dead && deathStep === null) deathStep = state.step;
  }
  return result(seed, state, actor, deathStep, waking, sleeping,
    { need: 0, gather: 0, fire: 0, other: waking }, 0);
}

interface Bot {
  category: Category;
  // Entity the last order failed on, skipped for a while so one
  // unreachable tree cannot stall the bot forever.
  avoidId: number;
  avoidUntilStep: number;
}

function nearest(
  state: SimState,
  actor: ActorState,
  bot: Bot,
  ok: (e: EntityState) => boolean,
): EntityState | null {
  let best: EntityState | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const e of state.entities) {
    if (!ok(e)) continue;
    if (e.id === bot.avoidId && state.step < bot.avoidUntilStep) continue;
    const d = Math.hypot(e.x - actor.x, e.y - actor.y);
    if (d < bestDist) {
      bestDist = d;
      best = e;
    }
  }
  return best;
}

function stocked(e: EntityState, act: string, stepNow: number): boolean {
  const stock = e.stocks[act];
  return stock !== undefined && stockAvailable(stock, act, stepNow) >= 1;
}

function foodValue(actor: ActorState): number {
  let value = 0;
  for (const item of FOOD) {
    const gain = itemDef(item)?.eat?.gain ?? 0;
    value += gain * countOf(actor, item) * (isRaw(item) ? 0.8 : 1);
  }
  return value;
}

// The food to eat now: best non-raw first (FOOD is eat-first order),
// raw only when there is nothing else.
function foodToEat(actor: ActorState): string | null {
  for (const item of FOOD) {
    if (!isRaw(item) && countOf(actor, item) > 0) return item;
  }
  for (const item of FOOD) {
    if (countOf(actor, item) > 0) return item;
  }
  return null;
}

function litFire(state: SimState): EntityState | null {
  return state.entities.find((e) => e.kind === "campfire" && e.lit) ?? null;
}

// One decision: the next command and its time category, or null to
// idle (the build/explore proxy) until the next decision.
function decide(
  state: SimState,
  actor: ActorState,
  bot: Bot,
  direct = false,
): { command: Command; category: Category } | null {
  const id = actor.id;
  const needs = actor.needs;
  const tick = tickOfDayAtStep(state.step);
  const night = isNightAtStep(state.step);
  const duskSoon = tick >= 12 && daylightAtStep(state.step) < 0.85;
  const fire = litFire(state);
  const wood = countOf(actor, "wood");

  const forage = (category: Category) => {
    const target = nearest(state, actor, bot, (e) =>
      (e.kind === "bush" || e.kind === "tree" || e.kind === "swamp") &&
      stocked(e, "forage", state.step));
    return target
      ? { command: { kind: "interact", actor: id, target: target.id, action: "forage" } as Command, category }
      : null;
  };
  const chop = (category: Category) => {
    const target = nearest(state, actor, bot, (e) =>
      e.kind === "tree" && stocked(e, "chop", state.step));
    return target
      ? { command: { kind: "interact", actor: id, target: target.id, action: "chop" } as Command, category }
      : null;
  };
  const lightFire = () => {
    const dead = nearest(state, actor, bot, (e) => e.kind === "campfire" && !e.lit);
    if (dead) {
      return { command: { kind: "interact", actor: id, target: dead.id, action: "fire" } as Command, category: "fire" as Category };
    }
    return { command: { kind: "craft", actor: id, recipe: "campfire" } as Command, category: "fire" as Category };
  };
  const stoke = () =>
    fire
      ? { command: { kind: "interact", actor: id, target: fire.id, action: "stoke" } as Command, category: "fire" as Category }
      : null;

  // New play: the dark kills, so light comes before anything else.
  if (direct && night && !inLight(state, actor)) {
    if (fire && wood >= 1) return { command: { kind: "moveTo", actor: id, x: fire.x, y: fire.y }, category: "fire" };
    const job = wood >= 2 ? lightFire() : chop("fire");
    if (job) return job;
  }

  // Treat injury/illness before it bleeds or sickens further.
  if ((actor.injury >= 1 || actor.illness >= 2) && countOf(actor, "herbs") > 0) {
    return { command: { kind: "use", actor: id, item: "herbs" }, category: "need" };
  }

  // Lowest need first (plan.md 12.3): thirst, then hunger, then warmth.
  if (needs.thirst < NEED_AT) {
    if (actor.water.clean + actor.water.dirty > 0) {
      return { command: { kind: "doAction", actor: id, action: "drink" }, category: "need" };
    }
    const water = nearest(state, actor, bot, (e) => e.kind === "water");
    if (water) {
      return { command: { kind: "interact", actor: id, target: water.id, action: "drink" }, category: "need" };
    }
  }
  if (needs.hunger < NEED_AT) {
    const food = foodToEat(actor);
    if (food && !isRaw(food)) {
      return { command: { kind: "use", actor: id, item: food }, category: "need" };
    }
    if (rawCount(actor) > 0 && fire) {
      return { command: { kind: "interact", actor: id, target: fire.id, action: "cook" }, category: "fire" };
    }
    if (food && needs.hunger < 25) {
      return { command: { kind: "use", actor: id, item: food }, category: "need" };
    }
    const job = forage("need");
    if (job) return job;
    if (food) return { command: { kind: "use", actor: id, item: food }, category: "need" };
  }

  // Warmth and the coming night: a lit fire before dark, stoked for
  // the night, wood chopped when there is none to light one with.
  const wantFire = needs.warmth < WARM_AT || duskSoon || night;
  if (wantFire && !fire) {
    if (wood >= 2) return lightFire();
    const job = chop("fire");
    if (job) return job;
  }
  if (fire && wood >= 1 && canStokeFuel(fire.fuelSteps) &&
      fire.fuelSteps < ticksToSteps(STOKE_BELOW_TICKS) && (duskSoon || night || needs.warmth < WARM_AT)) {
    const job = stoke();
    if (job) return job;
  }
  // Cook raw food while a fire burns, rather than eating it raw.
  if (rawCount(actor) > 0 && fire) {
    return { command: { kind: "interact", actor: id, target: fire.id, action: "cook" }, category: "fire" };
  }

  // Sleep at night or when tired, beside the fire when there is one.
  if (night || needs.energy < SLEEP_ENERGY_AT) {
    // Bank the fire first so it sees him through.
    if (direct && fire && wood >= 1 && canStokeFuel(fire.fuelSteps)) {
      const job = stoke();
      if (job) return job;
    }
    if (fire && Math.hypot(fire.x - actor.x, fire.y - actor.y) > 1.2) {
      return { command: { kind: "moveTo", actor: id, x: fire.x, y: fire.y }, category: "need" };
    }
    return { command: { kind: "sleep", actor: id }, category: "need" };
  }

  // Otherwise gather: food to the stock target, then wood.
  if (foodValue(actor) < FOOD_STOCK) {
    const job = forage("gather");
    if (job) return job;
  }
  if (wood < WOOD_STOCK) {
    const job = chop("gather");
    if (job) return job;
  }
  return null;
}

// The scripted player (plan.md 13): the reference bot's choices in new
// play, walking there with the stick as a thumb would. Pathfinding takes
// over for one decision when the straight line gets him nowhere.
function thumb(state: SimState, actor: ActorState, choice: Command, last: { x: number; y: number }): Command {
  const goal = choice.kind === "interact" ? state.entities.find((e) => e.id === choice.target)
    : choice.kind === "moveTo" ? choice : null;
  if (!goal) return choice;
  const dx = goal.x - actor.x;
  const dy = goal.y - actor.y;
  const stuck = Math.hypot(actor.x - last.x, actor.y - last.y) < 0.2 && actor.order?.kind === "steer";
  last.x = actor.x;
  last.y = actor.y;
  if (stuck || Math.hypot(dx, dy) <= 1.5) return choice;
  return { kind: "steer", actor: actor.id, dx, dy, run: false };
}

export function runScriptedPlayer(
  seed: number, days: number = HORIZON_DAYS, difficulty: Difficulty = "normal",
): BotResult {
  return runReferenceBot(seed, days, true, difficulty);
}

export function runReferenceBot(
  seed: number, days: number = HORIZON_DAYS, direct = false, difficulty: Difficulty = "normal",
): BotResult {
  const state = createState(seed);
  if (direct) enterNewPlay(state);
  state.parasite.difficulty = difficulty;
  const last = { x: -1, y: -1 };
  const actor = hero(state);
  const horizon = days * STEPS_PER_DAY;
  const bot: Bot = { category: "other", avoidId: -1, avoidUntilStep: 0 };
  const categories: Record<Category, number> = { need: 0, gather: 0, fire: 0, other: 0 };
  let waking = 0;
  let sleeping = 0;
  let commands = 0;
  let deathStep: number | null = null;
  while (state.step < horizon && !actor.dead) {
    let pending: Command[] = [];
    const idle = !actor.asleep && (!actor.order || actor.order.kind === "steer") && !actor.action;
    const warned = direct && state.darkSteps === 1; // he drops what he is doing
    if ((idle && state.step % DECISION_STEPS === 0) || warned) {
      const choice = decide(state, actor, bot, direct);
      if (choice) {
        pending = [direct ? thumb(state, actor, choice.command, last) : choice.command];
        bot.category = choice.category;
        commands += 1;
      } else {
        bot.category = "other";
        // Nothing to do: let go of the stick.
        if (actor.order?.kind === "steer") pending = [{ kind: "steer", actor: actor.id, dx: 0, dy: 0, run: false }];
      }
    }
    if (actor.asleep) sleeping += 1;
    else {
      waking += 1;
      categories[idle && pending.length === 0 ? "other" : bot.category] += 1;
    }
    const events = step(state, pending);
    for (const event of events) {
      if (event.type === "interactFailed") {
        bot.avoidId = event.target;
        bot.avoidUntilStep = state.step + 2000;
      }
      if (event.type === "commandRejected" || event.type === "pathFailed") {
        bot.category = "other";
      }
    }
    if (actor.dead && deathStep === null) deathStep = state.step;
  }
  return result(seed, state, actor, deathStep, waking, sleeping, categories, commands);
}

export function summarize(idle: BotResult[], reference: BotResult[]): BalanceSummary {
  const deathDays = idle.map((r) => r.deathDay);
  const known = deathDays.filter((d): d is number => d !== null).sort((a, b) => a - b);
  const median = known.length === 0 ? null
    : known.length % 2 === 1 ? (known[(known.length - 1) / 2] as number)
    : ((known[known.length / 2 - 1] as number) + (known[known.length / 2] as number)) / 2;
  const shares = reference.map((r) => r.survivalShare);
  const waking = reference.reduce((n, r) => n + r.wakingSteps, 0);
  const categoryShares = { need: 0, gather: 0, fire: 0, other: 0 } as Record<Category, number>;
  for (const r of reference) {
    for (const c of ["need", "gather", "fire", "other"] as Category[]) {
      categoryShares[c] += waking > 0 ? r.categorySteps[c] / waking : 0;
    }
  }
  return {
    seeds: reference.length,
    idleDeathDays: deathDays,
    idleMedianDeathDay: median,
    idleMinDeathDay: known[0] ?? null,
    idleMaxDeathDay: known[known.length - 1] ?? null,
    referenceSurvived: reference.filter((r) => r.survived).length,
    referenceSurvivalShare: reference.length
      ? reference.filter((r) => r.survived).length / reference.length
      : 0,
    meanSurvivalShare: shares.length ? shares.reduce((a, b) => a + b, 0) / shares.length : 0,
    minSurvivalShare: shares.length ? Math.min(...shares) : 0,
    maxSurvivalShare: shares.length ? Math.max(...shares) : 0,
    categoryShares,
  };
}

export function runBalance(seeds: readonly number[] = BALANCE_SEEDS): {
  idle: BotResult[];
  reference: BotResult[];
  summary: BalanceSummary;
} {
  const idle = seeds.map((seed) => runIdleBot(seed));
  const reference = seeds.map((seed) => runReferenceBot(seed));
  return { idle, reference, summary: summarize(idle, reference) };
}

// ---- Colony manager bot (C-5) --------------------------------------
// The scripted manager: village start, household filled to `size`
// with kin-packed work colonists, a declared task list + wood stock
// target, roster one watch / one threshold / rest dusk, then hands
// off for `days`. Comparable to the direct scripted player: host
// survival over 7 days at normal, plus household alive count.
export interface ManagerResult {
  seed: number; size: number; hostAlive: boolean;
  hostDeathDay: number | null; deathCause: string | null;
  alive: number; household: number;
}
export function runManagerBot(
  seed: number, size: 3 | 6 = 3, days: number = HORIZON_DAYS,
  opts: { attritionGuard?: boolean } = {}, // C-6 prep option
): ManagerResult {
  const state = createState(seed);
  enterNewPlay(state);
  state.parasite.difficulty = "normal";
  const host = hero(state);
  startVillage(state, []);
  for (let i = state.actors.length; i < size; i++) {
    const a = makeActor(allocateId(state), null, "companion",
      host.x + (i % 3) - 1, host.y + Math.floor(i / 3), 1.9, `P${i}`);
    a.stance = "work";
    a.inv = { wood: 2, dried: 1 };
    a.tools = { knife: 40 };
    state.actors.push(a);
  }
  const household = state.actors.slice(0, size);
  startColony(state, host.id);
  if (opts.attritionGuard) state.colony!.attritionGuard = true;
  setStockTarget(state, "chop", "wood", 8 * size, 8);
  setStockTarget(state, "cook", "cooked", 3 * size, 7);
  setStockTarget(state, "fish", "fish", 3 * size, 6);
  setStockTarget(state, "forage", "berries", 6 * size, 5);
  addColonyTask(state, "stoke", 9);
  addColonyTask(state, "fire", 8);
  household.forEach((a, i) =>
    setNightPreset(state, a.id, i === 1 ? "watch" : i === 2 ? "threshold" : "dusk"));
  let hostDeathStep: number | null = null;
  const horizon = days * STEPS_PER_DAY;
  while (state.step < horizon && household.some((a) => !a.dead)) {
    step(state, []);
    if (host.dead && hostDeathStep === null) hostDeathStep = state.step;
  }
  return {
    seed, size, hostAlive: !host.dead,
    hostDeathDay: hostDeathStep === null ? null : dayAtStep(hostDeathStep),
    deathCause: host.dead ? host.deathCause || null : null,
    alive: household.filter((a) => !a.dead).length,
    household: size,
  };
}
