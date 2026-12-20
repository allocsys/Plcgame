// The voice's lore (CRAFT-UNKNOWN, plan.md 14.6 item 7): the voice starts
// knowing no item, building or craft, raw materials and food included. It
// learns a thing by watching its host handle it: every sighting of an id
// is counted, and the id is glimpsed after the first and known after
// enough. Only the voice's own inspiring is gated by this; the host and
// his companions craft, build and use anything per their own intel,
// skills and stats. The lore belongs to the voice, so it outlives every
// host. Leaf: numbers and pure functions; sim/lore.ts writes it.

import { buildingDef } from "./buildings.ts";
import { garmentDef } from "./gear.ts";
import { itemDef } from "./items.ts";
import { BUILD_ACTS, toolDef } from "./tools.ts";

// id -> sightings so far, 0..LORE_CAP. Zero values are kept: the save
// hash round trip needs the clean function to return what it was given.
export type Lore = Record<string, number>;

export type Knowing = "unknown" | "glimpsed" | "known";
export type LoreKind = "material" | "crafted" | "work";

export const LORE_CAP = 99; // a sighting count never needs to go higher
export const LORE_MAX_IDS = 200; // junk guard when loading a save
export const LEARN_MATERIAL = 3; // raw materials and food
export const LEARN_CRAFTED = 5; // crafted items, tools, buildings and gear
export const LEARN_WORK = 3; // camp work
export const LEARN_FLOOR = 2; // never fewer than this, whatever the level
export const FASTER_AT_LEVEL = 3; // from this voice level every id needs one fewer

// Builds that count double when they finish (a hearth, a raft and a
// larger raft are builds too, though they are not in BUILDINGS).
export const BUILT_ACTS: readonly string[] = [...BUILD_ACTS, "hearth", "raft", "enlarge"];
// Camp work that counts one sighting as itself.
export const WORK_ACTS: readonly string[] = [
  "stash", "retrieve", "climb", "plant", "harvest", "bed", "dry", "collect",
  "salt", "cure", "signal", "flash", "launch",
];
// Work that also shows the voice how a building is used.
export const BUILDING_OF_WORK: Readonly<Record<string, string>> = {
  stash: "storage", retrieve: "storage", dry: "rack", collect: "rack",
  climb: "lookout", plant: "garden", harvest: "garden",
};

const WORK_NAMES: Readonly<Record<string, string>> = {
  campfire: "campfire", hearth: "fireplace", bed: "bed of leaves", dry: "drying",
  collect: "dried food", cure: "salting", stash: "stash", retrieve: "stored food",
  climb: "climbing", plant: "planting", harvest: "harvest", signal: "signal fire",
  flash: "mirror signal", raft: "raft", enlarge: "larger raft", expand: "larger tent",
  insulate: "insulated tent", salt: "salt boiling", launch: "launch", search: "searching",
};

// The id the lore tracks for a craft row id: a mend row is its tool, any
// site search is searching.
export function loreIdOf(id: string): string {
  if (id.startsWith("repair:")) return id.slice("repair:".length);
  if (id.startsWith("search:")) return "search";
  return id;
}

export function loreKind(id: string): LoreKind {
  const base = loreIdOf(id);
  if (toolDef(base) || buildingDef(base) || garmentDef(base) || itemDef(base)?.make) return "crafted";
  return itemDef(base) ? "material" : "work";
}

// Sightings an id needs before the voice knows it: slower for crafted
// things, one fewer from level 3, never under the floor.
export function learnAt(id: string, level: number): number {
  const base = loreKind(id) === "crafted" ? LEARN_CRAFTED
    : loreKind(id) === "material" ? LEARN_MATERIAL : LEARN_WORK;
  return level >= FASTER_AT_LEVEL ? Math.max(LEARN_FLOOR, base - 1) : base;
}

export function sightings(lore: Lore, id: string): number {
  return lore[loreIdOf(id)] ?? 0;
}

export function knowing(lore: Lore, id: string, level: number): Knowing {
  const seen = sightings(lore, id);
  if (seen <= 0) return "unknown";
  return seen >= learnAt(id, level) ? "known" : "glimpsed";
}

// A name for a lore id: its table entry, else a work name, else the id.
export function loreName(id: string): string {
  const base = loreIdOf(id);
  return itemDef(base)?.name.toLowerCase() ?? toolDef(base)?.name ?? buildingDef(base)?.name
    ?? garmentDef(base)?.name ?? WORK_NAMES[base] ?? base;
}

export function startLore(): Lore {
  return {};
}

// Counts sightings of an id, capped. Returns whether it just became known
// at this level (so the caller can say so once).
export function sight(lore: Lore, id: string, n: number, level: number): boolean {
  const key = loreIdOf(id);
  if (!(n > 0) || (!Object.hasOwn(lore, key) && Object.keys(lore).length >= LORE_MAX_IDS)) return false;
  const before = knowing(lore, key, level);
  lore[key] = Math.min(LORE_CAP, (lore[key] ?? 0) + Math.floor(n));
  return before !== "known" && knowing(lore, key, level) === "known";
}

// A Hunch that names a thing shows it to the voice at once.
export function reveal(lore: Lore, id: string): void {
  const key = loreIdOf(id);
  if (Object.hasOwn(lore, key) || Object.keys(lore).length < LORE_MAX_IDS) lore[key] = LORE_CAP;
}

// Old saves have no lore: nothing is known. Junk drops, counts are
// whole numbers within the cap, zeros stay.
export function cleanLore(value: unknown): Lore {
  const out: Lore = {};
  if (typeof value !== "object" || value === null || Array.isArray(value)) return out;
  for (const [key, count] of Object.entries(value as Record<string, unknown>)) {
    if (Object.keys(out).length >= LORE_MAX_IDS) break;
    if (key.length === 0 || key.length > 40) continue;
    if (typeof count !== "number" || !Number.isFinite(count) || count < 0) continue;
    out[key] = Math.min(LORE_CAP, Math.floor(count));
  }
  return out;
}
