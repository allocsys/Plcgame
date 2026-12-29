// The daimon in new play (plan.md section 7, RW-4): hold, its
// offers, the slip that takes the hero's legs, and the resist ring.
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
import { daimonSilent } from "./first-day.ts";
import type { SimEvent } from "./events.ts";
import { clearMovement } from "./movement.ts";
import { wakeActor } from "./needs.ts";
import { nextFloat } from "./rng.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { toldFriendNear, updateBreaking, updateWitnesses, witnessSlip } from "./daimon-people.ts";
import { HUNT_RANGE, OFFER_LINES, wantedOffer, wolfNear } from "./daimon-offers.ts";
import { daimonOf, type Daimon } from "./daimon-state.ts";
import { spiteful, updateWants } from "./daimon-wants.ts";

const LOW = 30; // a need under this is a trouble

const say = (events: SimEvent[], hero: ActorState, text: string): void => {
  events.push({ type: "note", actor: hero.id, text });
};

function shiftHold(daimon: Daimon, by: number): void {
  daimon.hold = Math.min(D.HOLD_MAX, Math.max(D.HOLD_FLOOR, daimon.hold + by));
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
  if (daimon.spare && state.step >= daimon.spare.until) delete daimon.spare;
  updateWitnesses(state, hero, events);
  updateBreaking(state, hero, events);
  updateWants(state, hero, events);
  if (daimon.breakAt !== undefined || daimon.night !== undefined) return;
  if (daimonSilent(state)) return; // the first day, before night
  updateOffer(state, daimon, hero, events);
  if (daimon.slip) runSlip(state, daimon, hero, events);
  else maybeSlip(state, daimon, hero, events);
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
  const kind = wantedOffer(state, hero);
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
  const line = OFFER_LINES[kind];
  const who = state.daimonName ? `${state.daimonName}: ` : "";
  say(events, hero, who + (loud ? `"Do not turn from me. ${line}"` : `"${line}"`));
}

// What presses on him now; a slip needs at least one.
function troubles(state: SimState, hero: ActorState): number {
  const night = isNightAtStep(state.step);
  const alone = !state.actors.some((a) => a !== hero && !a.dead && Math.hypot(a.x - hero.x, a.y - hero.y) <= 5);
  return [hero.needs.energy < LOW, hero.needs.hunger < LOW, !!wolfNear(state, hero, HUNT_RANGE), night, alone, spiteful(state)]
    .filter(Boolean).length;
}

const hurt = (hero: ActorState): boolean => hero.needs.hp <= hero.needs.maxHp * D.STOP_HP_SHARE;

function maybeSlip(state: SimState, daimon: Daimon, hero: ActorState, events: SimEvent[]): void {
  if (state.step % STEPS_PER_OLD_TICK !== 0 || dayAtStep(state.step) <= D.SAFE_DAYS) return;
  if (hero.asleep || state.heroAutoHold || daimon.offer || hurt(hero)) return;
  const band = D.slipBand(daimon.hold);
  if (!band || state.step < (daimon.slipAt ?? 0)) return;
  if (nextFloat(state) >= D.slipChance(daimon.hold, troubles(state, hero))) return;
  const kind = pickKind(state, band);
  const start = state.step + D.WARN_STEPS;
  daimon.slip = { kind, start, until: start + slipLength(state, kind, band), ring: 0, turn: nextFloat(state) < 0.5 ? -1 : 1 };
  daimon.slipAt = start + band.gap;
  daimon.resisting = false;
  say(events, hero, "Something stirs behind your eyes.");
}

// Half of them take the legs, when its hold allows; the rest bend what he
// feels or, from hold 50, what he reads.
function pickKind(state: SimState, band: D.SlipBand): D.SlipKind {
  const legs = band.longest > 0;
  if (legs && nextFloat(state) < 0.5) {
    const roll = nextFloat(state); // one in three of these helps
    return roll < 1 / 3 ? "help" : roll < 2 / 3 ? "drift" : "well";
  }
  if (legs && nextFloat(state) < 0.5) return nextFloat(state) < 0.5 ? "words" : "landmark";
  return D.FEELINGS[Math.floor(nextFloat(state) * D.FEELINGS.length)]!;
}

function slipLength(state: SimState, kind: D.SlipKind, band: D.SlipBand): number {
  if (D.isThought(kind)) return D.WORDS_LENGTH;
  const [low, high] = D.isFeeling(kind)
    ? [D.FEELING_LENGTH.shortest, D.FEELING_LENGTH.longest] : [D.SHORTEST_SLIP, band.longest];
  return low + Math.floor(nextFloat(state) * (high - low + 1));
}

function onsetLine(state: SimState, hero: ActorState, kind: D.SlipKind): string {
  if (kind === "help") return "\"Hold still. I have this.\"";
  if (kind === "drift") return "Your legs pull sideways. They are not yours.";
  if (kind === "well") return "Your feet turn toward the well.";
  if (kind === "warm") return "The dark looks warm. It would be easy to walk into it.";
  if (kind === "rot") return "Your food smells of rot.";
  if (kind === "words") return "The words in your head are not the ones you meant.";
  if (kind === "landmark") return "That signpost was not there before. Was it?";
  const mate = state.actors.find((a) => a !== hero && !a.dead);
  return mate ? `${mate.name} is smiling. Why is ${mate.name} smiling?` : "Someone is watching you from the trees.";
}

function endSlip(state: SimState, daimon: Daimon, hero: ActorState): void {
  if (daimon.slip?.kind === "well" && state.step >= daimon.slip.start) clearMovement(hero);
  delete daimon.slip;
  daimon.resisting = false;
}

function runSlip(state: SimState, daimon: Daimon, hero: ActorState, events: SimEvent[]): void {
  const slip = daimon.slip!;
  if (state.step >= slip.until || hurt(hero) || hero.asleep) return endSlip(state, daimon, hero);
  // The true words take one second of holding, whatever its grip.
  const full = D.resistSteps(D.isThought(slip.kind) ? D.HOLD_START : daimon.hold, helped(state, hero)) *
    (toldFriendNear(state, hero) ? D.TOLD_FACTOR : 1);
  const comforted = !daimon.resisting && state.step >= slip.start && D.isFeeling(slip.kind) && helped(state, hero);
  const fill = daimon.resisting ? 1 / full : comforted ? 1 / D.COMFORT_STEPS : -1 / full;
  slip.ring = Math.min(1, Math.max(0, slip.ring + fill));
  if (slip.ring >= 1 - 1e-9 && comforted) {
    say(events, hero, "Real things settle you. It passes.");
    return endSlip(state, daimon, hero);
  }
  if (slip.ring >= 1 - 1e-9) {
    shiftHold(daimon, D.RESIST_HOLD);
    addStrain(hero.mind, D.RESIST_STRAIN);
    say(events, hero, "You shove it back. Your head rings.");
    return endSlip(state, daimon, hero);
  }
  if (state.step < slip.start) return;
  if (state.step === slip.start) {
    if (D.isActionSlip(slip.kind)) { // only what shows can be seen
      witnessSlip(state, hero, events);
      wakeActor(hero, events);
    }
    if (slip.kind === "well") {
      interruptAction(hero, "newOrder", events);
      hero.task = null;
    }
    say(events, hero, onsetLine(state, hero, slip.kind));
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
  if (!slip || !D.isActionSlip(slip.kind) || hero !== state.actors[0] || state.step < slip.start) return null;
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
