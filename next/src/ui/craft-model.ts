// Craft panel model (S2-T6, S6-T1 tools/buildings): ready
// first, costs and refusals spelled out by the sim's own
// validateAction. Split from ui/model.ts for size.

import { WOOD, FIRE_LEVELS } from "../rules/fire.ts";
import { ITEMS, RECIPES, itemDef, recipeNeeds } from "../rules/items.ts";
import { BUILDINGS, TENT_EXPAND, TENT_INSULATE } from "../rules/buildings.ts";
import { TOOLS, repairCost } from "../rules/tools.ts";
import { buildingNear } from "../sim/camp.ts";
import { notThoughtOf } from "../sim/hunch.ts";
import { voiceKnowing } from "../sim/lore.ts";
import type { ActorState, SimState } from "../sim/state.ts";
import { craftAction, validateAction } from "../sim/validate.ts";
import { isPlaceable, placeBlocked } from "../sim/place.ts";
import type { Knowing } from "../rules/lore.ts";
import { craftNote, shownName } from "./lore-view.ts";

// ---- Craft panel: ready first, costs and refusals spelled out ----

// Tabs of the craft sheet.
export type CraftGroup = "camp" | "build" | "tools" | "items" | "rescue";

export const CRAFT_GROUPS: { id: CraftGroup; label: string; glyph: string }[] = [
  { id: "camp", label: "Camp", glyph: "\u{1F525}" },
  { id: "build", label: "Build", glyph: "\u{1F3D5}" },
  { id: "tools", label: "Tools", glyph: "\u{1F527}" },
  { id: "items", label: "Items", glyph: "\u{1F9F0}" },
  { id: "rescue", label: "Rescue", glyph: "\u{1F6DF}" },
];

const GROUP_OF: Record<string, CraftGroup> = {
  campfire: "camp", firepit: "camp", hearth: "camp", bed: "camp",
  dry: "camp", collect: "camp", salt: "camp", cure: "camp",
  stash: "camp", retrieve: "camp", garden: "camp", plant: "camp", harvest: "camp",
  shelter: "build", rack: "build", hut: "build", expand: "build",
  insulate: "build", storage: "build", lookout: "build", climb: "build", bench: "build", chest: "build", cookpot: "build", kiln: "build", wellhouse: "build", mill: "build",
  raft: "rescue", enlarge: "rescue",
};

// Tool make/remake/mend sit on the Tools tab; other items and anything
// unlisted sit on the Items tab.
export function craftGroup(recipe: string): CraftGroup {
  if (recipe.startsWith("search:")) return "rescue";
  const listed = GROUP_OF[recipe];
  if (listed) return listed;
  return recipe.startsWith("repair:") || Object.keys(TOOLS).includes(recipe) ? "tools" : "items";
}

// One ingredient of a cost: what it needs and what the pack holds.
export interface CostChip {
  item: string;
  name: string;
  need: number;
  have: number;
}

export interface CraftRow {
  recipe: string;
  name: string;
  costText: string;
  ready: boolean;
  // Why not, when not ready (the sim's own refusal reason).
  note: string | null;
  group: CraftGroup;
  chips: CostChip[];
  // The host has not thought of it yet (auto host only): no cost, no button.
  unthought: boolean;
  // How well the voice knows it (CRAFT-UNKNOWN-3): unknown shows a
  // placeholder, glimpsed only the name, known everything. Missing = known.
  knowing?: Knowing;
}

const cap = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

function costChips(cost: Record<string, number>, inv: Record<string, number>): CostChip[] {
  return Object.entries(cost).map(([item, need]) => ({
    item,
    name: itemDef(item)?.name.toLowerCase() ?? item,
    need,
    have: inv[item] ?? 0,
  }));
}

function costText(cost: Record<string, number>): string {
  return Object.entries(cost)
    .map(([item, n]) => `${n} ${itemDef(item)?.name.toLowerCase() ?? item}`)
    .join(" + ");
}

