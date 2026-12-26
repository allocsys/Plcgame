// The Purger in the sim (plan.md 8c, P7g-2). A keen, distrustful
// companion sees the carriers' tells and starts to hunt them. Once a
// game hour his heat rises with what he sees; he tests carriers, a
// failed test marks one, he warns the host, and at full heat the
// marked man is purged. The player's four answers (soften, scare,
// forget, infect) go through the `purger` command. Rolls come from
// state.rng, one draw per decision and only when one is made, so a run
// with no carriers never touches the stream. Numbers live in
// rules/purger.ts.
import { effectsOf } from "../rules/branches.ts";
import { spendFocus } from "../rules/focus.ts";
import { CARRIER_MIN_LEVEL, canSeed, clearInfection, infectChance, isCarrier, isInfected, seed } from "../rules/infection.ts";
import { openness } from "../rules/mind.ts";
import { XP_AT, levelAt } from "../rules/parasite.ts";
import {
  AFTER_PURGE_HEAT, CALM_MAX, EXPOSE_HEAT, EXPOSE_SUSPICION, FORGET_CORRUPTION, FORGET_FAIL_HEAT, FORGET_FAIL_SUSPICION,
  FORGET_FOCUS, HEAT_FADE, HEAT_MAX, INFECT_FAIL_HEAT, INFECT_FAIL_SUSPICION, INFECT_FOCUS, PURGE_BOND, PURGE_HEAT,
  PURGE_MOOD, PURGE_SUSPICION, PURGE_XP_SHARE, SCARE_BOND, SCARE_EASE_HEAT, SCARE_FAIL_HEAT, SCARE_FAIL_SUSPICION,
  SCARE_FOCUS, SCARE_GRIEVANCE, SCARE_MOOD, SOFTEN_BOND, SOFTEN_FAIL_HEAT, SOFTEN_FAIL_SUSPICION, SOFTEN_FOCUS,
  TELL_SEEDED_WEIGHT, TEST_FAIL_HEAT, TEST_HEAT, TEST_KINDS, TEST_PASS_HEAT, WATCH_HEAT,
  eligible, forgetChance, heatGain, hunterInfectChance, isPurgerAction, restSteps, scareChance, softenChance,
  spawnChance, testFail, testGapSteps, zeal,
} from "../rules/purger.ts";
import type { PurgerState } from "../rules/purger.ts";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK } from "../rules/time-scale.ts";
import type { SimEvent } from "./events.ts";
import { answerHunter } from "./hunter.ts";
import { infectedCount } from "./infection.ts";
import { gainSuspicion } from "./parasite.ts";
import { nextFloat } from "./rng.ts";
import type { ActorState, SimState } from "./state.ts";
import { companionsOf } from "./state.ts";

function say(state: SimState, events: SimEvent[], text: string): void {
  const hero = state.actors[0];
  if (hero) events.push({ type: "note", actor: hero.id, text });
}

const zealOf = (actor: ActorState): number => zeal(actor.stats.intuition, actor.traits);

// How much of the voice shows: a full carrier counts 1, a seed a half.
// The hunter himself is never infected, so he never counts.
function tellsSeen(state: SimState): number {
  let seen = 0;
  for (const actor of companionsOf(state)) {
    const stage = actor.mind.infection.stage;
    if (stage === "carrier") seen += 1;
    else if (stage === "seeded") seen += TELL_SEEDED_WEIGHT;
  }
  return seen;
}

function heatUp(purger: PurgerState, amount: number): void {
  purger.heat = Math.max(0, Math.min(HEAT_MAX, purger.heat + amount));
}

function hunterOf(state: SimState): ActorState | null {
  const id = state.parasite.purger.hunter;
  return id === null ? null : companionsOf(state).find((a) => a.id === id) ?? null;
}

// The marked man, if he still carries the thread.
function markedMan(state: SimState): ActorState | null {
  const id = state.parasite.purger.marked;
  if (id === null) return null;
  const man = companionsOf(state).find((a) => a.id === id);
  return man && isInfected(man.mind.infection) ? man : null;
}

// The hunt is over: he gave up, was softened, forgot, or is gone.
// Nobody else rises for a while.
function endHunt(state: SimState): void {
  const purger = state.parasite.purger;
  purger.hunter = null;
  purger.heat = 0;
  purger.known = false;
  purger.lastTest = null;
  purger.marked = null;
  purger.told = false;
  purger.silencedUntil = null;
  purger.restUntil = state.step + restSteps();
}

function calmHim(state: SimState, actor: ActorState): void {
  const purger = state.parasite.purger;
  purger.calm = [...purger.calm.filter((id) => id !== actor.id), actor.id].slice(-CALM_MAX);
  endHunt(state);
}

