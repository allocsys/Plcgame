// The daimon and other people (plan.md sections 7 and 8): a trusted friend
// eases its grip, companions who see a takeover remember it, and at full
// hold it takes the night.
import {
  BELIEF_LIE_MUNDANE, BELIEF_TRUTH_UNCANNY, GOSSIP_RANGE, GOSSIP_SIGNS_CAP,
  GOSSIP_UNCANNY, addMundane, addUncanny, beliefOf, willGossip,
} from "../rules/belief.ts";
import * as D from "../rules/daimon.ts";
import { addStrain } from "../rules/mind.ts";
import { COLLAPSE_STEPS } from "../rules/needs.ts";
import { passable } from "../rules/terrain.ts";
import { dayAtStep } from "../rules/time-scale.ts";
import { isNightAtStep } from "../rules/weather.ts";
import { interruptAction } from "./actions.ts";
import { boosted, daimonOf, relieve, type Daimon } from "./daimon-state.ts";
import type { SimEvent } from "./events.ts";
import { bestFood, removeItem } from "./inventory.ts";
import { clearMovement } from "./movement.ts";
import { nextFloat } from "./rng.ts";
import { hostOf, hostOthers, isHost } from "./colony-roster.ts";
import type { ActorState, SimState } from "./state.ts";

const note = (events: SimEvent[], actor: ActorState, text: string): void => {
  events.push({ type: "note", actor: actor.id, text });
};
const apart = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v: number): number => Math.min(100, Math.max(0, v));

const witnessOf = (daimon: Daimon, id: number): D.Witness =>
  ((daimon.seen ??= {})[id] ??= { signs: 0, mundane: 0, uncanny: 0 });

// E-2 belief hooks for other sign sources (infection tells,
// overshadow, environmental signs): one counter moves, signs and
// thresholds stay with the owning system. Told witnesses watch
// instead of wondering, so their counters rest.
export function witnessBelief(state: SimState, mate: ActorState, kind: "mundane" | "uncanny"): void {
  const seen = witnessOf(daimonOf(state), mate.id);
  if (seen.told) return;
  if (kind === "uncanny") addUncanny(seen); else addMundane(seen);
}

export const toldFriendNear = (state: SimState, hero: ActorState): boolean =>
  hostOthers(state).some((c) => !!state.daimon?.seen?.[c.id]?.told && apart(c, hero) <= D.SIGHT_RANGE);

function losesTrust(mate: ActorState): void {
  mate.rel.bond = clamp(mate.rel.bond - 10);
  mate.rel.respect = clamp(mate.rel.respect - 5);
  mate.stance = "work"; // keeps their distance
}

// Called once as a takeover begins: whoever is near sees it.
export function witnessSlip(state: SimState, hero: ActorState, events: SimEvent[]): void {
  const daimon = daimonOf(state);
  for (const mate of hostOthers(state)) {
    if (!mate.asleep && apart(mate, hero) <= D.SIGHT_RANGE) sign(state, daimon, mate, events);
  }
}

function sign(state: SimState, daimon: Daimon, mate: ActorState, events: SimEvent[]): void {
  const seen = witnessOf(daimon, mate.id);
  if (seen.told) return;
  seen.signs += 1;
  addUncanny(seen); // E-2: seen, and not explained away
  if (seen.signs === 1) note(events, mate, `${mate.name}: "You seem strange. Are you well?"`);
  else if (seen.signs === D.SIGNS_ASK && !daimon.asking) {
    daimon.asking = { who: mate.id, until: state.step + D.ASK_STEPS };
    note(events, mate, `${mate.name}: "That was not you. What is happening to you?"`);
  } else if (seen.signs === D.SIGNS_DISTANCE) {
    losesTrust(mate);
    note(events, mate, `${mate.name} steps away from you.`);
  }
}

