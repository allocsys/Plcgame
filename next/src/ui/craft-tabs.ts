// Craft sheet tabs: the old five, and new play's seven (plan.md 18).
import { TOOLS } from "../rules/tools.ts";

export type CraftGroup =
  | "camp" | "build" | "tools" | "items" | "rescue"
  | "light" | "survival" | "food" | "war" | "science" | "structures";

export interface CraftTab { id: CraftGroup; label: string; glyph: string }

export const CRAFT_GROUPS: CraftTab[] = [
  { id: "camp", label: "Camp", glyph: "\u{1F525}" },
  { id: "build", label: "Build", glyph: "\u{1F3D5}" },
  { id: "tools", label: "Tools", glyph: "\u{1F527}" },
  { id: "items", label: "Items", glyph: "\u{1F9F0}" },
  { id: "rescue", label: "Rescue", glyph: "\u{1F6DF}" },
];

export const NEW_CRAFT_GROUPS: CraftTab[] = [
  { id: "tools", label: "Tools", glyph: "\u{1F527}" },
  { id: "light", label: "Light", glyph: "\u{1F525}" },
  { id: "survival", label: "Survival", glyph: "\u{1F392}" },
  { id: "food", label: "Food", glyph: "\u{1F372}" },
  { id: "war", label: "War", glyph: "\u{1F3F9}" },
  { id: "science", label: "Science", glyph: "\u{2697}" },
  { id: "structures", label: "Structures", glyph: "\u{1F3D5}" },
];

const OLD: Record<string, CraftGroup> = {
  campfire: "camp", firepit: "camp", hearth: "camp", bed: "camp",
  dry: "camp", collect: "camp", salt: "camp", cure: "camp",
  stash: "camp", retrieve: "camp", garden: "camp", plant: "camp", harvest: "camp",
  shelter: "build", rack: "build", hut: "build", expand: "build",
  insulate: "build", storage: "build", lookout: "build", climb: "build", bench: "build", chest: "build", cookpot: "build", wall: "build", gate: "build", well: "build", forge: "build", kiln: "build", wellhouse: "build", mill: "build",
  raft: "rescue", enlarge: "rescue",
};

const listed = (group: CraftGroup, ids: string): [string, CraftGroup][] =>
  ids.split(" ").map((id) => [id, group]);

// Anything unlisted: a tool goes to Tools, a dish to Food, the rest to Survival.
const NEW: Record<string, CraftGroup> = Object.fromEntries([
  ...listed("light", "campfire torch firepit hearth"),
  ...listed("food", "rack cookpot garden plant harvest dry collect salt cure storage stash retrieve mill flour bread stew soup jam trailmix tea"),
  ...listed("war", "spear bow arrows"),
  ...listed("science", "bench forge kiln mortar spyglass clock press bricks iron rope pot"),
  ...listed("structures", "shelter hut expand insulate lookout climb chest wellhouse raft raftpart enlarge"),
]);

// Make/remake and mend of a tool share a tab; in the old tabs other items
// and anything unlisted sit on Items.
export function craftGroup(recipe: string, newPlay = false): CraftGroup {
  if (recipe.startsWith("search:")) return newPlay ? "survival" : "rescue";
  const mend = recipe.startsWith("repair:");
  const id = mend ? recipe.slice("repair:".length) : recipe;
  const tool = mend || Object.hasOwn(TOOLS, id);
  if (newPlay) return NEW[id] ?? (tool ? "tools" : "survival");
  return OLD[recipe] ?? (tool ? "tools" : "items");
}

// The tab set these rows were grouped for (every list has the campfire).
export function tabsFor(rows: readonly { group: CraftGroup }[]): CraftTab[] {
  return rows.some((row) => row.group === "light") ? NEW_CRAFT_GROUPS : CRAFT_GROUPS;
}
