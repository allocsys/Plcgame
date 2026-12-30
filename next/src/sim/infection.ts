// The thread (plan.md 8b): the voice seeds itself into someone the host
// is close to. Once a game hour, every companion near the host soaks up
// exposure; a full dose earns a roll, a hit seeds him, the seed
// incubates into a carrier, and tells may be noticed. A carrier is also
// a lifeboat when the host dies (plan.md 8a). The numbers live in
// rules/infection.ts. All rolls come from state.rng, one draw per
// decision, and only when a decision is made, so a run with no
// infection never touches the stream.
import { CARRIER_SHOCK_MULT, CONTACT_RANGE, TELL_SUSPICION, addExposure, canSeed, clearInfection, contactGain, infectChance, isCarrier, isInfected, mature, matured, missedRoll, readyToRoll, seed, tellChance } from "../rules/infection.ts";
import type { Contact } from "../rules/infection.ts";
import { effectsOf } from "../rules/branches.ts";
import { XP_LEAP, shockXp } from "../rules/adrift.ts";
import { openness } from "../rules/mind.ts";
import { HUNT_SIGNS } from "./hunter.ts";
import { levelAt, perksAt } from "../rules/parasite.ts";
import { STEPS_PER_OLD_TICK } from "../rules/time-scale.ts";
import { promoteActor } from "./companions.ts";
import { nearLitFire } from "./context.ts";
import { daimonOf } from "./daimon-state.ts";
import { witnessBelief } from "./daimon-people.ts";
import type { SimEvent } from "./events.ts";
import { enterHost, takeTaint } from "./host-change.ts";
import { earnXp, gainSuspicion } from "./parasite.ts";
import { nextFloat } from "./rng.ts";
import type { ActorState, SimState } from "./state.ts";
import { colonyBegun, hostOf, hostOthers } from "./colony-roster.ts";

// Companions who hold the thread, seeded or full carriers. The dead
// are gone and do not count against the cap.
export function infectedCount(state: SimState): number {
  return hostOthers(state).filter((actor) =>
    isInfected(actor.mind.infection)).length;
}

const ateRecently = (actor: ActorState, step: number): boolean =>
  actor.meals.some((meal) => step - meal.atStep <= STEPS_PER_OLD_TICK);

// What this hour of company with the host adds up to for one companion.
function contactOf(state: SimState, host: ActorState, actor: ActorState): Contact {
  const near = Math.hypot(actor.x - host.x, actor.y - host.y) <= CONTACT_RANGE;
  const fire = nearLitFire(state, actor.x, actor.y);
  return {
    bond: actor.rel.bond,
    near,
    sharedFood: near && ateRecently(host, state.step) && ateRecently(actor, state.step),
    sharedCamp: fire !== null && fire === nearLitFire(state, host.x, host.y),
    sleepingNear: near && actor.asleep,
  };
}

// Exposure, then the roll when it is full and the cap has room.
function exposeAndRoll(state: SimState, host: ActorState, actor: ActorState, events: SimEvent[]): void {
  const inf = actor.mind.infection;
  addExposure(inf, contactGain(contactOf(state, host, actor)));
  if (!readyToRoll(inf) || !canSeed(infectedCount(state), state.parasite.level, effectsOf(state.parasite.branches, state.parasite.level).carriers)) return;
  const chance = infectChance({
    open: openness(actor.stats, actor.traits),
    mood: actor.mood,
    tired: 100 - actor.needs.energy,
    level: state.parasite.level,
  });
  if (nextFloat(state) < chance) {
    seed(inf, state.step);
    events.push({ type: "note", actor: actor.id, text: `A thread of the voice takes hold in ${actor.name}.` });
  } else {
    missedRoll(inf);
  }
}

// A tell is rarer, and counts as a sign about the host
// (up to the point where one starts to hunt, sim/hunter.ts).
const TELL_RATE = 0.25;

// Someone may notice a carrier acting oddly: the host's suspicion
// rises. At most one notice per carrier an hour.
function tells(state: SimState, host: ActorState, carrier: ActorState, events: SimEvent[]): void {
  const stage = carrier.mind.infection.stage;
  const inParty = carrier.fate !== "deserted";
  const rate = colonyBegun(state) ? TELL_RATE : 1;
  for (const watcher of hostOthers(state)) {
    if (watcher === carrier) continue;
    if (nextFloat(state) >= rate * tellChance(stage, inParty, watcher.stats.intuition)) continue;
    if (colonyBegun(state)) {
      const seen = (daimonOf(state).seen ??= {})[watcher.id] ??= { signs: 0 };
      if (!seen.told && seen.signs < HUNT_SIGNS) { seen.signs += 1; witnessBelief(state, watcher, "uncanny"); }
    } else gainSuspicion(state, host.mind, TELL_SUSPICION);
    events.push({ type: "note", actor: watcher.id, text: `${watcher.name} frowns at ${carrier.name}'s odd ways.` });
    return;
  }
}

// Once a game hour while the voice has a living host.
export function updateInfection(state: SimState, events: SimEvent[]): void {
  if (state.step === 0 || state.step % STEPS_PER_OLD_TICK !== 0) return;
  const host = hostOf(state);
  if (!host || host.dead || state.parasite.adrift) return;
  for (const actor of state.actors.filter((a) => a !== host)) {
    const inf = actor.mind.infection;
    if (actor.dead) {
      clearInfection(inf);
      continue;
    }
    if (matured(inf, state.step)) {
      mature(inf, state.step);
      events.push({ type: "note", actor: actor.id, text: `${actor.name} can hear the voice now.` });
    }
    // No second thread in the one who hunts, or who holds the other voice.
    const taken =
      actor.id === state.parasite.purger.hunter || actor.id === state.parasite.rival.host;
    if (inf.stage === "none" && taken) continue;
    if (inf.stage === "none") exposeAndRoll(state, host, actor, events);
    else tells(state, host, actor, events);
  }
}

// The host fell and a carrier lives: no roll and no adrift window, and
// a smaller shock. Takes the carrier with the strongest bond. False
// when there is none. A willing hand-over has no shock to soften.
// The thread reaches as far as an ordinary leap (perks leapRange
// from where the host fell), and never into the one who hunts or
// who holds the other voice -- the same exclusion seeding makes
// (validate-2: both used to be valid carrier hosts).
export function leapIntoCarrier(
  state: SimState, fallen: ActorState, handOver: boolean, events: SimEvent[],
): boolean {
  const reach = perksAt(state.parasite.level).leapRange;
  let pick: ActorState | null = null;
  for (const actor of hostOthers(state)) {
    if (actor.id === state.parasite.purger.hunter ||
        actor.id === state.parasite.rival.host) continue;
    if (Math.hypot(actor.x - fallen.x, actor.y - fallen.y) > reach) continue;
    if (isCarrier(actor.mind.infection) && (pick === null || actor.rel.bond > pick.rel.bond)) pick = actor;
  }
  if (!pick) return false;
  const parasite = state.parasite;
  takeTaint(state, fallen);
  if (!handOver) {
    const lost = parasite.xp - shockXp(parasite.xp, parasite.level);
    parasite.xp -= lost * CARRIER_SHOCK_MULT;
    parasite.level = levelAt(parasite.xp);
  }
  promoteActor(state, pick, events);
  enterHost(state, pick, fallen, handOver, events); // a fresh mind: he is the host now, not a carrier
  parasite.hosts += 1;
  earnXp(state, XP_LEAP, events);
  events.push({ type: "note", actor: pick.id,
    text: `${fallen.name} is gone, but the thread in ${pick.name} holds. The voice wakes in him.` });
  return true;
}