// Tongue: the next one he asks, standing near, says yes. It may be noticed.
export function silverTongue(state: SimState, mate: ActorState, events: SimEvent[]): boolean {
  const hero = hostOf(state);
  if (!hero || mate === hero || !boosted(state, hero, "tongue") || apart(mate, hero) > D.TALK_RANGE) return false;
  const daimon = daimonOf(state);
  delete daimon.boost;
  note(events, mate, `${mate.name} agrees before you have finished.`);
  if (nextFloat(state) < D.TONGUE_NOTICED) sign(state, daimon, mate, events);
  return true;
}

// The truth told unasked, to one he trusts (the talk menu).
export function confide(state: SimState, hero: ActorState, to: number, events: SimEvent[]): string | null {
  const mate = hostOthers(state).find((c) => c.id === to);
  if (!state.newPlay || !isHost(state, hero) || !mate) return "there is nobody to tell";
  if (apart(mate, hero) > D.TALK_RANGE) return "come closer to tell them";
  if (mate.rel.bond < D.FRIEND_BOND) return `${mate.name} does not know you well enough for that`;
  const daimon = daimonOf(state);
  if (witnessOf(daimon, mate.id).told) return `${mate.name} already knows`;
  daimon.asking = { who: mate.id, until: state.step + 1 };
  return answerDaimon(state, hero, "truth", events);
}

export function answerDaimon(
  state: SimState, hero: ActorState, answer: D.DaimonAnswer, events: SimEvent[],
): string | null {
  const daimon = state.daimon;
  const asking = state.newPlay && isHost(state, hero) ? daimon?.asking : undefined;
  const mate = asking && state.actors.find((a) => a.id === asking.who);
  if (!daimon || !mate || mate.dead) return "nobody is asking";
  delete daimon.asking;
  const seen = witnessOf(daimon, mate.id);
  if (answer === "truth") {
    addUncanny(seen, BELIEF_TRUTH_UNCANNY); // confirmed, not imagined
    seen.told = true;
    seen.signs = 0;
    mate.mood = clamp(mate.mood - 5); // they worry
    relieve(state, mate);
    note(events, mate, `${mate.name} goes pale. "Then I will watch with you."`);
  } else if (answer === "lie") {
    if (nextFloat(state) < mate.stats.int / 20) {
      losesTrust(mate);
      note(events, mate, `${mate.name} does not believe a word of it.`);
    } else {
      seen.signs -= 1;
      addMundane(seen, BELIEF_LIE_MUNDANE); // explained away, for now
      note(events, mate, `${mate.name} lets it go.`);
    }
  } else {
    addUncanny(seen); // silence explains nothing
    mate.rel.respect = clamp(mate.rel.respect - 3);
    note(events, mate, `${mate.name} waits, then turns back to the work.`);
  }
  return null;
}

// E-2 gossip: once a day, a witness whose Uncanny outweighs the
// Mundane tells the nearest awake other within earshot. Snapshot
// first, id order, no RNG: the same morning always spreads the
// same way, and a story cannot chain twice in one day.
function gossip(state: SimState, daimon: Daimon, day: number, events: SimEvent[]): void {
  const folks = hostOthers(state).sort((a, b) => a.id - b.id);
  const speakers = folks.filter((a) => !a.asleep && willGossip(daimon.seen?.[a.id], day));
  for (const speaker of speakers) {
    const heard = folks
      .filter((a) => a.id !== speaker.id && !a.asleep &&
        !daimon.seen?.[a.id]?.told && apart(a, speaker) <= GOSSIP_RANGE)
      .sort((a, b) => apart(a, speaker) - apart(b, speaker) || a.id - b.id)[0];
    if (!heard) continue;
    const seen = witnessOf(daimon, speaker.id);
    seen.gossipDay = day;
    const theirs = witnessOf(daimon, heard.id);
    addUncanny(theirs, GOSSIP_UNCANNY);
    theirs.signs = Math.min(GOSSIP_SIGNS_CAP, theirs.signs + 1);
    note(events, heard,
      `${speaker.name} has been telling ${heard.name} about the strange things. ` +
      `${heard.name} believes a little of it now (uncanny ${beliefOf(theirs).uncanny}, ` +
      `mundane ${beliefOf(theirs).mundane}).`);
  }
}

