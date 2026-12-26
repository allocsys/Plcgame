// The daimon in new play (plan.md section 7, RW-4): hold, the Strength and
// Sight offers, the slip that takes the hero's legs, and the resist ring.
// Takeovers only ever move him or help him: they never strike, break or drop
// anything, and never walk him into danger (the fairness rules).
import * as D from "../rules/daimon.ts";
import { addStrain } from "../rules/mind.ts";
import { passable } from "../rules/terrain.ts";
import { STEPS_PER_OLD_TICK, dayAtStep } from "../rules/time-scale.ts";
import { isNightAtStep } from "../rules/weather.ts";
import { interruptAction } from "./actions.ts";
import { applyFight } from "./combat.ts";
import { nearLitFire } from "./context.ts";
import { inLight } from "./dark.ts";
import type { SimEvent } from "./events.ts";
import { huntable } from "./game.ts";
import { clearMovement } from "./movement.ts";
import { wakeActor } from "./needs.ts";
import { earnXp } from "./parasite.ts";
import { nextFloat } from "./rng.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { toldFriendNear, updateBreaking, updateWitnesses, witnessSlip } from "./daimon-people.ts";
import { daimonOf, type Daimon } from "./daimon-state.ts";

const LOW = 30; // a need under this is a trouble
const HUNT_RANGE = 8;

const say = (events: SimEvent[], hero: ActorState, text: string): void => {
  events.push({ type: "note", actor: hero.id, text });
};

const wolfNear = (state: SimState, hero: ActorState, range: number): EntityState | undefined =>
  state.entities.find((e) => e.kind === "predator" && Math.hypot(e.x - hero.x, e.y - hero.y) <= range);

function shiftHold(daimon: Daimon, by: number): void {
  daimon.hold = Math.min(D.HOLD_MAX, Math.max(D.HOLD_FLOOR, daimon.hold + by));
}

export function acceptOffer(state: SimState, hero: ActorState, events: SimEvent[]): string | null {
  const daimon = daimonOf(state);
  const offer = state.newPlay && hero === state.actors[0] ? daimon.offer : null;
  if (!offer) return "nothing is offered";
  delete daimon.offer;
  daimon.refused = 0;
  daimon.boost = { kind: offer.kind, until: state.step + D.BOOST_STEPS[offer.kind] };
  shiftHold(daimon, D.OFFER_COST.hold);
  addStrain(hero.mind, D.OFFER_COST.strain);
  earnXp(state, D.OFFER_XP, events);
  say(events, hero, offer.kind === "strength" ? "Your arms fill with someone else's strength." : "The dark thins. You see what moves.");
  return null;
}

export function setResist(state: SimState, hero: ActorState, held: boolean): string | null {
  if (!state.newPlay || hero !== state.actors[0]) return "there is nothing to resist";
  daimonOf(state).resisting = held;
  return null;
}

export function updateDaimon(state: SimState, events: SimEvent[]): void {
  const hero = state.actors[0];
  if (!state.newPlay || !hero || hero.dead || state.parasite.adrift) return;
  const daimon = daimonOf(state);
  shiftHold(daimon, -D.HOLD_IDLE_PER_HOUR / STEPS_PER_OLD_TICK);
  if (hero.asleep) daimon.slept = (daimon.slept ?? 0) + 1;
  else if (daimon.slept !== undefined) {
    if (daimon.slept >= D.SAFE_SLEEP) shiftHold(daimon, -D.HOLD_SLEEP);
    delete daimon.slept;
  }
  if (daimon.boost && state.step >= daimon.boost.until) delete daimon.boost;
  updateWitnesses(state, hero, events);
  updateBreaking(state, hero, events);
  if (daimon.breakAt !== undefined || daimon.night !== undefined) return;
  updateOffer(state, daimon, hero, events);
  if (daimon.slip) runSlip(state, daimon, hero, events);
  else maybeSlip(state, daimon, hero, events);
}

