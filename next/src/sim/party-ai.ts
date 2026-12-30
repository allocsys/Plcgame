// Companion decision loop (plan.md Slice 4, S4-T2): stances, work
// queues, delegation, group delegation, followers lending a hand
// and autonomy, ported simplified from engine/planning/party.js +
// engine/run/party.js + actors/queue.js/delegate.js/talk.js.
//
// Queue behaviour choices (Slice 4 acceptance): urgent needs go
// first between jobs (they outscore a queued job, which waits);
// a task under way is not interrupted by needs or the queue (only
// a direct order or stance change replaces it); stance and split
// orders clear the queue. Coordination is task claims: no two
// actors strip one spot, claims expire, nobody waits on a claim --
// they take the next job. Camp sense: no second fire while one
// burns within CAMP_RANGE; stoke or walk to that one instead.
//
// Companions run the same movement/action/needs/inventory code as
// the hero: a decision only sets an order (interact/moveTo/
// doAction/sleep) and a task record; sim/step.ts advances it.

import { actionDef } from "../rules/actions.ts";
import {
  CAMP_RANGE, CLAIM_TTL_STEPS, DECISION_INTERVAL_STEPS,
} from "../rules/companions.ts";
import { stockSpent } from "../rules/entities.ts";
import { FIRE_LOW, WOOD, canStokeFuel } from "../rules/fire.ts";
import { itemDef, waterCap } from "../rules/items.ts";
import { ticksToSteps } from "../rules/time-scale.ts";
import { interruptAction, startAction, validateAction } from "./actions.ts";
import type { SimEvent } from "./events.ts";
import { approachPoint } from "./interact.ts";
import { bestFood, countOf, rawCount } from "./inventory.ts";
import { mealPick } from "./meals.ts";
import { notThoughtOf } from "./hunch.ts";
import { clearMovement, startMove } from "./movement.ts";
import { wakeActor } from "./needs.ts";
import { campDuplicate } from "./camp.ts";
import { entitiesNear, entitiesOfKind, entitiesOfKinds } from "./spatial.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { findEntity } from "./state.ts";

export interface Job {
  act: string;
  score: number;
  reason: string;
  target?: number;
  x?: number;
  y?: number;
  claim?: string;
  colonyRow?: number; // task-list row, stamped by pullColonyJob
  ordered?: boolean;
  item?: string;
}

const ACT_KINDS: Readonly<Record<string, readonly string[]>> = {
  chop: ["tree"], forage: ["bush", "tree", "swamp"], hunt: ["tree"],
  gather: ["rocks"], dig: ["swamp", "water"], fish: ["water"],
  drink: ["water", "swamp"], fill: ["water", "swamp"],
  cook: ["campfire"], stoke: ["campfire"], fire: ["campfire"], boil: ["campfire"],
  checktrap: ["trap"],
  hut: ["shelter"], expand: ["shelter"], insulate: ["shelter"],
  hearth: ["firepit"], stash: ["storage"], retrieve: ["storage"],
  plant: ["garden"], harvest: ["garden"], climb: ["lookout"],
  search: ["site"], dry: ["rack"], collect: ["rack"],
};
const GATHER_ACTS = ["fish", "hunt", "forage", "chop", "gather", "dig"];
const LABELS: Record<string, string> = {
  goto: "walking", wait: "waiting", sleep: "sleeping", eat: "eating", drink: "drinking",
  fill: "fetching water", fish: "fishing", hunt: "hunting", forage: "foraging",
  chop: "chopping wood", gather: "gathering stones", dig: "digging clay",
  fire: "lighting a fire", stoke: "tending the fire", cook: "cooking",
  shelter: "building a shelter", treat: "treating wounds", make: "making gear",
  hut: "upgrading the hut", expand: "expanding the tent",
  insulate: "insulating the tent", storage: "digging a storage pit",
  stash: "stashing food", retrieve: "fetching stored food",
  firepit: "ringing a firepit", hearth: "upgrading the fireplace",
  lookout: "raising a lookout", climb: "climbing the lookout",
  garden: "clearing a garden plot", plant: "planting the garden",
  harvest: "harvesting the garden", bench: "building a workbench", kiln: "building a kiln", wellhouse: "building a well-house", mill: "building a mill",
  rack: "building a drying rack", search: "searching", repair: "mending gear",
};
export const taskLabel = (act: string): string => LABELS[act] ?? act;

