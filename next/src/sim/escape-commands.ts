// Escape commands (S6-T1 part B): launch (plan + consent at
// command time, then the timed launch action carries the
// boarding choice encoded in its item), board/wave off the
// rescue boat, and character creation at new game. Called from
// step.ts; refusals come back as plain reasons.

import { cleanSheet, sheetMaxHp, sheetProblem } from "../rules/character.ts";
import { BACKGROUNDS } from "../rules/companions.ts";
import { interruptAction, startAction } from "./actions.ts";
import type { SimEvent } from "./events.ts";
import { boardRescue, dismissRescue, raftEntity } from "./escape.ts";
import { clearMovement } from "./movement.ts";
import type { ActorState, SimState } from "./state.ts";
import { heroOf } from "./state.ts";
import { planLaunch } from "./voyage.ts";

// Launch the raft: who boards is chosen here (ids, or everyone
// when unambiguous), companions consent or refuse before any
// time or supplies are spent, and the timed action resolves
// the voyage at completion (sim/effects-escape.ts).
export function applyLaunch(state: SimState, actor: ActorState,
  boarded: number[] | undefined, supplies: number | undefined,
  events: SimEvent[]): string | null {
  if (state.escape.over) return "The tale is over.";
  const planned = planLaunch(state, { boarded, supplies }, events);
  if ("reason" in planned) return planned.reason;
  const { plan } = planned;
  const item = `launch:${plan.boarded.map((a) => a.id).join(",")}:${plan.cap}`;
  actor.task = null;
  interruptAction(actor, "newOrder", events);
  clearMovement(actor);
  actor.order = { kind: "doAction", action: "launch", item };
  events.push({ type: "orderSet", actor: actor.id, orderKind: "doAction" });
  const raft = raftEntity(state);
  startAction(state, actor, "launch", raft?.id, events, item);
  return null;
}

export function applyBoardRescue(state: SimState, boarded: number[],
  events: SimEvent[]): string | null {
  if (!Array.isArray(boarded) || !boarded.every((n) => Number.isInteger(n))) {
    return "Choose who boards.";
  }
  return boardRescue(state, boarded, events);
}

export function applyDismissRescue(state: SimState,
  events: SimEvent[]): string | null {
  return dismissRescue(state, events);
}

// Character creation: only before the tale starts (step 0, no
// companions yet), a valid sheet applied to the hero — name,
// age, background (with its starting XP), traits, stats and
// the max HP they imply.
export function applyCreateCharacter(state: SimState, sheetIn: unknown,
  events: SimEvent[]): string | null {
  const hero = heroOf(state);
  if (!hero) return "No hero to create.";
  if (state.step > 0 || state.actors.length > 1 || state.escape.over) {
    return "The tale has already started.";
  }
  const sheet = cleanSheet(sheetIn, false);
  const problem = sheetProblem(sheet);
  if (problem) return problem;
  hero.name = sheet.name || hero.name;
  hero.age = sheet.age;
  hero.background = sheet.background;
  hero.traits = [...sheet.traits];
  hero.stats = { ...sheet.stats };
  hero.skillXp = { ...(BACKGROUNDS[sheet.background]?.xp ?? {}) };
  hero.needs.maxHp = sheetMaxHp(sheet);
  hero.needs.hp = hero.needs.maxHp;
  events.push({ type: "note", actor: hero.id,
    text: `${hero.name}, ${sheet.age}, ${sheet.background}, wakes on the shore.` });
  return null;
}
