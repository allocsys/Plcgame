// The Discovery branch (plan.md section 8): at Aware the host may
// notice the voice, stop, and speak to it. The player answers with an
// approach (the `discover` command); the sim rolls the outcome from
// state.rng using his stats, traits, mood, bonds and strain. If nobody
// answers he shrugs it off, so the game never waits. Flavour lines are
// templates here; the director can replace them in the normal turn call.

import { clamp } from "../rules/bonds.ts";
import {
  APPROACHES, APPROACH_PATH, DISCOVERY_WAIT_STEPS, FAIL_MOOD, FORGET_MOOD, FORGET_RESIDUE,
  HOSTILE_RETRY_STEPS, HOSTILE_SUSPICION, HOUR_STEPS, LOSE_LINE, OPEN_LINE, SCARE_MOOD,
  SILENCE_LINE, SILENCE_SUSPICION, WIN_LINE, assess, cleanLines, triggerChance,
} from "../rules/discovery.ts";
import type { Approach, Assessment, DiscoveryState, Profile } from "../rules/discovery.ts";
import { raiseResidue, stageOf } from "../rules/mind.ts";
import { PATH_XP } from "../rules/parasite.ts";
import { isNightAtStep } from "../rules/weather.ts";
import { startPath } from "./discovery-costs.ts";
import type { SimEvent } from "./events.ts";
import { earnXp } from "./parasite.ts";
import { nextFloat } from "./rng.ts";
import type { ActorState, SimState } from "./state.ts";
import { hostOf, hostOthers } from "./colony-roster.ts";

function note(events: SimEvent[], hero: ActorState, text: string): void {
  events.push({ type: "note", actor: hero.id, text });
}

// The director's line for this moment if it wrote one (used once), else
// the template.
function say(disc: DiscoveryState, key: string, template: string): string {
  const line = disc.lines[key];
  if (line === undefined) return template;
  delete disc.lines[key];
  return line;
}

// The director's batch of lines (command `discoveryLines`): replaces what
// was waiting. Junk is dropped; the host's mind is the only place they live.
export function applyDiscoveryLines(state: SimState, raw: unknown): void {
  const hero = hostOf(state);
  if (!hero || hero.dead) return;
  hero.mind.discovery.lines = cleanLines(raw);
}

export function profileOf(state: SimState, hero: ActorState): Profile {
  const mates = hostOthers(state);
  const bond = mates.length === 0 ? 0 : mates.reduce((sum, mate) => sum + mate.rel.bond, 0) / mates.length;
  const mind = hero.mind;
  return {
    stats: hero.stats, traits: hero.traits, mood: hero.mood, strain: mind.strain,
    hurt: hero.injury > 0 || hero.illness > 0,
    starving: hero.needs.hunger < 25 || hero.needs.thirst < 25,
    exhausted: hero.needs.energy < 30,
    alone: mates.length === 0, night: isNightAtStep(state.step), bond,
    helped: mind.discovery.helped, forgets: mind.discovery.forgets, hostile: mind.path === "hostile",
    taint: state.parasite.taint, tone: state.parasite.tone,
  };
}

// What each approach would be like right now: offered or greyed with a
// reason, and the odds. The UI shows the odds as tags, not numbers.
export function assessAll(state: SimState, hero: ActorState): Assessment[] {
  const profile = profileOf(state, hero);
  return APPROACHES.map((approach) => assess(approach, profile));
}

// Per-step check, called from updateMind. Opens the branch when he
// notices (rolled once an hour while Aware) and closes it again if
// nobody answers in time.
export function updateVoiceDiscovery(state: SimState, hero: ActorState, events: SimEvent[]): void {
  const mind = hero.mind;
  const disc = mind.discovery;
  if (disc.open !== null) {
    if (state.step - disc.open < DISCOVERY_WAIT_STEPS) return;
    disc.open = null;
    if (mind.path === "hostile") disc.lastFail = state.step;
    else mind.suspicion = Math.max(mind.residue, Math.min(mind.suspicion, SILENCE_SUSPICION));
    note(events, hero, say(disc, "silence", SILENCE_LINE));
    return;
  }
  if (stageOf(mind.suspicion) < 4 || hero.asleep || state.step % HOUR_STEPS !== 0) return;
  if (mind.path !== "none" && mind.path !== "hostile") return;
  if (mind.path === "hostile" && disc.lastFail !== null && state.step - disc.lastFail < HOSTILE_RETRY_STEPS) return;
  if (nextFloat(state) >= triggerChance(hero.stats)) return;
  disc.open = state.step;
  mind.pending = null;
  note(events, hero, say(disc, "open", OPEN_LINE));
}

// The player's answer. Returns a reject reason, or null when the
// approach was tried (whether it worked or not).
export function applyDiscover(
  state: SimState, hero: ActorState, approach: Approach, events: SimEvent[],
): string | null {
  if (hero.id !== hostOf(state)?.id) return "only the host can be approached";
  const mind = hero.mind;
  const disc = mind.discovery;
  if (disc.open === null) return "he is not waiting for an answer";
  const found = assessAll(state, hero).find((a) => a.approach === approach);
  if (!found) return `unknown approach ${String(approach)}`;
  if (!found.ok) return found.reason ?? "he will not hear that";
  disc.open = null;
  if (nextFloat(state) >= found.chance) {
    mind.path = "hostile";
    mind.suspicion = Math.max(mind.suspicion, HOSTILE_SUSPICION);
    disc.lastFail = state.step;
    hero.mood = clamp(hero.mood - FAIL_MOOD, 0, 100);
    startPath(state, mind);
    note(events, hero, say(disc, `lose.${approach}`, LOSE_LINE[approach]));
    return null;
  }
  if (approach === "forget") {
    mind.path = "none";
    disc.forgets += 1;
    disc.helped = Math.floor(disc.helped / 2);
    mind.recent = [];
    raiseResidue(mind, FORGET_RESIDUE);
    mind.suspicion = mind.residue;
    hero.mood = clamp(hero.mood - FORGET_MOOD, 0, 100);
  } else {
    mind.path = APPROACH_PATH[approach];
    if (approach === "scare") hero.mood = clamp(hero.mood - SCARE_MOOD, 0, 100);
  }
  startPath(state, mind);
  note(events, hero, say(disc, `win.${approach}`, WIN_LINE[approach]));
  earnXp(state, PATH_XP[mind.path], events); // Ally most, Partner and Cowed less, Forget none
  return null;
}