// A keen companion, not carrying the thread and not calmed before,
// may take it upon himself. The keenest is the one who rises.
function spawn(state: SimState): void {
  const purger = state.parasite.purger;
  if (state.step < purger.restUntil) return;
  const seen = tellsSeen(state);
  if (!(seen > 0)) return;
  let pick: ActorState | null = null;
  let best = 0;
  for (const actor of companionsOf(state)) {
    if (isInfected(actor.mind.infection) || purger.calm.includes(actor.id)) continue;
    const z = zealOf(actor);
    if (eligible(z) && z > best) {
      pick = actor;
      best = z;
    }
  }
  if (!pick || nextFloat(state) >= spawnChance(best, seen)) return;
  purger.hunter = pick.id;
  purger.heat = 0;
  purger.known = false;
  purger.lastTest = null;
  purger.marked = null;
  purger.told = false;
  purger.silencedUntil = null;
}

// He puts the most obvious carrier through a trial.
function testOne(state: SimState, hunter: ActorState, events: SimEvent[]): void {
  const purger = state.parasite.purger;
  purger.lastTest = state.step;
  const pool = companionsOf(state).filter((a) => a !== hunter && isInfected(a.mind.infection));
  const subject = pool.find((a) => isCarrier(a.mind.infection)) ?? pool[0];
  if (!subject) return;
  const kind = TEST_KINDS[Math.floor(state.step / STEPS_PER_OLD_TICK) % TEST_KINDS.length] ?? "a ritual";
  if (nextFloat(state) < testFail(isCarrier(subject.mind.infection), subject.stats.will, hunter.stats.intuition)) {
    purger.marked = subject.id;
    purger.told = false;
    heatUp(purger, TEST_FAIL_HEAT);
    events.push({ type: "note", actor: hunter.id, text: `${hunter.name} puts ${subject.name} through ${kind}, and does not like what he sees.` });
  } else {
    heatUp(purger, -TEST_PASS_HEAT);
    events.push({ type: "note", actor: hunter.id, text: `${subject.name} bears ${kind} without a flinch.` });
  }
}

// The marked man is dragged out and the thread torn from him.
function purge(state: SimState, man: ActorState, hunter: ActorState, events: SimEvent[]): void {
  const purger = state.parasite.purger;
  const parasite = state.parasite;
  const host = state.actors[0];
  clearInfection(man.mind.infection);
  const floor = XP_AT[parasite.level - 1] ?? 0; // it costs xp, never a level
  parasite.xp = Math.max(floor, parasite.xp - parasite.xp * PURGE_XP_SHARE);
  parasite.level = levelAt(parasite.xp);
  man.mood = Math.max(0, man.mood - PURGE_MOOD);
  man.rel.bond = Math.max(0, man.rel.bond - PURGE_BOND);
  if (host) gainSuspicion(state, host.mind, PURGE_SUSPICION);
  purger.purged += 1;
  purger.marked = null;
  purger.told = false;
  purger.heat = AFTER_PURGE_HEAT;
  events.push({ type: "note", actor: hunter.id, text: `${hunter.name} drags ${man.name} through a night of prayer, and the thread in him tears loose.` });
}

// Once a game hour while the voice has a living host.
export function updatePurger(state: SimState, events: SimEvent[]): void {
  if (state.step === 0 || state.step % STEPS_PER_OLD_TICK !== 0) return;
  const host = state.actors[0];
  const parasite = state.parasite;
  const purger = parasite.purger;
  if (!host || host.dead || parasite.adrift) return;
  if (purger.hunter === null) {
    spawn(state);
    return;
  }
  const hunter = hunterOf(state);
  if (!hunter || isInfected(hunter.mind.infection)) {
    endHunt(state); // gone, deserted, or he took the thread some other way
    return;
  }
  if (purger.marked !== null && !markedMan(state)) {
    purger.marked = null;
    purger.told = false;
  }
  if (purger.silencedUntil !== null) {
    if (state.step < purger.silencedUntil) return; // scared quiet: nothing grows
    purger.silencedUntil = null;
  }
  const seen = tellsSeen(state);
  if (seen > 0) heatUp(purger, heatGain(seen, zealOf(hunter)));
  else heatUp(purger, -HEAT_FADE);
  if (purger.heat <= 0 && !(seen > 0)) {
    endHunt(state); // nothing left to see: he lets it go
    return;
  }
  if (!purger.known && purger.heat >= WATCH_HEAT) {
    purger.known = true;
    events.push({ type: "note", actor: hunter.id, text: `${hunter.name} has been watching the others closely, and counting.` });
  }
  if (purger.heat >= TEST_HEAT && (purger.lastTest === null || state.step - purger.lastTest >= testGapSteps())) {
    testOne(state, hunter, events);
  }
  const man = markedMan(state);
  if (man && !purger.told && purger.heat >= EXPOSE_HEAT) {
    gainSuspicion(state, host.mind, EXPOSE_SUSPICION);
    purger.told = true;
    events.push({ type: "note", actor: hunter.id, text: `${hunter.name} takes the host aside. "${man.name} is not himself. Something has hold of him."` });
  }
  if (man && purger.heat >= PURGE_HEAT) purge(state, man, hunter, events);
}

