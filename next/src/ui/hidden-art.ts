// Art for things the voice does not know yet (CRAFT-UNKNOWN-4): one murky
// glyph per kind of thing, drawn dark with a question mark by the sheets.
// It is per kind, not per thing, on purpose: a silhouette of the real
// glyph would give the thing away as surely as its name. Pure: ids in,
// text out. Every id the sheets can show resolves to a kind here, so
// nothing falls back to the plain question mark by accident.
import { buildingDef } from "../rules/buildings.ts";
import { garmentDef } from "../rules/gear.ts";
import { BUILT_ACTS, loreIdOf, loreKind } from "../rules/lore.ts";
import { toolDef } from "../rules/tools.ts";

export type HiddenKind = "tool" | "building" | "garment" | "material" | "item" | "work";

export const HIDDEN_KINDS: readonly HiddenKind[] =
  ["tool", "building", "garment", "material", "item", "work"];

// The glyphs differ from every real icon, so a hidden row never wears the
// art of a thing it could be.
export const HIDDEN_GLYPH: Readonly<Record<HiddenKind, string>> = {
  tool: "\u{1F527}", building: "\u{1F3D7}", garment: "\u{1F455}",
  material: "\u{1F4A0}", item: "\u{1F381}", work: "\u2699",
};

export const HIDDEN_NAME: Readonly<Record<HiddenKind, string>> = {
  tool: "Unknown tool", building: "Unknown building", garment: "Unknown garment",
  material: "Unknown material", item: "Unknown item", work: "Unknown work",
};

// The kind of thing behind a recipe or item id: a mend row is its tool, a
// site search is work.
export function hiddenKind(id: string): HiddenKind {
  const base = loreIdOf(id);
  if (toolDef(base)) return "tool";
  if (buildingDef(base) || BUILT_ACTS.includes(base)) return "building";
  if (garmentDef(base)) return "garment";
  const kind = loreKind(base);
  return kind === "material" ? "material" : kind === "crafted" ? "item" : "work";
}

export const hiddenName = (id: string): string => HIDDEN_NAME[hiddenKind(id)];
export const hiddenIcon = (id: string): string => HIDDEN_GLYPH[hiddenKind(id)];
