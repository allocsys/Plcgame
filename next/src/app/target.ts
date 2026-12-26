// Direct control target choice (plan.md section 4): a tapped thing wins
// while it is near, else the best thing beside the hero.
import { actionsFor } from "../rules/entities.ts";
import { rawCount } from "../sim/inventory.ts";
import type { EntityState, SimState } from "../sim/state.ts";
import { validateAction } from "../sim/validate.ts";

const TAPPED_RANGE = 6;
const NEAR_RANGE = 1.5;

export interface Target {
  id: number;
  action: string;
  label: string;
  // Why it cannot be done, or null.
  reason: string | null;
}

// Items on the ground first, then resources, then what was built.
const RESOURCES = new Set(["tree", "bush", "rocks", "water", "swamp", "animal", "trap"]);
const rank = (kind: string): number => (kind === "item" ? 0 : RESOURCES.has(kind) ? 1 : 2);

function targetFor(state: SimState, entity: EntityState): Target | null {
  const hero = state.actors[0];
  if (!hero || entity.kind === "predator") return null;
  if (entity.kind === "animal" && entity.animalMode === "gone") return null;
  if (entity.kind === "site" && !entity.seen) return null;
  const first = actionsFor(entity.kind, {
    lit: entity.lit,
    hasRaw: rawCount(hero) > 0,
    hasDirtyWater: hero.water.dirty > 0,
    item: entity.item,
    species: entity.species,
    dogFollowing: state.dog.following,
    dogTamed: state.dog.state === "tamed",
    hut: entity.hut, cap: entity.cap, ins: entity.ins,
    level: entity.level,
    planted: entity.plantedStep >= 0,
    ripe: entity.plantedStep >= 0 && state.step >= entity.doneStep,
    looted: entity.looted,
    dryingReady: entity.drying.some((b) => state.step >= b.doneStep),
    dryingCount: entity.drying.length,
    hull: entity.hull, size: entity.size,
  })[0];
  if (!first) return null;
  // Sleeping is an order, not an action; the rest are checked as if beside it.
  const reason = first.action === "sleep" ? null
    : validateAction(state, { ...hero, x: entity.x, y: entity.y }, first.action, entity.id);
  return { id: entity.id, action: first.action, label: first.label, reason };
}

// Everything a tap could pick, nearest first: what Tab steps through.
export function targetIds(state: SimState): number[] {
  const hero = state.actors[0];
  if (!hero || hero.dead) return [];
  const away = (e: EntityState): number => Math.hypot(e.x - hero.x, e.y - hero.y);
  return state.entities.filter((e) => away(e) <= TAPPED_RANGE && targetFor(state, e))
    .sort((a, b) => away(a) - away(b)).map((e) => e.id);
}

export function pickTarget(state: SimState, tapped: number | null): Target | null {
  const hero = state.actors[0];
  if (!hero || hero.dead) return null;
  const away = (e: EntityState): number => Math.hypot(e.x - hero.x, e.y - hero.y);
  const chosen = state.entities.find((e) => e.id === tapped);
  if (chosen && away(chosen) <= TAPPED_RANGE) {
    const target = targetFor(state, chosen);
    if (target) return target;
  }
  // Lower is better: kind rank, then distance with a bonus for what is in front.
  const score = (e: EntityState): number => {
    const d = away(e);
    const front = d ? ((e.x - hero.x) * Math.cos(hero.facing) + (e.y - hero.y) * Math.sin(hero.facing)) / d : 1;
    return rank(e.kind) * 10 + d - front * 0.5;
  };
  const near = state.entities.filter((e) => away(e) <= NEAR_RANGE).sort((a, b) => score(a) - score(b));
  for (const entity of near) {
    const target = targetFor(state, entity);
    if (target) return target;
  }
  return null;
}
