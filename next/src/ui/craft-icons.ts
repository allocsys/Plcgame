// Icons for the Craft and Bag rows (CRAFT-ICONS-1): one small glyph per
// icon id. Items, tools and buildings already carry an `icon` id in their
// rules tables; camp work and rescue acts, which have no table entry, are
// keyed by their recipe id. Pure: ids in, text out. The hidden look for
// things the voice does not know yet is drawn from these same glyphs
// (CRAFT-UNKNOWN-4), so every id that shows a row must resolve here.
import { itemDef } from "../rules/items.ts";
import { buildingDef } from "../rules/buildings.ts";
import { toolDef } from "../rules/tools.ts";

export const FALLBACK_ICON = "\u2753";

const GLYPHS: Readonly<Record<string, string>> = {
  // Materials and food (ITEMS icon ids).
  wood: "\u{1FAB5}", stones: "\u{1FAA8}", berries: "\u{1F347}", fish: "\u{1F41F}",
  meat: "\u{1F356}", crab: "\u{1F980}", egg: "\u{1F95A}", pot: "\u{1F372}",
  stew: "\u{1F958}", soup: "\u{1F35C}", dried: "\u{1F358}", herb: "\u{1F33F}",
  leaf: "\u{1F343}", hide: "\u{1F7EB}", feather: "\u{1FAB6}", shell: "\u{1F41A}",
  bamboo: "\u{1F38D}", flask: "\u{1F376}", claypot: "\u{1F3FA}", planks: "\u{1FAA7}",
  clay: "\u{1F7E0}", bricks: "\u{1F9F1}", grain: "\u{1F33E}", flour: "\u{1F95B}", bread: "\u{1F35E}", ore: "\u{1FAA8}", iron: "\u{1F529}", arrows: "\u{1F3AF}", medicine: "\u{1F48A}",
  rope: "\u{1FAA2}", salt: "\u{1F9C2}", salted: "\u{1F953}", jam: "\u{1F36F}",
  trailmix: "\u{1F95C}", tea: "\u{1F375}", torch: "\u{1F56F}",
  leafcloak: "\u{1F9E3}", feathercloak: "\u{1F99C}", hidecoat: "\u{1F9E5}", hidecap: "\u{1F9E2}",
  backpack: "\u{1F392}",
  snare: "\u{1FAA4}", fishtrap: "\u{1F9FA}", spear: "\u{1F531}", raftpart: "\u{1F6F6}",
  // Tools (TOOLS icon ids; spear and mortar share the item glyphs).
  axe: "\u{1FA93}", knife: "\u{1F52A}", line: "\u{1F9F5}", hammer: "\u{1F528}",
  saw: "\u{1FA9A}", shovel: "\u26CF", rod: "\u{1F3A3}", bow: "\u{1F3F9}",
  ironaxe: "\u{1FA93}", ironknife: "\u{1F5E1}", ironpick: "\u2692", plough: "\u{1F69C}", spyglass: "\u{1F52D}", clock: "\u{1F570}", press: "\u{1F4DC}",
  needle: "\u{1FAA1}", mortar: "\u{1F963}", hoe: "\u{1F9D1}\u200D\u{1F33E}",
  // Buildings (BUILDINGS icon ids).
  tent: "\u26FA", rack: "\u{1F362}", home: "\u{1F3E0}", chest: "\u{1F4E6}",
  firepit: "\u{1FAA8}", wall: "\u{1F9F1}", gate: "\u{1F6AA}", well: "\u{1F4A7}", forge: "\u2692\uFE0F", lookout: "\u{1F5FC}", garden: "\u{1F331}", cookpot: "\u{1F372}", bench: "\u{1F6E0}", kiln: "\u{1F3FA}", wellhouse: "\u{1F6D6}", mill: "\u{1F33E}",
  // Camp work and rescue, keyed by recipe id.
  campfire: "\u{1F525}", hearth: "\u2668", bed: "\u{1F6CF}", dry: "\u{1F362}",
  collect: "\u{1F9FA}", cure: "\u{1F953}", stash: "\u{1F4E5}", retrieve: "\u{1F4E4}",
  climb: "\u{1FA9C}", plant: "\u{1F331}", harvest: "\u{1F33E}",
  raft: "\u{1F6F6}", enlarge: "\u26F5", expand: "\u26FA",
  insulate: "\u{1F9F6}", search: "\u{1F50D}",
};

// Every glyph id, for tests and for the hidden set.
export const ICON_IDS: readonly string[] = Object.keys(GLYPHS);

// The icon id behind a recipe or item id: its table entry when it has one,
// else the id itself (camp work). A mend row wears its tool's icon and a
// site search the magnifier.
export function iconIdOf(id: string): string {
  if (id.startsWith("search:")) return "search";
  if (id.startsWith("repair:")) return iconIdOf(id.slice("repair:".length));
  return itemDef(id)?.icon ?? toolDef(id)?.icon ?? buildingDef(id)?.icon ?? id;
}

export function iconOf(id: string): string {
  return GLYPHS[iconIdOf(id)] ?? FALLBACK_ICON;
}

// Whether an id has art of its own, not the fallback.
export function hasIcon(id: string): boolean {
  return Object.hasOwn(GLYPHS, iconIdOf(id));
}
