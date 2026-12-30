// Getting companions and losing the hero (plan.md Slice 4,
// S4-T1/T3): the starting candidate pool picks, arrivals, the
// full join persuasion roll, and the death takeover. The
// decision loop is sim/party-decide.ts. Ported from
// engine/actors/gen.js and actor.js promoteNext.

import { MOOD_START, startRel } from "../rules/bonds.ts";
import {
  ARRIVALS, ASK_WAIT_STEPS, BACKGROUNDS, DECISION_INTERVAL_STEPS,
  NEWCOMER_STAYS_STEPS, arrivalChance, candidatePool,
  generateCandidate,
} from "../rules/companions.ts";
import {
  COUNTER_BAND, acceptChance, makeProposal, persuasionReasons,
  persuasionTerms,
} from "../rules/persuasion.ts";
import { weatherCodeAtStep } from "../rules/weather.ts";
import { applyRelEvent, heroPerson, personOf } from "./relations.ts";
import type { ArrivalKind, Candidate, Stance } from "../rules/companions.ts";
import { passable } from "../rules/terrain.ts";
import { STEPS_PER_DAY, dayAtStep } from "../rules/time-scale.ts";
import { weatherOfDay } from "../rules/weather.ts";
import { COMPANION_SPEED, HERO_SPEED } from "./constants.ts";
import type { SimEvent } from "./events.ts";
import { addItem } from "./inventory.ts";
import {
  arrivalFactor, hostOf, partyCapFor, recruitmentGuarded, recruitmentOutlook,
} from "./colony-roster.ts";
import { clearMovement } from "./movement.ts";
import { nextFloat } from "./rng.ts";
import type { ActorState, SimState } from "./state.ts";
import { allocateId, companionsOf, heroOf, livingParty, makeActor } from "./state.ts";

// A passable spot beside an actor, for a joiner to stand on.
export function besideSpot(state: SimState, actor: { x: number; y: number }): { x: number; y: number } {
  const offsets: [number, number][] = [
    [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1], [2, 0], [0, 2],
  ];
  for (const [dx, dy] of offsets) {
    const x = actor.x + dx;
    const y = actor.y + dy;
    if (passable(state.world, Math.floor(x), Math.floor(y)) &&
        !state.actors.some((a) => !a.dead && Math.hypot(a.x - x, a.y - y) < 0.5)) {
      return { x, y };
    }
  }
  return { x: actor.x, y: actor.y };
}

// Add a companion to the party at a spot, or null at the living
// cap. Same actor shape, movement, action, needs and pack code as
// the hero; speed 1.9 (plan.md 12.4).
export function addCompanion(
  state: SimState,
  candidate: Candidate,
  x: number,
  y: number,
  stance: Stance,
  events: SimEvent[],
): ActorState | null {
  if (livingParty(state).length >= partyCapFor(state)) return null;
  const player = state.players[0];
  const actor = makeActor(
    allocateId(state), player?.id ?? null, "companion", x, y, COMPANION_SPEED, candidate.name,
  );
  actor.background = candidate.background;
  actor.traits = [...candidate.traits];
  actor.age = candidate.age;
  actor.stats = { ...candidate.stats };
  const host = hostOf(state);
  actor.rel = startRel(
    { traits: actor.traits, background: actor.background, stats: actor.stats },
    host ? personOf(host) : heroPerson(state),
  );
  actor.mood = MOOD_START;
  actor.skillXp = { ...(BACKGROUNDS[candidate.background]?.xp ?? {}) };
  actor.stance = stance;
  // Stagger first decisions so the party never decides in one step.
  actor.decideStep = state.step + (actor.id % DECISION_INTERVAL_STEPS);
  state.actors.push(actor);
  player?.companionIds.push(actor.id);
  events.push({ type: "companionJoined", actor: actor.id, name: actor.name });
  return actor;
}

export type JoinResult = { actor: ActorState } | { reason: string; refused?: boolean };

