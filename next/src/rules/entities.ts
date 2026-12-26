// Entities and depletion, ported from engine/world/depletion.js
// (stocks) and the tap meanings of engine/world/tiles.js. Trees,
// berry bushes, rocks, shore water and swamps spawn deterministically
// from the terrain, so the same seed gives the same island with the
// same things on it. The static terrain painter already draws trees,
// bushes, crags and puddles from the tile codes, so these entities
// are those drawings made tappable: the renderer draws no second copy
// (only campfires and ground items, which the painter does not know).
//
// Depletion (old STOCKS): each gathering act draws on a per-entity
// stock with a capacity and a regrowth time. A success takes one
// unit; a unit grows back every `back` old ticks, rescaled to steps
// (plan.md 12.2). Party scaling of capacity/regrowth returns with
// companions (Slice 4); a lone hero is exactly the old numbers.

import { itemDef } from "./items.ts";
import { isWaterSite } from "./sites.ts";
import type { TileGrid } from "./terrain.ts";
import { tileAt } from "./terrain.ts";
import { ticksToSteps } from "./time-scale.ts";

export type EntityKind =
  | "tree" | "bush" | "rocks" | "water" | "swamp" | "campfire" | "item" | "animal"
  | "trap" | "dog" | "predator"
  // Buildings and exploration sites (S6-T1).
  | "shelter" | "rack" | "storage" | "firepit" | "lookout" | "garden" | "bench" | "kiln" | "wellhouse" | "mill" | "wall" | "gate" | "forge"
  | "site";

// Stock capacity and regrowth (old ticks per unit back), per act.
// Regrowth retuned slower in S3-T6 (plan.md 12.3: forage 12->24,
// chop 16->32, fish 8->16, hunt 24->48) so a worked-out patch sends
// the gatherer walking; capacities keep the old values.
export const STOCKS: Readonly<Record<string, { cap: number; back: number }>> = {
  forage: { cap: 4, back: 24 },
  chop: { cap: 6, back: 32 },
  fish: { cap: 6, back: 16 },
  hunt: { cap: 3, back: 48 },
  gather: { cap: 6, back: 48 },
  dig: { cap: 6, back: 48 },
};

// Old SPENT_MSG: why a spent place refuses.
export const SPENT_MSG: Readonly<Record<string, string>> = {
  forage: "This patch is picked clean.",
  chop: "There is no loose wood left here.",
  fish: "This stretch is fished out.",
  hunt: "The game has moved off from here.",
  gather: "There are no loose stones left here.",
  dig: "The clay here is dug out.",
};

// One act's stock on one entity: units left when last taken, and the
// step of that take. Regrowth is derived, never ticked (old usedAt).
export interface StockState {
  left: number;
  atStep: number;
}

export function fullStock(act: string): StockState {
  return { left: STOCKS[act]?.cap ?? 0, atStep: 0 };
}

// Units available now: what was left, plus regrowth since, capped.
export function stockAvailable(stock: StockState, act: string, step: number): number {
  const def = STOCKS[act];
  if (!def) return 0;
  const grown = Math.max(0, step - stock.atStep) / ticksToSteps(def.back);
  return Math.min(def.cap, stock.left + grown);
}

// Not a whole unit left (old spent()).
export function stockSpent(stock: StockState, act: string, step: number): boolean {
  return stockAvailable(stock, act, step) < 1;
}

// 0 while at least half is left, up to 0.5 as the last of it goes:
// thinner pickings before it runs out (old thinned()).
export function thinnedShare(stock: StockState, act: string, step: number): number {
  const def = STOCKS[act];
  if (!def) return 0;
  const usedShare = 1 - stockAvailable(stock, act, step) / def.cap;
  return Math.max(0, usedShare - 0.5);
}

// Take one unit after a success (old take()).
export function takeStock(stock: StockState, act: string, step: number): void {
  stock.left = Math.max(0, stockAvailable(stock, act, step) - 1);
  stock.atStep = step;
}

