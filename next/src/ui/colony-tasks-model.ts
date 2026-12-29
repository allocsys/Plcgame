// Colony C-3/C-4 model (colony-plan.md §3): pure state ->
// task-list rows, stock goods, alert cards, night roster and
// recruitment outlook. No DOM; app/colony-tasks.ts renders it.
// Alerts are Charlie's sim board (sim/colony-night.ts
// colonyAlerts) mapped for cards -- the C-3 derived alerts are
// gone. Roster/recruit read sim/colony-roster.ts via the same
// re-export surface.
import { itemDef } from "../rules/items.ts";
import { colonyRows, colonists, stockOf } from "../sim/colony.ts";
import { foodCover, itemCoverDays } from "../sim/stock-forecast.ts";
import {
  colonyAlerts as simAlerts, nightPresetOf, recruitmentOutlook,
  rosterPhase,
} from "../sim/colony-night.ts";
import type { NightPreset } from "../sim/colony-night.ts";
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
  wall: "🧱", gate: "🚪", closegate: "🚪",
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
  { item: "cooked", act: "cook", label: "Cooked food" },
  { item: "fish", act: "fish", label: "Fish" },
  { item: "berries", act: "forage", label: "Berries" },
  { item: "stones", act: "gather", label: "Stones" },
  { item: "clay", act: "dig", label: "Clay" },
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
    // Compact Work rows: bare good name; target lives in the pill.
    return STOCK_GOODS.find((g) => g.item === row.stockItem)?.label
      ?? itemDef(row.stockItem)?.name ?? row.stockItem;
  }
  const verb = TASK_VERBS.find((v) => v.act === row.act);
  const base = verb?.label
    ?? (row.act === "closegate" ? "Close the gate" : taskLabel(row.act));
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
      ? `${stock.current} in packs` +
        (row.glyph === "!" ? ` · ${row.reason}` : "")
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
  coverDays: number | null; // E-2: days this food alone feeds all; null = not food
}

// E-2 aggregate days-of-cover for Beta's stock header.
export const stockCover = (state: SimState) => foodCover(state);

export function stockRows(state: SimState): StockRow[] {
  return STOCK_GOODS.map((good) => ({
    ...good,
    current: stockOf(state, good.item),
    target: state.colony?.targets[good.item] ?? null,
    coverDays: itemCoverDays(state, good.item),
  }));
}

// Explanatory alert card (plan pillar 4) mapped from Charlie's
// sim board: kind/severity/message are the sim's, glyph is ours.
export interface ColonyAlert {
  id: string; kind: string; severity: "warn" | "danger";
  who: string; what: string; missing: string; message: string;
  x: number; y: number; glyph: "!" | "☾" | "🔥" | "⚠";
}
export interface AlertBoard {
  alerts: ColonyAlert[]; danger: boolean; speedHeld: boolean;
  night: boolean;
}

const ALERT_GLYPH: Record<string, ColonyAlert["glyph"]> = {
  danger: "⚠", fire: "🔥", night: "☾", "no-bed": "☾",
};

export function alertBoard(state: SimState): AlertBoard {
  const board = simAlerts(state);
  return {
    danger: board.danger, speedHeld: board.speedHeld, night: board.night,
    alerts: board.alerts.map((a, i) => ({
      id: `${a.kind}-${a.who?.id ?? "all"}-${i}`, kind: a.kind,
      severity: a.severity, who: a.who?.name ?? "Household",
      what: a.job, missing: a.missing, message: a.message,
      x: a.x, y: a.y, glyph: ALERT_GLYPH[a.kind] ?? "!",
    })),
  };
}
export const colonyAlerts = (state: SimState): ColonyAlert[] =>
  alertBoard(state).alerts;

// ---- Night roster picker rows (dusk / watch / threshold) ----
export const ROSTER_PRESETS: { id: NightPreset; label: string; hint: string }[] = [
  { id: "dusk", label: "Dusk", hint: "bed at dusk, up at dawn" },
  { id: "watch", label: "Watch", hint: "awake first half of night" },
  { id: "threshold", label: "Threshold", hint: "bed when worn out, early riser" },
];
export interface RosterRow {
  id: number; name: string; preset: NightPreset;
  phase: "day" | "watch" | "sleep"; asleep: boolean;
}
export function rosterRows(state: SimState): RosterRow[] {
  return colonists(state).map((a) => ({
    id: a.id, name: a.name, preset: nightPresetOf(state, a.id),
    phase: rosterPhase(state, a), asleep: a.asleep,
  }));
}

// ---- Recruitment outlook (cap 6 guardrails, sim-owned) ----
export interface RecruitView {
  headline: string; detail: string; canRecruit: boolean;
}
export function recruitView(state: SimState): RecruitView {
  const o = recruitmentOutlook(state);
  return {
    canRecruit: o.canRecruit,
    headline: `${o.size}/${o.cap} colonists` +
      (o.slots ? ` · room for ${o.slots}` : " · full"),
    detail: `${o.reason} · ${o.food} food (${o.foodPerHead.toFixed(1)}/head)` +
      ` · ${o.beds} bed place(s) · arrivals ×${o.arrivalFactor}`,
  };
}

// ---- Work panel scroll anchor ----
// Live repaints must not reset scroll: capture the first row
// crossing the viewport top, restore it at the same offset
// after repaint (counts above it may have grown/shrunk).
export interface ScrollRow { key: string; top: number; height: number }
export interface ScrollAnchor {
  key: string | null; delta: number; top: number;
}
export function scrollAnchor(
  rows: ScrollRow[], scrollTop: number,
): ScrollAnchor {
  const row = rows.find((r) => r.top + r.height > scrollTop);
  return row
    ? { key: row.key, delta: scrollTop - row.top, top: scrollTop }
    : { key: null, delta: 0, top: scrollTop };
}
export function restoredScrollTop(
  anchor: ScrollAnchor, rows: ScrollRow[], maxScroll: number,
): number {
  const row = anchor.key
    ? rows.find((r) => r.key === anchor.key) : undefined;
  const want = row ? row.top + anchor.delta : anchor.top;
  return Math.max(0, Math.min(want, Math.max(0, maxScroll)));
}
