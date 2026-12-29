// Craft sheet tabs (plan.md 18).
import { TOOLS } from "../rules/tools.ts";

export type CraftGroup =
  | "camp" | "build" | "tools" | "items" | "rescue"
  | "light" | "survival" | "food" | "war" | "science" | "structures";

export interface CraftTab { id: CraftGroup; label: string; glyph: string }

export const CRAFT_GROUPS: CraftTab[] = [
  { id: "tools", label: "Tools", glyph: "\u{1F527}" },
  { id: "light", label: "Light", glyph: "\u{1F525}" },
  { id: "survival", label: "Survival", glyph: "\u{1F392}" },
  { id: "food", label: "Food", glyph: "\u{1F372}" },
  { id: "war", label: "War", glyph: "\u{1F3F9}" },
  { id: "science", label: "Science", glyph: "\u{2697}" },
  { id: "structures", label: "Structures", glyph: "\u{1F3D5}" },
];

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

// Make/remake and mend of a tool share a tab; anything unlisted
// sits on Survival.
export function craftGroup(recipe: string): CraftGroup {
  if (recipe.startsWith("search:")) return "survival";
  const mend = recipe.startsWith("repair:");
  const id = mend ? recipe.slice("repair:".length) : recipe;
  const tool = mend || Object.hasOwn(TOOLS, id);
  return NEW[id] ?? (tool ? "tools" : "survival");
}

// The tab set these rows were grouped for.
export function tabsFor(_rows: readonly { group: CraftGroup }[]): CraftTab[] {
  return CRAFT_GROUPS;
}