// The painter's per-tile jitter (render/paint.ts), copied so a bush
// entity stands exactly where the static layer draws a bush on grass
// (jitter > 0.9) and nowhere else. Keep the two formulas in step.
export function tileJitter(i: number, j: number): number {
  const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
export const BUSH_JITTER = 0.9;

export interface EntitySpawn {
  kind: EntityKind;
  x: number;
  y: number;
  tile: string;
  stocks: Record<string, StockState>;
}

function spawn(kind: EntityKind, i: number, j: number, tile: string, acts: string[]): EntitySpawn {
  const stocks: Record<string, StockState> = {};
  for (const act of acts) stocks[act] = fullStock(act);
  return { kind, x: i + 0.5, y: j + 0.5, tile, stocks };
}

// Every tappable thing the terrain implies, in row-major tile order:
// a tree per forest tile, a bush where the painter draws one, rocks
// on rock and hill tiles, shore water where water meets land, and a
// swamp per swamp tile. Campfires and ground items are placed during
// play, never spawned.
export function spawnEntities(grid: TileGrid): EntitySpawn[] {
  const out: EntitySpawn[] = [];
  for (let j = 0; j < grid.height; j++) {
    for (let i = 0; i < grid.width; i++) {
      const code = tileAt(grid, i, j);
      if (!code) continue;
      if (code === "F") out.push(spawn("tree", i, j, code, ["chop", "forage", "hunt"]));
      else if (code === "G" && tileJitter(i, j) > BUSH_JITTER) {
        out.push(spawn("bush", i, j, code, ["forage"]));
      } else if (code === "R" || code === "H") out.push(spawn("rocks", i, j, code, ["gather"]));
      else if (code === "M") out.push(spawn("swamp", i, j, code, ["forage", "dig"]));
      else if (code === "W") {
        const shore = ([[0, -1], [1, 0], [0, 1], [-1, 0]] as [number, number][]).some(
          ([a, b]) => {
            const near = tileAt(grid, i + a, j + b);
            return near !== null && near !== "W";
          },
        );
        if (shore) out.push(spawn("water", i, j, code, ["fish", "dig"]));
      }
    }
  }
  return out;
}

// How close an actor must be to act on a thing. Shore water is acted
// on from the bank, a tile away from its centre; everything else is
// within arm's reach (plan.md 12.4).
export const INTERACT_REACH = 0.9;
export const WATER_REACH = 1.6;
// A hunt only lands while the prey is this close when the roll resolves
// (todo #3); a drawn bow shoots from further (todo #4).
export const HUNT_REACH = 1.5;
export const BOW_RANGE = 4;
// With no bow a hunt starts as a stalk: the hunter creeps in on the held
// prey while the strike is lined up (sim/stalk.ts), instead of standing at
// arm's length for the whole hunt. How far out it may start depends on the
// hunter's sneaking: INTERACT_REACH for a novice (game bolts long before that,
// so he needs a bow or luck), +STALK_RANGE_PER_LEVEL per sneaking level up
// to HUNT_STALK_RANGE, always below BOW_RANGE so a bow is never worse.
export const HUNT_STALK_RANGE = 2.5;
export const STALK_RANGE_PER_LEVEL = 0.25;
// A practised archer shoots from further: +0.25 tile per hunting level, up
// to +2, so deer (flee radius 2.6) are shot well before they are spooked.
export const BOW_RANGE_PER_LEVEL = 0.25;
export const BOW_RANGE_MAX_BONUS = 2;
export function bowRangeFor(huntingLevel: number): number {
  return BOW_RANGE + Math.min(BOW_RANGE_MAX_BONUS, BOW_RANGE_PER_LEVEL * Math.max(0, huntingLevel));
}
// `ranged` is false for no bow, true for the base bow range, or the actor's
// own range in tiles.
export function reachFor(kind: string, species?: string | null, ranged: boolean | number = false): number {
  // A bow hunts animals from range.
  if (ranged && kind === "animal") return typeof ranged === "number" ? ranged : BOW_RANGE;
  // Shore water and fish shoals are acted on from the bank.
  if (kind === "water" || species === "fish") return WATER_REACH;
  // Raft boarding and rack work happen from beside the thing.
  if (kind === "raft") return 2.2;
  if (kind === "rack" || kind === "bed") return 1.6;
  return INTERACT_REACH;
}

// What a thing's tap wheel lists (plan.md 11.14): the first entry is
// the obvious action (what a direct interact runs); the rest are the
// other choices. Pure data over the entity plus the little context
// that changes the obvious action at a fire (raw food to cook, dirty
// water to boil). Labels are the old tile-tap labels where they exist.
export interface EntityAction {
  action: string;
  label: string;
}

export interface ActionsContext {
  lit?: boolean;
  hasRaw?: boolean;
  hasDirtyWater?: boolean;
  item?: string | null;
  species?: string | null;
  dogFollowing?: boolean;
  dogTamed?: boolean;
  // Building/site context (S6-T1).
  hut?: boolean;
  cap?: number;
  ins?: number;
  level?: number;
  planted?: boolean;
  ripe?: boolean;
  storedCount?: number;
  looted?: boolean;
  // Drying/raft context (S6-T1 part B).
  dryingReady?: boolean;
  dryingCount?: number;
  hull?: number;
  size?: number;
}

export function actionsFor(kind: string, ctx: ActionsContext = {}): EntityAction[] {
  switch (kind) {
    case "tree":
      return [
        { action: "chop", label: "Chop wood" },
        { action: "forage", label: "Forage" },
        { action: "hunt", label: "Hunt" },
      ];
    case "bush":
      return [{ action: "forage", label: "Forage berries" }];
    case "rocks":
      return [{ action: "gather", label: "Gather stones" }];
    case "water":
      return [
        { action: "drink", label: "Drink" },
        { action: "fill", label: "Fill containers" },
        { action: "fish", label: "Fish" },
        { action: "dig", label: "Dig clay" },
      ];
    case "swamp":
      return [
        { action: "forage", label: "Forage" },
        { action: "dig", label: "Dig clay" },
        { action: "drink", label: "Drink" },
        { action: "fill", label: "Fill containers" },
      ];
    case "campfire": {
      if (!ctx.lit) return [{ action: "fire", label: "Light a fire" }];
      const cook = { action: "cook", label: "Cook" };
      const stoke = { action: "stoke", label: "Stoke the fire" };
      const boil = { action: "boil", label: "Boil water" };
      const ordered = ctx.hasRaw ? [cook, stoke] : [stoke, cook];
      if (ctx.hasDirtyWater) ordered.push(boil);
      return ordered;
    }
    case "animal": {
      // Species meanings from the old table: huntable prey, crabs
      // foraged, shoals fished, birds both hunted and foraged.
      switch (ctx.species) {
        case "crab": return [{ action: "forage", label: "Gather crabs" }];
        case "fish": return [{ action: "fish", label: "Fish the shoal" }];
        case "bird":
          // A tap hunts the bird (todo #7); the nest stays in the long press.
          return [
            { action: "hunt", label: "Hunt the bird" },
            { action: "forage", label: "Forage the nest" },
          ];
        default:
          return [{ action: "hunt", label: `Hunt the ${ctx.species ?? "animal"}` }];
      }
    }
    case "trap":
      return [{ action: "checktrap", label: ctx.species === "fishtrap" ? "Check the fish trap" : "Check the snare" }];
    case "dog": {
      const rows = [{ action: "feeddog", label: "Feed the dog" }];
      if (ctx.dogTamed) {
        rows.push(ctx.dogFollowing
          ? { action: "dogstay", label: "Tell the dog to stay" }
          : { action: "dogfollow", label: "Call the dog to follow" });
      }
      return rows;
    }
    case "shelter": {
      const rows: EntityAction[] = [{ action: "sleep", label: "Sleep here" }];
      if (!ctx.hut) rows.push({ action: "hut", label: "Upgrade to a hut" });
      if ((ctx.cap ?? 1) < 3) rows.push({ action: "expand", label: "Expand tent (sleep more)" });
      if ((ctx.ins ?? 0) < 2) rows.push({ action: "insulate", label: "Insulate tent" });
      return rows;
    }
    case "rack": {
      const rows: EntityAction[] = [];
      if (ctx.dryingReady) rows.push({ action: "collect", label: "Collect dried food" });
      if (ctx.hasRaw) rows.push({ action: "dry", label: "Hang food to dry" });
      rows.push({ action: "inspect", label: "Drying rack" });
      return rows;
    }
    case "bed":
      return [{ action: "sleep", label: "Sleep on the bed" }];
    case "raft": {
      const rows: EntityAction[] = [{ action: "launch", label: "Launch the barge" }];
      if ((ctx.hull ?? 100) < 100) rows.push({ action: "raft", label: "Mend the barge" });
      if ((ctx.size ?? 1) < 2) rows.push({ action: "enlarge", label: "Enlarge the barge (room for three)" });
      rows.push({ action: "inspect", label: "Raft" });
      return rows;
    }
    case "storage":
      return [
        { action: "stash", label: "Stash food in the pit" },
        { action: "retrieve", label: "Fetch stored food" },
      ];
    case "firepit": {
      const rows: EntityAction[] = ctx.lit
        ? [{ action: "stoke", label: "Stoke the fire" }, { action: "cook", label: "Cook" }]
        : [{ action: "fire", label: "Light a fire" }];
      if ((ctx.level ?? 1) < 3) rows.push({ action: "hearth", label: "Upgrade fireplace" });
      return rows;
    }
    case "lookout":
      return [{ action: "climb", label: "Climb the lookout" }];
    case "garden":
      return ctx.ripe
        ? [{ action: "harvest", label: "Harvest the garden" }]
        : ctx.planted
          ? [{ action: "harvest", label: "Check the garden" }]
          : [{ action: "plant", label: "Plant the garden" }];
    case "bench":
      return [{ action: "inspect", label: "Workbench" }];
    case "kiln":
      return [{ action: "inspect", label: "Kiln" }];
    case "wellhouse":
      return [{ action: "inspect", label: "Well-house" }];
    case "mill":
      return [{ action: "inspect", label: "Mill" }];
    case "site": {
      // Tap does the obvious thing (old tiles.js): spring drink,
      // wreck/cave search; long press lists the rest.
      if (isWaterSite(ctx.species)) {
        const place = ctx.species === "well" ? "well" : "spring";
        return [
          { action: "drink", label: `Drink from the ${place}` },
          { action: "fill", label: "Fill containers" },
          { action: "search", label: `Search the ${place}` },
        ];
      }
      if (ctx.species === "mine") {
        return [
          { action: "search", label: "Search the mine" },
          { action: "gather", label: "Gather loose stones" },
        ];
      }
      if (ctx.species === "cave") {
        return [
          { action: "search", label: "Search the cave" },
          { action: "gather", label: "Gather loose stones" },
          { action: "sleep", label: "Sleep in the cave" },
        ];
      }
      return [{ action: "search", label: ctx.looted ? "Search the wreck (picked clean)" : "Search the wreck" }];
    }
    case "item": {
      const name = ctx.item ? (itemDef(ctx.item)?.name ?? ctx.item) : "item";
      return [{ action: "pickup", label: `Pick up ${name.toLowerCase()}` }];
    }
    default:
      return [];
  }
}

export function defaultActionFor(kind: string, ctx: ActionsContext = {}): string | null {
  return actionsFor(kind, ctx)[0]?.action ?? null;
}
