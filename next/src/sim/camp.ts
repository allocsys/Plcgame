// Camp queries and camp sense (S6-T1): which building stands
// where, who is under cover (capacity enforced in actor order,
// old world/camp.js), bench/firepit lookups, and the duplicate
// redirect (old planning/camp-sense.js): no second shelter, rack,
// bench, storage, firepit, garden or lookout within camp range
// unless the first is full or too far; upgrading (shelter to hut
// or wing, firepit to hearth) is preferred over building anew.

import {
  BUILDINGS, STORE_CAP, TENT_EXPAND, canPayBuild, coverKeeps,
  restQuality, wetChillShare,
} from "../rules/buildings.ts";
import { CAMP_RANGE } from "../rules/companions.ts";
import { FIRE_LEVELS } from "../rules/fire.ts";
import { skillLevelFromXp } from "../rules/actions.ts";
import { entitiesOfKind } from "./spatial.ts";
import type { SimEvent } from "./events.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { livingParty } from "./state.ts";

export { CAMP_RANGE };

const tileOf = (e: { x: number; y: number }): [number, number] =>
  [Math.floor(e.x), Math.floor(e.y)];

export function buildingsOf(state: SimState, kind: string): EntityState[] {
  return entitiesOfKind(state, kind).slice();
}
export function buildingOnTile(
  state: SimState, kind: string, i: number, j: number,
): EntityState | null {
  return entitiesOfKind(state, kind).find((e) => {
    const [x, y] = tileOf(e);
    return x === i && y === j;
  }) ?? null;
}
// The building of a kind the actor stands at (same tile, or
// within arm's reach of its centre).
export function buildingNear(
  state: SimState, kind: string, x: number, y: number, range = 1.2,
): EntityState | null {
  let best: EntityState | null = null;
  let bestDist = range;
  for (const e of entitiesOfKind(state, kind)) {
    const d = Math.hypot(e.x - x, e.y - y);
    if (d <= bestDist) { best = e; bestDist = d; }
  }
  return best;
}
export function benchNear(state: SimState, actor: ActorState): EntityState | null {
  return buildingNear(state, "bench", actor.x, actor.y);
}
// Research stations (plan.md 18, new play): standing by a workbench (tier 1)
// or the smithy (tier 2) once teaches the host its recipes for good.
const learnedAt = (state: SimState, actor: ActorState, tier: number): boolean =>
  state.newPlay === true && actor.id === state.actors[0]?.id && (state.learnedTier ?? 0) >= tier;
export const benchReady = (state: SimState, actor: ActorState): boolean =>
  learnedAt(state, actor, 1) || benchNear(state, actor) !== null;
export const smithReady = (state: SimState, actor: ActorState): boolean =>
  learnedAt(state, actor, 2) || smithNear(state, actor);
export function learnStations(state: SimState, events: SimEvent[]): void {
  const hero = state.actors[0];
  if (!state.newPlay || !hero || hero.dead) return;
  const tier = smithNear(state, hero) ? 2 : benchNear(state, hero) ? 1 : 0;
  if (tier <= (state.learnedTier ?? 0)) return;
  state.learnedTier = tier;
  events.push({ type: "note", actor: hero.id, text: tier === 2
    ? "You watch the smith and understand iron work. You will not forget it."
    : "At the workbench you see how the finer tools go together. You will not forget it." });
}
export function kilnNear(state: SimState, actor: ActorState): EntityState | null {
  return buildingNear(state, "kiln", actor.x, actor.y);
}
// Smith work (plan.md 18): iron is only made beside the smithy upriver,
// which stands in for the kiln and the workbench.
export const SMITH_WORK: ReadonlySet<string> = new Set(["iron", "ironaxe", "ironknife", "ironpick", "plough", "clock", "press"]);
export const SMITH_REFUSAL = "Iron needs a smith: take ore and wood upriver to the smithy.";
export function smithNear(state: SimState, actor: ActorState): boolean {
  const near = (e: EntityState): boolean =>
    Math.abs(e.x - actor.x) + Math.abs(e.y - actor.y) <= 3;
  return entitiesOfKind(state, "forge").some(near) ||
    entitiesOfKind(state, "shelter").some((e) => e.species === "forge" && near(e));
}
export function millNear(state: SimState, actor: ActorState): EntityState | null {
  return buildingNear(state, "mill", actor.x, actor.y);
}
export function lookoutNear(state: SimState, actor: ActorState): EntityState | null {
  return buildingNear(state, "lookout", actor.x, actor.y);
}
// Fireplace level of the firepit at a point (0 = bare campfire).
export function fireLevelNear(state: SimState, x: number, y: number): number {
  const pit = buildingNear(state, "firepit", x, y, 1.6);
  return pit ? Math.max(1, Math.min(3, pit.level || 1)) : 0;
}
export function storedCount(pit: EntityState): number {
  return pit.stored.reduce((n, s) => n + s.count, 0);
}