// Pick from the starting pool (day one only, up to the colony
// cap): they join beside the host and follow. In a real colony
// game the pool obeys the same food/beds outlook as an invite
// (validate-2: it used to fill to cap 6 on empty stores); the
// one exemption is seeding the 3rd household member in
// newColonyGame, whose stores are not yet a going concern.
// Unbegun script/scenario and startColony manager/test states
// keep the old free pick (recruitmentGuarded).
export function recruitCandidate(
  state: SimState, index: number, events: SimEvent[],
  opts: { seedHousehold?: boolean } = {},
): JoinResult {
  const hero = hostOf(state);
  if (!hero || hero.dead) return { reason: "nobody to recruit to" };
  if (state.step >= STEPS_PER_DAY) return { reason: "the starting pool has moved on" };
  const candidate = candidatePool(state.seed)[index];
  if (!candidate) return { reason: `no candidate ${index}` };
  if (state.actors.some((a) => a.name === candidate.name)) {
    return { reason: `${candidate.name} is already with you` };
  }
  const pickCap = partyCapFor(state) - 1;
  if (companionsOf(state).length >= pickCap) return { reason: "the party is full" };
  if (!opts.seedHousehold && recruitmentGuarded(state)) {
    const outlook = recruitmentOutlook(state);
    if (!outlook.canRecruit) return { reason: outlook.reason };
  }
  const spot = besideSpot(state, hero);
  const actor = addCompanion(state, candidate, spot.x, spot.y, "follow", events);
  return actor ? { actor } : { reason: "the party is full" };
}

// Roll an arrival trigger (old gen.js rollArrival). A neighbour may
// come at any dawn. On success the newcomer waits beside the hero.
// Fixed draw order: chance, then generation, so seeded replays match.
export function rollArrival(state: SimState, kind: ArrivalKind, events: SimEvent[]): boolean {
  const hero = hostOf(state);
  if (!hero || hero.dead) return false;
  // No spawn at cap or when stores/beds would refuse the join:
  // a newcomer who can only be turned away is a dead end, and
  // the blocked roll draws no rng (validate-2).
  if (recruitmentGuarded(state) && !recruitmentOutlook(state).canRecruit) return false;
  // C-3: arrivals thin as the household grows (arrivalFactor).
  const chance = arrivalChance(kind, state.newcomer !== null, state.parasite.era.index) *
    arrivalFactor(state);
  if (!chance || nextFloat(state) >= chance) return false;
  const candidate = generateCandidate(
    () => nextFloat(state),
    state.actors.map((a) => a.name),
  );
  const spot = besideSpot(state, hero);
  state.newcomer = {
    kind,
    name: candidate.name,
    age: candidate.age,
    background: candidate.background,
    traits: candidate.traits,
    stats: candidate.stats,
    rel: startRel(candidate, personOf(hero)),
    mood: MOOD_START,
    x: spot.x,
    y: spot.y,
    arrivedStep: state.step,
    leavesStep: state.step + NEWCOMER_STAYS_STEPS,
    askWaitStep: 0,
    counter: false,
  };
  events.push({ type: "newcomerArrived", name: candidate.name, arrival: kind });
  return true;
}

// Invite the waiting newcomer: the full persuasion roll (old
// talk.js join: traits, backgrounds, stats, relation, mood).
// Accept joins in work stance with arrival needs/pack and the
// provisional relation; a counter joins on their terms (guard,
// or their need-first counter) when invited again; a refusal
// costs relation, waits, then they move on. A bonus is the lift a
// taken-up nudge gives his pitch (plan.md 8b).
export function inviteNewcomer(state: SimState, events: SimEvent[], bonus = 0): JoinResult {
  const newcomer = state.newcomer;
  const hero = hostOf(state);
  if (!newcomer) return { reason: "nobody is waiting" };
  if (!hero || hero.dead) return { reason: "nobody to invite them" };
  if (livingParty(state).length >= partyCapFor(state)) {
    return { reason: `the party is full; ${newcomer.name} waits, for now` };
  }
  // C-3 guardrail: stores must feed the extra mouth.
  if (!recruitmentOutlook(state).canRecruit) {
    return { reason: `${newcomer.name} sees the stores: ${recruitmentOutlook(state).reason}` };
  }
  if (state.step < newcomer.askWaitStep) {
    return { reason: `${newcomer.name} has just answered; give them a moment` };
  }
  const def = ARRIVALS[newcomer.kind];
  if (!newcomer.counter) {
    const proposal = makeProposal("join") as NonNullable<ReturnType<typeof makeProposal>>;
    const weather = weatherCodeAtStep(state.seed, state.step);
    const input = {
      hero: personOf(hero),
      companion: {
        traits: newcomer.traits, background: newcomer.background, stats: newcomer.stats,
      },
      rel: newcomer.rel,
      mood: newcomer.mood,
      needs: { hunger: def.hunger, thirst: def.thirst, warmth: 80, energy: def.energy },
      hurt: 0,
      conduct: state.conduct,
      proposal,
      storm: weather === "storm" || weather === "thunder",
    };
    const terms = persuasionTerms(input);
    const chance = Math.min(0.95, acceptChance(terms) + bonus);
    const roll = nextFloat(state);
    if (roll >= chance) {
      const counter = roll < chance + COUNTER_BAND;
      newcomer.counter = counter;
      newcomer.askWaitStep = state.step + ASK_WAIT_STEPS;
      // The refusal cost lands on the provisional relation.
      const holder = { rel: newcomer.rel } as ActorState;
      applyRelEvent(holder, "refusal", counter ? 0.5 : 1);
      newcomer.rel = holder.rel;
      const reasons = persuasionReasons(input, terms.fit);
      events.push({ type: "companionRefused", name: newcomer.name, counter });
      if (reasons.length) {
        events.push({ type: "note", actor: null,
          text: `${newcomer.name} ${counter ? "counters" : "refuses"} — ${reasons.join("; ")}.` });
      }
      return { refused: true, reason: counter
        ? `${newcomer.name} will camp at the edge first; invite again to accept`
        : `${newcomer.name} will not join yet` };
    }
  }
  const stance: Stance = newcomer.counter ? "guard" : "work";
  const actor = addCompanion(state, newcomer, newcomer.x, newcomer.y, stance, events);
  if (!actor) return { reason: "the party is full" };
  actor.rel = { ...newcomer.rel };
  actor.mood = newcomer.mood;
  actor.needs.hunger = def.hunger;
  actor.needs.thirst = def.thirst;
  actor.needs.energy = def.energy;
  for (const [item, count] of Object.entries(def.inv)) addItem(state, actor, item, count, events);
  state.newcomer = null;
  return { actor };
}