// The `purger` command: soften, scare, forget or infect the hunter.
// Returns a reject reason, or null.
export function applyPurger(state: SimState, action: unknown, events: SimEvent[]): string | null {
  if (!isPurgerAction(action)) return "there is no such answer";
  if (state.newPlay) return answerHunter(state, action, events);
  if (action === "reassure" || action === "cloud") return "there is no such answer";
  const parasite = state.parasite;
  const purger = parasite.purger;
  const host = state.actors[0];
  if (!host || host.dead || parasite.adrift) return "the voice has no host";
  const hunter = purger.known ? hunterOf(state) : null;
  if (!hunter) return "there is no hunter you know of";
  const z = zealOf(hunter);
  if (action === "soften") {
    const chance = softenChance(parasite.level, hunter.rel.bond, z);
    if (!spendFocus(parasite, SOFTEN_FOCUS)) return "not enough focus";
    if (nextFloat(state) < chance) {
      hunter.rel.bond = Math.min(100, hunter.rel.bond + SOFTEN_BOND);
      calmHim(state, hunter);
      say(state, events, `${hunter.name} lets his suspicion go. He decides the others mean no harm.`);
    } else {
      heatUp(purger, SOFTEN_FAIL_HEAT);
      gainSuspicion(state, host.mind, SOFTEN_FAIL_SUSPICION);
      say(state, events, `${hunter.name} will not be talked round. He looks at the host a moment too long.`);
    }
    return null;
  }
  if (action === "scare") {
    if (purger.silencedUntil !== null && state.step < purger.silencedUntil) return "he is already frightened quiet";
    const chance = scareChance(hunter.stats.will, z);
    if (!spendFocus(parasite, SCARE_FOCUS)) return "not enough focus";
    if (nextFloat(state) < chance) {
      purger.silencedUntil = state.step + STEPS_PER_DAY;
      heatUp(purger, -SCARE_EASE_HEAT);
      hunter.rel.grievance = Math.min(100, hunter.rel.grievance + SCARE_GRIEVANCE);
      hunter.rel.bond = Math.max(0, hunter.rel.bond - SCARE_BOND);
      hunter.mood = Math.max(0, hunter.mood - SCARE_MOOD);
      say(state, events, `Something cold passes through ${hunter.name}. He keeps his mouth shut, for now.`);
    } else {
      heatUp(purger, SCARE_FAIL_HEAT);
      gainSuspicion(state, host.mind, SCARE_FAIL_SUSPICION);
      say(state, events, `${hunter.name} shakes off the dread and stares around the camp, looking for its source.`);
    }
    return null;
  }
  if (action === "forget") {
    const chance = forgetChance(parasite.level, hunter.stats.int);
    if (!spendFocus(parasite, FORGET_FOCUS)) return "not enough focus";
    if (nextFloat(state) < chance) {
      parasite.taint.corruption = Math.min(100, parasite.taint.corruption + FORGET_CORRUPTION);
      endHunt(state); // he may take it up again, once the camp has rested
      say(state, events, `${hunter.name} frowns, and cannot recall what he was so sure of.`);
    } else {
      heatUp(purger, FORGET_FAIL_HEAT);
      gainSuspicion(state, host.mind, FORGET_FAIL_SUSPICION);
      say(state, events, `${hunter.name} holds his head, then remembers more than before.`);
    }
    return null;
  }
  // infect
  if (parasite.level < CARRIER_MIN_LEVEL) return "the voice is too weak to seed anyone";
  if (!canSeed(infectedCount(state), parasite.level, effectsOf(parasite.branches, parasite.level).carriers)) {
    return "the voice cannot hold another thread";
  }
  const chance = hunterInfectChance(infectChance({
    open: openness(hunter.stats, hunter.traits),
    mood: hunter.mood,
    tired: 100 - hunter.needs.energy,
    level: parasite.level,
  }));
  if (!spendFocus(parasite, INFECT_FOCUS)) return "not enough focus";
  if (nextFloat(state) < chance) {
    seed(hunter.mind.infection, state.step);
    calmHim(state, hunter);
    say(state, events, `A thread of the voice takes hold in ${hunter.name}, and he stops hunting.`);
  } else {
    heatUp(purger, INFECT_FAIL_HEAT);
    gainSuspicion(state, host.mind, INFECT_FAIL_SUSPICION);
    say(state, events, `${hunter.name} recoils from something in the dark of his own head, and grips his charm.`);
  }
  return null;
}