export const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number =>
  Math.hypot(a.x - b.x, a.y - b.y);
export const worstNeed = (a: ActorState): number =>
  Math.min(a.needs.hunger, a.needs.thirst, a.needs.warmth, a.needs.energy);
export const readyFood = (a: ActorState): string | null =>
  Object.keys(a.inv).find((k) => {
    const def = itemDef(k);
    return def?.eat && !def.eat.cooksTo && countOf(a, k) > 0;
  }) ?? null;

// Claims held by engaged actors (hero included), fresh ones only. A
// direct hero/companion order claims its target too, so autonomy
// never doubles the player's own work.
function claimTaken(state: SimState, actor: ActorState, claim: string, target?: number): boolean {
  for (const other of state.actors) {
    if (other.id === actor.id || other.dead) continue;
    const task = other.task;
    if (task?.claim === claim && state.step - task.atStep <= CLAIM_TTL_STEPS) return true;
    if (target !== undefined) {
      if (task?.target === target && task.claim && state.step - task.atStep <= CLAIM_TTL_STEPS) return true;
      if (!task && other.order?.kind === "interact" && other.order.target === target) return true;
      if (!task && other.action?.targetId === target) return true;
    }
  }
  return false;
}

// Every target id claimTaken would refuse for this act, computed
// once per probe instead of rescanning the party (and rebuilding
// the claim string) for every candidate entity. Same refusals:
// a fresh claim naming the target, a fresh claimed task on it, or
// a taskless order/action already working it.
function claimedTargets(state: SimState, actor: ActorState, act: string): Set<number> {
  const taken = new Set<number>();
  const prefix = `${act}:`;
  for (const other of state.actors) {
    if (other.id === actor.id || other.dead) continue;
    const task = other.task;
    if (task) {
      if (state.step - task.atStep > CLAIM_TTL_STEPS) continue;
      if (task.claim?.startsWith(prefix)) {
        const id = Number(task.claim.slice(prefix.length));
        if (Number.isInteger(id)) taken.add(id);
      }
      if (task.target !== null && task.claim) taken.add(task.target);
    } else {
      if (other.order?.kind === "interact") taken.add(other.order.target);
      if (other.action?.targetId !== null && other.action?.targetId !== undefined) {
        taken.add(other.action.targetId);
      }
    }
  }
  return taken;
}

// Where the camp is: the nearest campfire (lit or dead), else the
// island start. Guard stance keeps to it; fires are lit at it.
export function campCentre(state: SimState, actor: ActorState): { x: number; y: number } {
  let best: EntityState | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const entity of entitiesOfKind(state, "campfire")) {
    const d = dist(actor, entity) - (entity.lit ? 100 : 0);
    if (d < bestDist) { bestDist = d; best = entity; }
  }
  if (best) return { x: best.x, y: best.y };
  return { x: state.world.start[0] + 0.5, y: state.world.start[1] + 0.5 };
}

export function nearestLitFire(state: SimState, from: { x: number; y: number }): EntityState | null {
  let best: EntityState | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const entity of entitiesOfKind(state, "campfire")) {
    if (!entity.lit) continue;
    const d = dist(from, entity);
    if (d < bestDist) { bestDist = d; best = entity; }
  }
  return best;
}

export interface TargetOpts {
  near?: { x: number; y: number };
  range?: number;
  together?: boolean;
  // Limit the spots considered (herb hunting: marsh and forest only).
  kinds?: readonly string[];
}

// Nearest entity this act can work on: stock not spent, not
// claimed by someone else, within range of `near` when given.
// Thinned spots are passed over for fresher ones nearby.
export function targetFor(state: SimState, actor: ActorState, act: string, opts: TargetOpts = {}): EntityState | null {
  const kinds = opts.kinds ?? ACT_KINDS[act];
  if (!kinds) return null;
  let best: EntityState | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  const candidates = opts.near && opts.range !== undefined
    ? entitiesNear(state, kinds, opts.near.x, opts.near.y, opts.range)
    : entitiesOfKinds(state, kinds);
  const claimed = !opts.together && GATHER_ACTS.includes(act)
    ? claimedTargets(state, actor, act) : null;
  for (const entity of candidates) {
    if (act === "cook" || act === "stoke" || act === "boil") {
      if (!entity.lit) continue;
    }
    if (act === "fire" && entity.lit) continue;
    const stock = entity.stocks[act];
    if (stock && stockSpent(stock, act, state.step)) continue;
    if (opts.near && opts.range !== undefined && dist(opts.near, entity) > opts.range) continue;
    if (claimed?.has(entity.id)) continue;
    const thinned = stock ? Math.max(0, 1 - stock.left / 6 - 0.5) * 4 : 0;
    const score = dist(actor, entity) + thinned;
    if (score < bestScore) { bestScore = score; best = entity; }
  }
  return best;
}