function wanted(state: SimState, hero: ActorState): D.OfferKind | null {
  if (wolfNear(state, hero, HUNT_RANGE) || (hero.action && hero.action.totalSteps > 40)) return "strength";
  const night = isNightAtStep(state.step);
  const game = state.entities.some((e) => huntable(e) && Math.hypot(e.x - hero.x, e.y - hero.y) <= HUNT_RANGE);
  return night || game ? "sight" : null;
}

function updateOffer(state: SimState, daimon: Daimon, hero: ActorState, events: SimEvent[]): void {
  if (daimon.offer) {
    if (state.step < daimon.offer.until && !hero.asleep) return;
    delete daimon.offer;
    daimon.refused = (daimon.refused ?? 0) + 1;
    if (daimon.refused >= D.REFUSALS_TO_QUIET) {
      daimon.refused = 0;
      daimon.quietUntil = state.step + D.QUIET_STEPS;
    }
    return;
  }
  if (hero.asleep || daimon.boost || daimon.slip || state.step % 20 !== 0) return;
  if (state.step < (daimon.quietUntil ?? 0)) return;
  const kind = wanted(state, hero);
  if (!kind) return;
  if (state.step < (daimon.offerAt ?? 0)) {
    // Low health or a predator may break the wait, once a day.
    const urgent = hero.needs.hp < hero.needs.maxHp * D.URGENT_HP_SHARE || !!wolfNear(state, hero, HUNT_RANGE);
    if (!urgent || daimon.urgentDay === dayAtStep(state.step)) return;
    daimon.urgentDay = dayAtStep(state.step);
  }
  daimon.offerAt = state.step + D.OFFER_GAP;
  // After a day of being ignored it comes back louder.
  const loud = daimon.quietUntil !== undefined;
  delete daimon.quietUntil;
  daimon.offer = { kind, until: state.step + D.OFFER_RING, ...(loud ? { loud } : {}) };
  const line = kind === "strength" ? "Let me lend you my arms." : "Let me look for you.";
  say(events, hero, loud ? `"Do not turn from me. ${line}"` : `"${line}"`);
}

// What presses on him now; a slip needs at least one.
function troubles(state: SimState, hero: ActorState): number {
  const night = isNightAtStep(state.step);
  const alone = !state.actors.some((a) => a !== hero && !a.dead && Math.hypot(a.x - hero.x, a.y - hero.y) <= 5);
  return [hero.needs.energy < LOW, hero.needs.hunger < LOW, !!wolfNear(state, hero, HUNT_RANGE), night, alone]
    .filter(Boolean).length;
}

const hurt = (hero: ActorState): boolean => hero.needs.hp <= hero.needs.maxHp * D.STOP_HP_SHARE;

function maybeSlip(state: SimState, daimon: Daimon, hero: ActorState, events: SimEvent[]): void {
  if (state.step % STEPS_PER_OLD_TICK !== 0 || dayAtStep(state.step) <= D.SAFE_DAYS) return;
  if (hero.asleep || state.heroAutoHold || daimon.offer || hurt(hero)) return;
  const band = D.slipBand(daimon.hold);
  if (!band || state.step < (daimon.slipAt ?? 0)) return;
  if (nextFloat(state) >= D.slipChance(daimon.hold, troubles(state, hero))) return;
  const roll = nextFloat(state);
  const kind: D.SlipKind = roll < 1 / 3 ? "help" : roll < 2 / 3 ? "drift" : "well";
  const length = D.SHORTEST_SLIP + Math.floor(nextFloat(state) * (band.longest - D.SHORTEST_SLIP + 1));
  const start = state.step + D.WARN_STEPS;
  daimon.slip = { kind, start, until: start + length, ring: 0, turn: nextFloat(state) < 0.5 ? -1 : 1 };
  daimon.slipAt = start + band.gap;
  daimon.resisting = false;
  say(events, hero, "Something stirs behind your eyes.");
}

function endSlip(state: SimState, daimon: Daimon, hero: ActorState): void {
  if (daimon.slip?.kind === "well" && state.step >= daimon.slip.start) clearMovement(hero);
  delete daimon.slip;
  daimon.resisting = false;
}

