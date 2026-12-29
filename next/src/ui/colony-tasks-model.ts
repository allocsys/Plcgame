// Colony C-3 model (colony-plan.md §3): pure state -> task-list
// rows, stock goods and explanatory alerts. No DOM; app/colony-
// tasks.ts renders it and sends edits to sim/colony.ts. There is
// no sim alerts API yet (Charlie's roster/alerts sim is parallel),
// so alerts are derived here from colonyRows glyph/reason/refusals
// plus colonist needs — gaps are reported, not papered over.
import { itemDef } from "../rules/items.ts";
import { LOW } from "../rules/needs.ts";
import { colonyRows, colonists, stockOf } from "../sim/colony.ts";
import { taskLabel } from "../sim/party-ai.ts";
import type { ColonyTask, SimState } from "../sim/state.ts";

// One icon per act (plan §3: priority, icon, current/target, glyph).
const ACT_ICONS: Record<string, string> = {
  chop: "🪓", forage: "🫐", fish: "🎣", hunt: "🏹", gather: "🪨",
  dig: "🧱", fill: "💧", drink: "💧", fire: "🔥", stoke: "🔥",
  cook: "🍲", boil: "♨️", eat: "🍞", treat: "🌿", make: "🛠️",
  checktrap: "🪤", plant: "🌱", harvest: "🌾", search: "🔎",
  dry: "🐟", collect: "🧺", stash: "📦", retrieve: "📦",
  climb: "🗼", hut: "🛖", expand: "🛖", insulate: "🛖",
  hearth: "🔥", shelter: "🛖", storage: "🕳️", firepit: "🔥",
  lookout: "🗼", garden: "🌱", bench: "🛠️", kiln: "🏺",
  wellhouse: "🪣", rack: "🐟", repair: "🧵",
};
export const actIcon = (act: string): string => ACT_ICONS[act] ?? "•";

// Add-task verbs: only acts jobForAct can actually pull, so a row
// added here can always be worked (or honestly glyph "!").
export interface TaskVerb { act: string; label: string }
export const TASK_VERBS: TaskVerb[] = [
  { act: "chop", label: "Chop wood" }, { act: "forage", label: "Forage" },
  { act: "fish", label: "Fish" }, { act: "hunt", label: "Hunt" },
  { act: "gather", label: "Gather stones" }, { act: "dig", label: "Dig clay" },
  { act: "fill", label: "Fetch water" }, { act: "fire", label: "Light a fire" },
  { act: "stoke", label: "Tend the fire" }, { act: "cook", label: "Cook" },
];

// Stock goods: item kept in packs by doing `act` (setStockTarget).
// Counted across living party packs only — stores/chests excluded
// by sim stockOf; surplus has no alert in sim yet (gap).
export interface StockGood { item: string; act: string; label: string }
export const STOCK_GOODS: StockGood[] = [
  { item: "wood", act: "chop", label: "Wood" },
  { item: "berries", act: "forage", label: "Berries" },
  { item: "stones", act: "gather", label: "Stones" },
  { item: "clay", act: "dig", label: "Clay" },
  { item: "fish", act: "fish", label: "Fish" },
  { item: "meat", act: "hunt", label: "Meat" },
];

export interface TaskRow {
  id: number; rank: number; priority: number; icon: string;
  title: string; detail: string; glyph: "✓" | "…" | "!";
  reason: string; pinnedTo: string | null; claimedBy: string | null;
  stock: { item: string; label: string; current: number; target: number } | null;
}

const nameOf = (state: SimState, id: number | undefined | null): string | null =>
  id === undefined || id === null
    ? null : state.actors.find((a) => a.id === id)?.name ?? null;

export function rowTitle(state: SimState, row: ColonyTask): string {
  if (row.stockItem) {
    return `Keep ${itemDef(row.stockItem)?.name.toLowerCase() ?? row.stockItem} stocked`;
  }
  const verb = TASK_VERBS.find((v) => v.act === row.act);
  const base = verb?.label ?? taskLabel(row.act);
  return base[0]?.toUpperCase() + base.slice(1);
}

export function taskRows(state: SimState): TaskRow[] {
  return colonyRows(state).map((row, i) => {
    const pinnedTo = nameOf(state, row.pinnedTo);
    const claimedBy = nameOf(state, row.claimedBy);
    const stock = row.stockItem && row.stockTarget !== undefined ? {
      item: row.stockItem,
      label: itemDef(row.stockItem)?.name ?? row.stockItem,
      current: stockOf(state, row.stockItem), target: row.stockTarget,
    } : null;
    const detail = stock
      ? `${stock.current} / ${stock.target} ${stock.label.toLowerCase()} in packs`
      : pinnedTo ? `Pinned to ${pinnedTo}`
      : claimedBy && row.reason === "under way" ? `${claimedBy} is on it`
      : row.reason;
    return {
      id: row.id, rank: i + 1, priority: row.priority,
      icon: actIcon(row.act), title: rowTitle(state, row), detail,
      glyph: row.glyph, reason: row.reason, pinnedTo, claimedBy, stock,
    };
  });
}

export interface StockRow extends StockGood {
  current: number; target: number | null;
}

export function stockRows(state: SimState): StockRow[] {
  return STOCK_GOODS.map((good) => ({
    ...good,
    current: stockOf(state, good.item),
    target: state.colony?.targets[good.item] ?? null,
  }));
}

// Explanatory alert (plan pillar 4): who, what job, what's missing,
// and where to jump the camera. Derived — no sim alerts API yet.
export interface ColonyAlert {
  id: string; who: string; what: string; missing: string;
  x: number; y: number; glyph: "!" | "☾";
}

const NEED_MISSING: Record<string, string> = {
  hunger: "food — nothing ready to eat, or no time to eat it",
  thirst: "a drink — no clean water to hand",
  warmth: "warmth — a lit fire or better cover",
  energy: "sleep — worn out and still up",
};

export function colonyAlerts(state: SimState): ColonyAlert[] {
  const alerts: ColonyAlert[] = [];
  for (const row of colonyRows(state)) {
    if (row.glyph !== "!") continue;
    const refusal = row.refusals.at(-1);
    const whoId = row.pinnedTo ?? refusal?.actor ?? row.claimedBy;
    const who = nameOf(state, whoId) ?? "Nobody";
    const target = row.target !== undefined
      ? state.entities.find((e) => e.id === row.target) : undefined;
    const actor = state.actors.find((a) => a.id === whoId)
      ?? colonists(state)[0] ?? state.actors[0];
    const short = row.stockItem && row.stockTarget !== undefined
      ? ` — ${stockOf(state, row.stockItem)}/${row.stockTarget} ` +
        `${itemDef(row.stockItem)?.name.toLowerCase() ?? row.stockItem}`
      : "";
    alerts.push({
      id: `task-${row.id}`, who, what: rowTitle(state, row),
      missing: `${row.reason}${short}`,
      x: target?.x ?? actor?.x ?? 0, y: target?.y ?? actor?.y ?? 0,
      glyph: "!",
    });
  }
  for (const a of colonists(state)) {
    const need = (["hunger", "thirst", "warmth", "energy"] as const)
      .filter((k) => a.needs[k] < LOW)
      .sort((x, y) => a.needs[x] - a.needs[y])[0];
    if (!need) continue;
    alerts.push({
      id: `need-${a.id}-${need}`, who: a.name,
      what: `${need} ${Math.round(a.needs[need])}`,
      missing: NEED_MISSING[need] ?? need,
      x: a.x, y: a.y, glyph: need === "energy" ? "☾" : "!",
    });
  }
  return alerts;
}
