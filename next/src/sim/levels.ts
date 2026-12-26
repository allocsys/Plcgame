// Earning levels and picking perks (RW-2c). Only the watched hero in new
// play grows; perks are lost with the host (host-change.ts).
import {
  PERK_INFO, XP_BUILD, XP_NEW_CRAFT, XP_SURVIVED, levelFor, perkOffer,
  type Growth, type Perk,
} from "../rules/levels.ts";
import { STEPS_PER_DAY } from "../rules/time-scale.ts";
import type { SimEvent } from "./events.ts";
import type { ActorState, SimState } from "./state.ts";

const BUILDS = new Set(("shelter rack hut expand insulate storage firepit hearth lookout garden " +
  "bench chest cookpot wall gate well forge kiln wellhouse mill bed raft enlarge").split(" "));
const CRAFTS = new Set(["make", "cook", "fire"]);

export function grantLevelXp(state: SimState, actor: ActorState, xp: number, events: SimEvent[]): void {
  if (!state.newPlay || actor !== state.actors[0] || actor.dead) return;
  const growth = (actor.growth ??= { xp: 0, perks: [], made: [] });
  const before = levelFor(growth.xp);
  growth.xp += xp;
  const level = levelFor(growth.xp);
  if (level > before) {
    events.push({ type: "note", actor: actor.id, text: `You reach level ${level}. Pick a perk.` });
  }
}

// Reads the step's events so far: finished builds, first-time crafts,
// and the dawn of each new day.
export function updateLevels(state: SimState, events: SimEvent[]): void {
  const hero = state.actors[0];
  if (!state.newPlay || !hero || hero.dead || state.parasite.adrift) return;
  for (const event of [...events]) {
    if (event.type !== "actionCompleted" || event.actor !== hero.id) continue;
    if (events.some((e) => e.type === "actionFailed" && e.actor === hero.id && e.action === event.action)) continue;
    if (BUILDS.has(event.action)) grantLevelXp(state, hero, XP_BUILD, events);
    else if (CRAFTS.has(event.action)) {
      const key = event.item ?? event.action;
      const growth = (hero.growth ??= { xp: 0, perks: [], made: [] });
      if (growth.made.includes(key)) continue;
      growth.made.push(key);
      grantLevelXp(state, hero, XP_NEW_CRAFT, events);
    }
  }
  if (state.step > 0 && state.step % STEPS_PER_DAY === 0) grantLevelXp(state, hero, XP_SURVIVED, events);
}

// Returns a reject reason, or null.
export function applyPerk(state: SimState, actor: ActorState, perk: Perk, events: SimEvent[]): string | null {
  if (!state.newPlay || actor !== state.actors[0] || actor.dead) return "You cannot pick a perk now.";
  if (!perkOffer(actor.growth)?.includes(perk)) return "That perk is not on offer.";
  (actor.growth as Growth).perks.push(perk);
  events.push({ type: "note", actor: actor.id, text: `${PERK_INFO[perk].name}: ${PERK_INFO[perk].info}` });
  return null;
}

// A loaded save keeps only whole, known values.
export function cleanGrowth(value: unknown): Growth | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const raw = value as Partial<Record<keyof Growth, unknown>>;
  const list = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  return {
    xp: typeof raw.xp === "number" && Number.isFinite(raw.xp) && raw.xp > 0 ? raw.xp : 0,
    perks: list(raw.perks).filter((p): p is Perk => Object.hasOwn(PERK_INFO, p)),
    made: list(raw.made),
  };
}
