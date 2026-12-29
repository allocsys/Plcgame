// What the voice learns by watching its host (CRAFT-UNKNOWN-2): every
// thing he gains, makes, builds or uses is a sighting of that id, read
// from the step's events like sim/forage-learn.ts. Host only, never while
// adrift, no RNG: same events, same lore. A thing counts once per step
// (the heaviest sighting wins). When an id becomes known the voice says
// so once. Only the voice's own inspiring is gated by this (nudge.ts);
// the hero and his companions are never held back.

import { knowing, loreName, reveal, sight, BUILDING_OF_WORK, BUILT_ACTS, WORK_ACTS } from "../rules/lore.ts";
import type { Knowing } from "../rules/lore.ts";
import { TOOL_FOR, toolKnown } from "../rules/tools.ts";
import { buildingNear } from "./camp.ts";
import { colonyBegun, hostOf } from "./colony-roster.ts";
import type { SimEvent } from "./events.ts";
import type { SimState } from "./state.ts";

function mark(seen: Map<string, number>, id: string, weight: number): void {
  seen.set(id, Math.max(seen.get(id) ?? 0, weight));
}

export function updateLore(state: SimState, events: SimEvent[]): void {
  const host = hostOf(state);
  if (!host || host.dead || state.parasite.adrift) return;
  const seen = new Map<string, number>();
  for (const e of events) {
    if (!("actor" in e) || e.actor !== host.id) continue;
    if (e.type === "itemGained") mark(seen, e.item, 1);
    else if (e.type === "fellAsleep" && buildingNear(state, "shelter", host.x, host.y, 1.2)) {
      mark(seen, "shelter", 1);
    } else if (e.type === "actionCompleted") {
      const failed = events.some((f) =>
        f.type === "actionFailed" && f.actor === host.id && f.action === e.action);
      if (failed) continue;
      if (e.item && ["make", "cook", "repair"].includes(e.action)) mark(seen, e.item, 1);
      if (e.action === "fire" || e.action === "stoke") mark(seen, "campfire", 1);
      if (e.action === "search") mark(seen, "search", 1);
      if (BUILT_ACTS.includes(e.action)) mark(seen, e.action, 2);
      else if (WORK_ACTS.includes(e.action)) mark(seen, e.action, 1);
      const used = BUILDING_OF_WORK[e.action];
      if (used) mark(seen, used, 1);
      for (const tool of TOOL_FOR[e.action] ?? []) {
        if (toolKnown(host.tools, tool)) mark(seen, tool, 1);
      }
    }
  }
  const lore = state.parasite.lore;
  for (const [id, weight] of seen) {
    if (sight(lore, id, weight, state.parasite.level)) {
      events.push({ type: "note", actor: host.id, text: `The voice begins to understand the ${loreName(id)}.` });
    }
  }
}

// A Hunch that names a recipe shows it to the voice at once.
export function revealLore(state: SimState, id: string): void {
  reveal(state.parasite.lore, id);
}

// How well the voice knows this id. In a begun colony it
// starts knowing nothing; water is always known. Unbegun
// (bare sim/scenario) everything is known, nothing hidden.
export function voiceKnowing(state: SimState, id: string): Knowing {
  if (!colonyBegun(state) || id === "water") return "known";
  return knowing(state.parasite.lore, id, state.parasite.level);
}

// Whether the voice may inspire this id: only what it fully knows.
export function voiceKnows(state: SimState, id: string): boolean {
  return voiceKnowing(state, id) === "known";
}