export function craftModel(state: SimState, actor: ActorState): CraftRow[] {
  const entries: { recipe: string; name: string; cost: Record<string, number> }[] = [
    { recipe: "campfire", name: "Campfire", cost: { wood: WOOD.fire } },
  ];
  for (const [item, def] of Object.entries(ITEMS)) {
    if (item === "backpack" && !state.newPlay) continue;
    if (def.make) entries.push({ recipe: item, name: def.name, cost: def.make });
  }
  for (const [recipe, def] of Object.entries(RECIPES)) {
    entries.push({ recipe, name: def.name, cost: recipeNeeds(actor.inv, recipe) ?? {} });
  }
  // Tools: make/remake and mend (S6-T1).
  for (const [tool, def] of Object.entries(TOOLS)) {
    const uses = actor.tools[tool];
    if (uses === undefined || uses === 0) {
      entries.push({ recipe: tool, name: uses === 0 ? `${cap(def.name)} (broken)` : cap(def.name), cost: def.make });
    } else {
      const mend = repairCost(actor.tools, tool);
      if (mend) entries.push({ recipe: `repair:${tool}`, name: `Mend ${def.name}`, cost: mend });
    }
  }
  // Buildings and camp work (S6-T1).
  const shelter = buildingNear(state, "shelter", actor.x, actor.y, 1.2);
  const pit = buildingNear(state, "firepit", actor.x, actor.y, 1.2);
  const buildEntries: { recipe: string; name: string; cost: Record<string, number> }[] = [
    { recipe: "shelter", name: "Shelter", cost: BUILDINGS.shelter?.make ?? {} },
    { recipe: "rack", name: "Drying rack", cost: BUILDINGS.rack?.make ?? {} },
    { recipe: "hut", name: "Hut (upgrades the shelter)", cost: BUILDINGS.hut?.make ?? {} },
    { recipe: "expand", name: "Larger tent (sleeps more)",
      cost: TENT_EXPAND[(shelter?.cap ?? 1) + 1] ?? {} },
    { recipe: "insulate", name: "Insulated tent",
      cost: TENT_INSULATE[shelter?.ins ?? 0]?.make ?? {} },
    { recipe: "storage", name: "Storage pit", cost: BUILDINGS.storage?.make ?? {} },
    { recipe: "stash", name: "Stash food in the pit", cost: {} },
    { recipe: "retrieve", name: "Fetch stored food", cost: {} },
    { recipe: "firepit", name: "Stone firepit", cost: BUILDINGS.firepit?.make ?? {} },
    { recipe: "hearth", name: "Better fireplace",
      cost: FIRE_LEVELS[(pit?.level ?? 1) + 1]?.make ?? {} },
    { recipe: "lookout", name: "Lookout platform", cost: BUILDINGS.lookout?.make ?? {} },
    { recipe: "climb", name: "Climb the lookout", cost: {} },
    { recipe: "garden", name: "Garden plot", cost: BUILDINGS.garden?.make ?? {} },
    { recipe: "plant", name: "Plant the garden", cost: { berries: 2 } },
    { recipe: "harvest", name: "Harvest the garden", cost: {} },
    { recipe: "bench", name: "Workbench", cost: BUILDINGS.bench?.make ?? {} },
    { recipe: "kiln", name: "Kiln", cost: BUILDINGS.kiln?.make ?? {} },
    { recipe: "wellhouse", name: "Well-house", cost: BUILDINGS.wellhouse?.make ?? {} },
    { recipe: "mill", name: "Mill", cost: BUILDINGS.mill?.make ?? {} },
    // Drying/curing, bed, raft, rescue (S6-T1 part B).
    { recipe: "bed", name: "Bed of leaves", cost: { leaves: 4 } },
    { recipe: "dry", name: "Hang raw food to dry", cost: {} },
    { recipe: "collect", name: "Collect dried food", cost: {} },
    { recipe: "salt", name: "Boil seawater for salt", cost: {} },
    { recipe: "cure", name: "Salt raw food", cost: {} },
    { recipe: "raft", name: "Barge (assemble or mend)", cost: { raftpart: 3 } },
    { recipe: "enlarge", name: "Larger barge (room for three)",
      cost: { raftpart: 2, rope: 1 } },
  ];
  if (state.newPlay) buildEntries.push({ recipe: "chest", name: "Chest", cost: BUILDINGS.chest?.make ?? {} },
    { recipe: "cookpot", name: "Cooking pot", cost: BUILDINGS.cookpot?.make ?? {} });
  entries.push(...buildEntries);
  for (const site of state.entities) {
    if (site.kind === "site" && site.seen && site.species) {
      entries.push({ recipe: `search:${site.species}`,
        name: `Search the ${site.species}`, cost: {} });
    }
  }
  const rows = entries.map((entry, index) => {
    const craft = craftAction(entry.recipe);
    // Placed builds are ready wherever the host stands: the ghost judges the tile.
    const reason = state.newPlay && isPlaceable(entry.recipe)
      ? placeBlocked(state, actor, entry.recipe)
      : craft
      ? validateAction(state, actor, craft.action, undefined, craft.item)
      : "unknown recipe";
    // A recipe the host has not thought of yet: no cost chips, one plain note.
    // A thing the voice has not learned yet is hidden before that matters.
    const k = voiceKnowing(state, entry.recipe);
    const hidden = k !== "known";
    const unthought = !hidden && notThoughtOf(state, actor, entry.recipe) !== null;
    return {
      index,
      row: {
        recipe: entry.recipe,
        name: shownName(entry.recipe, entry.name, k),
        costText: hidden ? "" : costText(entry.cost),
        ready: reason === null && !unthought && !hidden,
        note: hidden ? craftNote(k) : unthought ? "Not thought of yet" : reason,
        group: craftGroup(entry.recipe),
        chips: unthought || hidden ? [] : costChips(entry.cost, actor.inv),
        unthought,
        knowing: k,
      } satisfies CraftRow,
    };
  });
  // Ready first, table order within each group.
  rows.sort((a, b) => Number(b.row.ready) - Number(a.row.ready) || a.index - b.index);
  return rows.map((r) => r.row);
}