// Build a job for one act, or null when it cannot be done here and
// now (no target, no wood, nothing to cook): delegation refuses,
// a queued job is dropped, autonomy picks the next candidate.
export function jobForAct(
  state: SimState, actor: ActorState, act: string, score: number, reason: string,
  opts: TargetOpts & { target?: number; ordered?: boolean; item?: string } = {},
): Job | null {
  const base: Job = { act, score, reason, ordered: opts.ordered, item: opts.item };
  if (act === "eat") {
    if (!readyFood(actor) && !bestFood(actor)) return null;
    // What would turn soonest goes first (todo #22).
    return { ...base, item: base.item ?? mealPick(state, actor, false) ?? undefined };
  }
  if (act === "drink") {
    if (actor.water.clean > 0 || actor.water.dirty > 0) return base;
    const target = targetFor(state, actor, act, opts);
    return target ? { ...base, target: target.id } : null;
  }
  if (act === "fill") {
    const cap = waterCap(actor.inv);
    if (!cap || actor.water.clean + actor.water.dirty >= cap) return null;
    const target = targetFor(state, actor, act, opts);
    return target ? { ...base, target: target.id } : null;
  }
  if (act === "fire") {
    // Camp sense: a burning fire in range is stoked or walked to,
    // never doubled; another actor already lighting one means
    // firewood duty instead.
    const lit = nearestLitFire(state, actor);
    if (lit && dist(actor, lit) <= CAMP_RANGE) {
      const low = lit.fuelSteps <= ticksToSteps(FIRE_LOW);
      if (low && countOf(actor, "wood") >= WOOD.stoke && canStokeFuel(lit.fuelSteps)) {
        return { ...base, act: "stoke", target: lit.id, claim: `stoke:${lit.id}`,
          reason: `${reason}; the camp fire is burning low` };
      }
      return { ...base, act: "goto", x: lit.x, y: lit.y, reason: `${reason}; the camp fire still burns` };
    }
    if (claimTaken(state, actor, "build:fire")) {
      return jobForAct(state, actor, "chop", score, "firewood for the camp fire", opts);
    }
    if (countOf(actor, "wood") < WOOD.fire) return null;
    const dead = targetFor(state, actor, "fire", opts);
    if (dead && dist(actor, dead) <= CAMP_RANGE) {
      return { ...base, target: dead.id, claim: "build:fire" };
    }
    const centre = campCentre(state, actor);
    return { ...base, x: centre.x, y: centre.y, claim: "build:fire" };
  }
  if (act === "stoke" || act === "cook" || act === "boil") {
    if (act === "stoke" && countOf(actor, "wood") < WOOD.stoke) return null;
    if (act === "cook" && rawCount(actor) === 0) return null;
    if (act === "boil" && actor.water.dirty === 0) return null;
    const fire = opts.target !== undefined ? findEntity(state, opts.target) : nearestLitFire(state, actor);
    if (!fire || fire.kind !== "campfire" || !fire.lit) return null;
    if (act === "stoke" && !canStokeFuel(fire.fuelSteps)) return null;
    return { ...base, target: fire.id, claim: `${act}:${fire.id}` };
  }
  if (act === "treat") {
    const hurt = actor.injury > 0 || actor.illness > 0;
    return hurt && (countOf(actor, "herbs") > 0 || countOf(actor, "medicine") > 0) ? base : null;
  }
  if (act === "make") {
    if (!opts.item) return null;
    // A host in a real game does not plan gear he has not thought of (FORAGE-2).
    if (notThoughtOf(state, actor, opts.item)) return null;
    return validateAction(state, actor, "make", undefined, opts.item) ? null : base;
  }
  if (ACT_KINDS[act]) {
    const target = opts.target !== undefined ? findEntity(state, opts.target) : targetFor(state, actor, act, opts);
    if (!target || !ACT_KINDS[act]?.includes(target.kind)) return null;
    const stock = target.stocks[act];
    if (stock && stockSpent(stock, act, state.step)) return null;
    const claim = opts.together ? undefined : `${act}:${target.id}`;
    if (claim && GATHER_ACTS.includes(act) && claimTaken(state, actor, claim, target.id)) return null;
    return { ...base, target: target.id, claim };
  }
  // Camp sense (S6-T1): building a duplicate within camp range
  // redirects to upgrading or walking to what stands.
  const redirect = campDuplicate(state, actor, act);
  if (redirect) {
    if (redirect.act === "goto") {
      return { ...base, act: "goto", x: redirect.target.x, y: redirect.target.y,
        reason: redirect.why };
    }
    return { ...base, act: redirect.act, target: redirect.target.id,
      claim: `${redirect.act}:${redirect.target.id}`, reason: redirect.why };
  }
  // Shelter and other untargeted timed actions run where they stand.
  if (actionDef(act)) {
    return validateAction(state, actor, act, opts.target, opts.item ?? null)
      ? null : { ...base, target: opts.target };
  }
  return null;
}