// Signs fade by one a day; a question left hanging counts as silence.
export function updateWitnesses(state: SimState, hero: ActorState, events: SimEvent[]): void {
  const daimon = daimonOf(state);
  if (daimon.asking && state.step >= daimon.asking.until &&
      answerDaimon(state, hero, "silence", events)) delete daimon.asking;
  const day = dayAtStep(state.step);
  if (daimon.seenDay === day) return;
  if (daimon.seenDay !== undefined) {
    gossip(state, daimon, day, events);
    for (const seen of Object.values(daimon.seen ?? {})) {
      seen.signs = Math.max(0, seen.signs - (day - daimon.seenDay));
      // E-2: with no fresh sign, time explains a little away.
      if (seen.signs === 0 && !seen.told && beliefOf(seen).net > 0) addMundane(seen);
    }
  }
  daimon.seenDay = day;
}

// Somewhere lit or at least home, well away from any predator.
function wakingPlace(state: SimState, hero: ActorState): { x: number; y: number; name: string } {
  const wolves = state.entities.filter((e) => e.kind === "predator");
  const open = (x: number, y: number): boolean =>
    passable(state.world, Math.floor(x), Math.floor(y)) && wolves.every((w) => Math.hypot(w.x - x, w.y - y) > 8);
  const places = state.entities.filter((e) => (e.kind === "campfire" && e.lit) || (e.kind === "shelter" && e.hut));
  places.sort((a, b) => apart(b, hero) - apart(a, hero)); // elsewhere: the farthest first
  for (const p of places) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      if (open(p.x + dx, p.y + dy)) {
        return { x: p.x + dx, y: p.y + dy, name: p.kind === "campfire" ? "a fire" : "a hut" };
      }
    }
  }
  const [x, y] = state.world.start;
  return { x: x + 0.5, y: y + 0.5, name: "the heart of the village" };
}

function deed(state: SimState, hero: ActorState, events: SimEvent[]): string {
  const food = bestFood(hero);
  if (food && nextFloat(state) < 0.5) {
    removeItem(hero, food, 1, events, false);
    hero.needs.hunger = clamp(hero.needs.hunger + 20);
    return "Food is gone from your pack.";
  }
  const mate = hostOthers(state).sort((a, b) => apart(a, hero) - apart(b, hero))[0];
  if (!mate) return "Your feet are caked in mud.";
  mate.rel.bond = clamp(mate.rel.bond - 8);
  mate.rel.grievance = clamp(mate.rel.grievance + 8);
  return `${mate.name} will not meet your eye. Something harsh was said.`;
}

// Hold 100: warned, then the night is gone (plan.md, "Breaking point").
export function updateBreaking(state: SimState, hero: ActorState, events: SimEvent[]): void {
  const daimon = daimonOf(state);
  const night = isNightAtStep(state.step);
  if (daimon.night !== undefined) {
    if (hero.asleep && night) return;
    note(events, hero, `You wake by ${daimon.night}`);
    delete daimon.night;
    return;
  }
  if (daimon.breakAt === undefined) {
    if (daimon.hold < D.HOLD_MAX - 0.5 || !night || state.heroAutoHold ||
        dayAtStep(state.step) <= D.SAFE_DAYS) return;
    daimon.breakAt = state.step + D.BREAK_WARN;
    note(events, hero, "\"You are tired. Give me the night.\" The world tilts.");
    return;
  }
  if (state.step < daimon.breakAt) return;
  delete daimon.breakAt;
  delete daimon.slip;
  delete daimon.offer;
  delete daimon.asking;
  const place = wakingPlace(state, hero);
  interruptAction(hero, "collapsed", events);
  clearMovement(hero);
  hero.order = null;
  hero.task = null;
  hero.x = place.x;
  hero.y = place.y;
  daimon.night = `${place.name}. ${deed(state, hero, events)}`;
  daimon.hold = D.BREAK_HOLD;
  hero.asleep = true;
  hero.collapseStepsLeft = COLLAPSE_STEPS;
}