function runSlip(state: SimState, daimon: Daimon, hero: ActorState, events: SimEvent[]): void {
  const slip = daimon.slip!;
  if (state.step >= slip.until || hurt(hero) || hero.asleep) return endSlip(state, daimon, hero);
  const full = D.resistSteps(daimon.hold, helped(state, hero)) * (toldFriendNear(state, hero) ? D.TOLD_FACTOR : 1);
  slip.ring = Math.min(1, Math.max(0, slip.ring + (daimon.resisting ? 1 : -1) / full));
  if (slip.ring >= 1 - 1e-9) {
    shiftHold(daimon, D.RESIST_HOLD);
    addStrain(hero.mind, D.RESIST_STRAIN);
    say(events, hero, "You shove it back. Your head rings.");
    return endSlip(state, daimon, hero);
  }
  if (state.step < slip.start) return;
  if (state.step === slip.start) {
    witnessSlip(state, hero, events);
    wakeActor(hero, events);
    if (slip.kind === "well") {
      interruptAction(hero, "newOrder", events);
      hero.task = null;
    }
    say(events, hero, slip.kind === "help" ? "\"Hold still. I have this.\"" : slip.kind === "drift"
      ? "Your legs pull sideways. They are not yours." : "Your feet turn toward the well.");
  }
  if (slip.kind === "well") {
    hero.order = null;
    clearMovement(hero);
  }
  const wolf = wolfNear(state, hero, 2);
  if (slip.kind === "help" && wolf?.animalMode === "windup") applyFight(state, hero, { kind: "dodge" }, events);
}

// A fire beside him, or a friend who trusts him, makes resisting easier.
const helped = (state: SimState, hero: ActorState): boolean =>
  !!nearLitFire(state, hero.x, hero.y) || state.actors.some((a) =>
    a !== hero && !a.dead && a.rel.bond >= D.FRIEND_BOND && Math.hypot(a.x - hero.x, a.y - hero.y) <= 3);

// Where the daimon may put his feet: never into a predator, a fire or the dark.
function safeStep(state: SimState, hero: ActorState, dx: number, dy: number): boolean {
  const x = hero.x + dx;
  const y = hero.y + dy;
  if (!passable(state.world, Math.floor(x), Math.floor(y))) return false;
  if (wolfNear(state, { ...hero, x, y }, D.PREDATOR_BERTH)) return false;
  if (nearLitFire(state, x, y, D.FIRE_BERTH)) return false;
  return !isNightAtStep(state.step) || !inLight(state, hero) || inLight(state, { ...hero, x, y });
}

// The heading and pace he walks this step: his own, bent, or the daimon's.
// null leaves him to his order.
export function slipHeading(state: SimState, hero: ActorState): { dx: number; dy: number; pace: number } | null {
  const slip = state.daimon?.slip;
  if (!slip || hero !== state.actors[0] || state.step < slip.start) return null;
  const own = hero.order?.kind === "steer" ? hero.order : null;
  if (slip.kind === "help") return own ? { dx: own.dx, dy: own.dy, pace: D.HELP_PACE } : null;
  if (slip.kind === "drift") {
    if (!own) return null;
    const angle = Math.atan2(own.dy, own.dx) + D.DRIFT_ANGLE * slip.turn;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    return safeStep(state, hero, dx * 0.5, dy * 0.5) ? { dx, dy, pace: 1 } : null;
  }
  const well = state.entities.find((e) => e.kind === "site" && e.species === "well");
  const length = well ? Math.hypot(well.x - hero.x, well.y - hero.y) : 0;
  if (!well || length < 1.5) return { dx: 0, dy: 0, pace: 0 };
  const dx = (well.x - hero.x) / length;
  const dy = (well.y - hero.y) / length;
  return safeStep(state, hero, dx * 0.5, dy * 0.5) ? { dx, dy, pace: 1 } : { dx: 0, dy: 0, pace: 0 };
}