// Start a job: record the task and set the same order the hero's
// commands set. Returns false when it cannot start (no path, the
// action refuses here); the caller tries the next candidate.
export function assignJob(state: SimState, actor: ActorState, job: Job, events: SimEvent[]): boolean {
  const task = {
    act: job.act, reason: job.reason, claim: job.claim ?? null,
    ...(job.colonyRow !== undefined ? { colonyRow: job.colonyRow } : {}),
    target: job.target ?? null, x: job.x ?? null, y: job.y ?? null,
    phase: "work" as const, ordered: job.ordered === true, atStep: state.step,
  };
  if (job.act === "wait") {
    actor.task = task;
    actor.order = null;
    actor.decideStep = state.step + DECISION_INTERVAL_STEPS;
    return true;
  }
  if (job.act === "sleep") {
    interruptAction(actor, "newOrder", events);
    clearMovement(actor);
    actor.task = task;
    actor.order = { kind: "sleep" };
    if (!actor.asleep) {
      actor.asleep = true;
      events.push({ type: "fellAsleep", actor: actor.id });
    }
    return true;
  }
  if (job.act === "goto") {
    if (job.x === undefined || job.y === undefined) return false;
    wakeActor(actor, events);
    interruptAction(actor, "newOrder", events);
    if (!startMove(state, actor, job.x, job.y)) { actor.order = null; return false; }
    actor.task = task;
    actor.order = { kind: "moveTo", x: job.x, y: job.y };
    actor.decideStep = state.step + DECISION_INTERVAL_STEPS;
    return true;
  }
  if (job.target !== undefined) {
    const entity = findEntity(state, job.target);
    if (!entity) return false;
    const approach = approachPoint(state, actor, entity);
    if (!approach) return false;
    wakeActor(actor, events);
    interruptAction(actor, "newOrder", events);
    actor.task = task;
    actor.order = { kind: "interact", target: job.target, action: job.act, x: approach.x, y: approach.y };
    startMove(state, actor, approach.x, approach.y);
    return true;
  }
  if (job.x !== undefined && job.y !== undefined && Math.hypot(job.x - actor.x, job.y - actor.y) > 1.2) {
    // Walk to the spot first (a fire at the camp centre); the act
    // starts on arrival through the travel phase.
    wakeActor(actor, events);
    interruptAction(actor, "newOrder", events);
    if (!startMove(state, actor, job.x, job.y)) { actor.order = null; return false; }
    actor.task = { ...task, phase: "travel" };
    actor.order = { kind: "moveTo", x: job.x, y: job.y };
    return true;
  }
  if (validateAction(state, actor, job.act, undefined, job.item ?? null)) return false;
  wakeActor(actor, events);
  interruptAction(actor, "newOrder", events);
  clearMovement(actor);
  actor.task = task;
  actor.order = { kind: "doAction", action: job.act };
  const started = startAction(state, actor, job.act, undefined, events, job.item ?? null);
  if (!started.ok) { actor.task = null; actor.order = null; return false; }
  return true;
}

export const engaged = (actor: ActorState): boolean =>
  actor.action !== null ||
  (actor.order !== null && actor.order.kind !== "say");
