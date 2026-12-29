// Colony C-5 defence presentation (colony-plan.md §6): pure
// state -> walls/gates, night watch, dawn summary. No DOM;
// app/colony*.ts renders it. Charlie's defence sim (noise verb,
// dark attacks, close-gate act) is parallel: where the sim does
// not expose a thing yet this model says so instead of faking it.
import { wallKey } from "../rules/terrain.ts";
import { colonists, stockOf } from "../sim/colony.ts";
import { nightPresetOf, rosterPhase } from "../sim/colony-roster.ts";
import type { EntityState, SimState } from "../sim/state.ts";
import { STOCK_GOODS } from "./colony-tasks-model.ts";

// A gate is shut while its tile still bars beasts: the sim keeps
// a "gate" entry in world.walls, and the C-4 takeover clears it
// (entity.open) when the host opens it in the dark.
export const gateOpen = (state: SimState, gate: EntityState): boolean =>
  gate.open === true ||
  state.world.walls?.[wallKey(Math.floor(gate.x), Math.floor(gate.y))] !== "gate";

export interface GateView {
  id: number; x: number; y: number; open: boolean;
  label: string;
}
export interface WatcherView {
  id: number; name: string; awake: boolean; onWatchNow: boolean;
}
export interface DefenceView {
  walls: number; gates: GateView[]; openGates: number;
  watchers: WatcherView[]; // roster preset "watch"
  // The sim exposes no noise level yet (C-5 sim, Charlie): the
  // indicator renders this gap until a noise field lands.
  noise: number | null;
  headline: string;
}

export function defenceView(state: SimState): DefenceView {
  const walls = state.entities.filter((e) => e.kind === "wall").length;
  const gates = state.entities.filter((e) => e.kind === "gate").map((e) => {
    const open = gateOpen(state, e);
    return {
      id: e.id, x: e.x, y: e.y, open,
      label: `Gate at ${Math.floor(e.x)}, ${Math.floor(e.y)} — ${open ? "OPEN" : "shut"}`,
    };
  });
  const openGates = gates.filter((g) => g.open).length;
  const watchers = colonists(state)
    .filter((a) => nightPresetOf(state, a.id) === "watch")
    .map((a) => ({
      id: a.id, name: a.name, awake: !a.asleep,
      onWatchNow: !a.asleep && rosterPhase(state, a) === "watch",
    }));
  const headline = !walls && !gates.length
    ? "No walls or gate yet — the household sleeps open to the dark."
    : `${walls} wall${walls === 1 ? "" : "s"}, ${gates.length} gate${gates.length === 1 ? "" : "s"}` +
      (openGates ? ` — ${openGates} OPEN` : ", all shut") +
      (watchers.length
        ? ` · watch: ${watchers.map((w) => w.name).join(", ")}`
        : " · nobody on watch roster");
  return { walls, gates, openGates, watchers, noise: null, headline };
}

// ---- Dawn summary -------------------------------------------------
// UI-side snapshot diff: taken when night falls, read at dawn.
// Who was hurt, what was lost, signs gained. Pure functions so
// the card logic is testable without a browser or a sim night.
export interface NightSnapshot {
  hurt: Record<number, number>; // actor id -> injury
  dead: number[]; // actor ids already dead at dusk
  signs: Record<number, number>; // witness id -> sign count
  stock: Record<string, number>; // good -> packs total
  names: Record<number, string>;
  openGates: number;
}

export function nightSnapshot(state: SimState): NightSnapshot {
  const hurt: Record<number, number> = {};
  const names: Record<number, string> = {};
  for (const a of state.actors) { hurt[a.id] = a.injury; names[a.id] = a.name; }
  const signs: Record<number, number> = {};
  for (const [id, w] of Object.entries(state.daimon?.seen ?? {})) {
    signs[Number(id)] = w.signs;
  }
  const stock: Record<string, number> = {};
  for (const good of STOCK_GOODS) stock[good.item] = stockOf(state, good.item);
  return {
    hurt, names, signs, stock,
    dead: state.actors.filter((a) => a.dead).map((a) => a.id),
    openGates: defenceView(state).openGates,
  };
}

export interface DawnSummary { title: string; lines: string[] }

export function dawnSummary(
  before: NightSnapshot, state: SimState,
): DawnSummary {
  const after = nightSnapshot(state);
  const lines: string[] = [];
  for (const a of state.actors) {
    if (a.dead && !before.dead.includes(a.id)) {
      lines.push(`${a.name} did not see the dawn.`);
    } else if ((after.hurt[a.id] ?? 0) > (before.hurt[a.id] ?? 0)) {
      lines.push(`${a.name} was hurt in the night.`);
    }
  }
  const lost = STOCK_GOODS
    .map((g) => ({ label: g.label.toLowerCase(),
      n: (before.stock[g.item] ?? 0) - (after.stock[g.item] ?? 0) }))
    .filter((x) => x.n > 0);
  if (lost.length) {
    lines.push(`Lost from packs: ${lost.map((x) => `${x.n} ${x.label}`).join(", ")}.`);
  }
  const gained = Object.entries(after.signs)
    .map(([id, n]) => ({ name: after.names[Number(id)] ?? "Someone",
      n: n - (before.signs[Number(id)] ?? 0) }))
    .filter((x) => x.n > 0);
  if (gained.length) {
    lines.push(`Signs gained: ${gained.map((x) => `${x.name} +${x.n}`).join(", ")}.`);
  }
  if (after.openGates > before.openGates) {
    lines.push("A gate stands open that was shut at dusk.");
  }
  if (!lines.length) lines.push("A quiet night. Nobody hurt, nothing lost.");
  return { title: "Dawn", lines };
}