export function dismissNewcomer(state: SimState, events: SimEvent[]): JoinResult {
  const newcomer = state.newcomer;
  if (!newcomer) return { reason: "nobody is waiting" };
  state.newcomer = null;
  events.push({ type: "newcomerLeft", name: newcomer.name });
  return { reason: `${newcomer.name} was turned away and moved on alone` };
}

// Per-step arrival bookkeeping: a waiting newcomer who was refused
// or ignored moves on; at each dawn a neighbour may walk over.
export function updateArrivals(state: SimState, events: SimEvent[]): void {
  if (state.newcomer && state.step >= state.newcomer.leavesStep) {
    events.push({ type: "newcomerLeft", name: state.newcomer.name });
    state.newcomer = null;
  }
  if (state.step > 0 && state.step % STEPS_PER_DAY === 0) {
    rollArrival(state, "neighbour", events);
  }
}

// The hero is dead but a companion lives: the first living
// companion takes over as the controlled character (old
// promoteNext). Nothing calls this on the main path since P7b-3:
// the voice leaps (sim/adrift.ts) and calls promoteActor itself.
export function promoteNext(state: SimState, events: SimEvent[]): ActorState | null {
  const hero = heroOf(state);
  if (!hero || !hero.dead) return null;
  const next = state.actors.find((a) => !a.dead && a.fate !== "deserted");
  return next ? promoteActor(state, next, events) : null;
}

// Makes a living companion the controlled character. They move to
// the front so actors[0] stays the controlled character, start clean
// (task, queue and order dropped), and the player slot follows them.
// The dead stay in actors[]; they stay dead.
export function promoteActor(state: SimState, next: ActorState, events: SimEvent[]): ActorState {
  state.actors.splice(state.actors.indexOf(next), 1);
  state.actors.unshift(next);
  state.colony.hostId = next.id; // C-4 host follows the voice
  next.kind = "hero";
  next.speed = HERO_SPEED;
  next.task = null;
  next.queue = [];
  next.order = null;
  next.stance = "follow";
  next.counter = null;
  clearMovement(next);
  // A new leader is read afresh (old promoteNext): their own rel
  // resets, the rest re-read toward them, grievance halved.
  next.rel = startRel(personOf(next), null);
  for (const actor of state.actors.slice(1)) {
    if (actor.dead || actor.fate === "deserted") continue;
    const old = actor.rel;
    actor.rel = {
      ...startRel(personOf(actor), personOf(next)),
      grievance: Math.round((old.grievance / 2) * 10) / 10,
      together: old.together,
      meals: old.meals,
    };
  }
  const player = state.players[0];
  if (player) {
    player.actorId = next.id;
    player.companionIds = state.actors.slice(1)
      .filter((a) => !a.dead && a.fate !== "deserted").map((a) => a.id);
  }
  events.push({ type: "tookOver", actor: next.id, name: next.name });
  return next;
}