// ---- Cover (old camp.js sheltered/hutCover/shelterFull) ----
export interface Cover {
  sheltered: boolean;
  hut: boolean;
  cave: boolean;
  ins: number;
  // Standing at a shelter whose capacity is already taken by
  // earlier actors: sleep rough beside it, named as such.
  full: boolean;
  // A bed of leaves at the actor's feet (rest quality, mood).
  bed: boolean;
  shelter: EntityState | null;
  coverKeeps: number;
  wetChillShare: number;
  restQuality: number;
}

export function coverFor(state: SimState, actor: ActorState): Cover {
  const cave = entitiesOfKind(state, "site").some((e) =>
    e.species === "cave" &&
    Math.floor(e.x) === Math.floor(actor.x) &&
    Math.floor(e.y) === Math.floor(actor.y));
  const shelter = buildingNear(state, "shelter", actor.x, actor.y, 1.0);
  let sheltered = cave;
  let full = false;
  if (shelter && !cave) {
    // Capacity in fixed actor order (hero first): rank among the
    // living party standing at this shelter.
    const here = livingParty(state).filter((a) =>
      buildingNear(state, "shelter", a.x, a.y, 1.0) === shelter);
    const rank = here.findIndex((a) => a.id === actor.id);
    sheltered = rank >= 0 && rank < shelter.cap;
    full = !sheltered;
  }
  const hut = !!shelter?.hut && sheltered && !cave;
  const ins = shelter && !cave ? shelter.ins : 0;
  const bed = buildingNear(state, "bed", actor.x, actor.y, 1.0) !== null;
  return {
    sheltered, hut, cave, ins, full, bed, shelter,
    coverKeeps: coverKeeps({ hut, cave, ins }),
    wetChillShare: wetChillShare({ sheltered, hut, cave, ins }),
    restQuality: restQuality({ sheltered, hut, cave, ins, bed }),
  };
}

// ---- Camp sense (old camp-sense.js, entity form) ----
// How good this actor is at laying out a camp, 0..1: intelligence,
// building experience and learned campSense.
export function campQuality(actor: ActorState): number {
  const int = actor.stats?.int ?? 3;
  const building = skillLevelFromXp(actor.skillXp.building);
  const sense = Math.max(0, Math.min(100, actor.campSense ?? 0));
  return Math.max(0, Math.min(1,
    0.12 + (int - 1) * 0.13 + Math.min(building, 5) * 0.05 + sense / 140));
}
export const campReach = (actor: ActorState): number =>
  Math.round(8 - 6 * campQuality(actor));

