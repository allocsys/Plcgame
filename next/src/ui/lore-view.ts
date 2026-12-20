// What the voice shows of a thing it does not know yet (CRAFT-UNKNOWN-3):
// unknown things wear a placeholder name and no recipe, glimpsed things
// show their name only, known things show everything. Pure: ids in, text
// out. The sheets keep every row; only what they say about it changes.
import { buildingDef } from "../rules/buildings.ts";
import { garmentDef } from "../rules/gear.ts";
import { BUILT_ACTS, loreIdOf, loreKind } from "../rules/lore.ts";
import type { Knowing } from "../rules/lore.ts";
import { toolDef } from "../rules/tools.ts";
import { FALLBACK_ICON, iconOf } from "./craft-icons.ts";

export const UNKNOWN_NOTE = "The voice does not know this yet. Watch him make it.";
export const GLIMPSED_NOTE = "The voice has only glimpsed this. A little more watching.";
export const BAG_UNKNOWN_NOTE = "The voice does not know this yet.";
export const BAG_GLIMPSED_NOTE = "Only glimpsed so far.";

// A vague name for a thing the voice cannot name yet: its kind, no more.
export function hiddenName(id: string): string {
  const base = loreIdOf(id);
  if (toolDef(base)) return "Unknown tool";
  if (buildingDef(base) || BUILT_ACTS.includes(base)) return "Unknown building";
  if (garmentDef(base)) return "Unknown garment";
  const kind = loreKind(base);
  return kind === "material" ? "Unknown material" : kind === "crafted" ? "Unknown item" : "Unknown work";
}

// A missing `knowing` means nothing is hidden (rows built by hand).
export const isHiddenKnowing = (k: Knowing | undefined): boolean =>
  k === "unknown" || k === "glimpsed";

export function shownName(id: string, name: string, k: Knowing | undefined): string {
  return k === "unknown" ? hiddenName(id) : name;
}

export function shownIcon(id: string, k: Knowing | undefined): string {
  return k === "unknown" ? FALLBACK_ICON : iconOf(id);
}

export function craftNote(k: Knowing | undefined): string | null {
  return k === "unknown" ? UNKNOWN_NOTE : k === "glimpsed" ? GLIMPSED_NOTE : null;
}