const LESSON = { duplicate: 22, siting: 14, trek: 9 } as const;
export function learnCamp(
  actor: ActorState, kind: keyof typeof LESSON,
): string | null {
  const int = actor.stats?.int ?? 3;
  const before = Math.max(0, Math.min(100, actor.campSense ?? 0));
  actor.campSense = Math.max(0, Math.min(100,
    Math.round((before + LESSON[kind] * (0.65 + int * 0.14)) * 10) / 10));
  return {
    duplicate: "No sense in two of those — the camp already has one.",
    siting: "Lesson learned: build where the camp is, not where you happen to stand.",
    trek: "Lesson learned: scattered stations mean long treks between them.",
  }[kind];
}

export interface CampRedirect {
  act: string;
  target: EntityState;
  upgrade: boolean;
  why: string;
}

const DUPLICATE_KINDS = ["shelter", "rack", "storage", "firepit", "bench", "garden", "lookout", "kiln", "wellhouse", "mill"];

// Is building `act` here a wasted duplicate? Returns a redirect
// to walk to / upgrade what stands, or null when building anew
// is right (none near, full, too far to serve). The fire rule
// already lives in party-ai jobForAct.
export function campDuplicate(
  state: SimState, actor: ActorState, act: string,
): CampRedirect | null {
  if (act === "hut" || act === "expand" || act === "insulate") return null;
  if (act === "hearth") {
    const pit = buildingsOf(state, "firepit")
      .filter((e) => Math.hypot(e.x - actor.x, e.y - actor.y) <= CAMP_RANGE)
      .sort((a, b) => Math.hypot(a.x - actor.x, a.y - actor.y) -
        Math.hypot(b.x - actor.x, b.y - actor.y))[0];
    return pit && pit.level >= 3
      ? { act: "goto", target: pit, upgrade: false,
          why: "The stone fireplace is already as good as fire gets." }
      : null;
  }
  if (!DUPLICATE_KINDS.includes(act)) return null;
  const near = buildingsOf(state, act)
    .map((e) => ({ e, d: Math.hypot(e.x - actor.x, e.y - actor.y) }))
    .filter((r) => r.d <= CAMP_RANGE)
    .sort((a, b) => a.d - b.d);
  if (!near.length) return null;
  const full = (e: EntityState): boolean =>
    act === "storage" && storedCount(e) >= STORE_CAP;
  if (near.every((r) => full(r.e))) return null; // full: a second pit earns its place
  const r = (near.find((x) => !full(x.e)) ?? near[0]) as { e: EntityState; d: number };
  const partySize = livingParty(state).length || 1;
  if (act === "shelter" && partySize > r.e.cap &&
      canPayBuild(actor.inv, TENT_EXPAND[r.e.cap + 1] ?? {})) {
    return { act: "expand", target: r.e, upgrade: true,
      why: `No sense in a second shelter — you add a wing to the camp tent so it sleeps ${r.e.cap + 1} instead.` };
  }
  if (act === "shelter" && !r.e.hut &&
      canPayBuild(actor.inv, (BUILDINGS.hut as { make: Record<string, number> }).make)) {
    return { act: "hut", target: r.e, upgrade: true,
      why: "No sense in a second shelter — you upgrade the camp shelter to a hut instead." };
  }
  if (act === "firepit" && r.e.level >= 1 && r.e.level < 3) {
    const cost = FIRE_LEVELS[r.e.level + 1]?.make ?? {};
    if (canPayBuild(actor.inv, cost)) {
      return { act: "hearth", target: r.e, upgrade: true,
        why: `No sense in a second firepit — you upgrade the camp ${FIRE_LEVELS[r.e.level]?.name} to a ${FIRE_LEVELS[r.e.level + 1]?.name} instead.` };
    }
  }
  const names: Record<string, string> = {
    shelter: "shelter", rack: "drying rack", storage: "storage pit",
    firepit: "firepit", bench: "workbench", garden: "garden plot", lookout: "lookout", kiln: "kiln", wellhouse: "well-house", mill: "mill",
  };
  return { act: "goto", target: r.e, upgrade: false,
    why: `No sense in two ${names[act] ?? act}s — the camp already has one, so you go to it instead.` };
}
