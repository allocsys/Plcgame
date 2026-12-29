// Colony C-4 daimon host (colony-plan.md §4): colony.hostId is
// the marked colonist; thoughts/offers/landmarks attach to them
// (daimon*.ts read hostOf). A takeover steals their queue and
// drops their list task, then does one daimon thing with the
// existing acts: eat the stores, open the gate, walk to the
// well at night. Resist is the existing ring (setResist, hold
// on the host card); comfort/fair-loss numbers are unchanged.
// Beta reads colonyHostView; no UI here. Deterministic.
import { beliefOf } from "../rules/belief.ts";
import { SIGNS_ASK, type SlipKind } from "../rules/daimon.ts";
import { itemDef } from "../rules/items.ts";
import { wallKey } from "../rules/terrain.ts";
import { colonyOn, hostOf, hostOthers } from "./colony-roster.ts";
import type { SimEvent } from "./events.ts";
import { addItem, bestFood } from "./inventory.ts";
import { assignJob, jobForAct } from "./party-ai.ts";
import type { ActorId, ActorState, EntityState, SimState } from "./state.ts";
export type TakeoverKind = "eat" | "gate" | "well";
const REASON = "the daimon has their hands";
const wellOf = (state: SimState): EntityState | undefined =>
  state.entities.find((e) => e.kind === "site" && e.species === "well");
const gateOf = (state: SimState): EntityState | undefined =>
  state.entities.find((e) => e.kind === "gate" && !e.open);
const storeFood = (state: SimState): { at: EntityState; item: string } | null => {
  for (const e of state.entities) {
    if (e.kind !== "storage") continue;
    const stack = e.stored.find((s) => s.count > 0 && itemDef(s.item)?.eat);
    if (stack) return { at: e, item: stack.item };
  }
  return null;
};
// Which takeover deeds are possible here and now, best first.
export function feasibleTakeovers(state: SimState, host: ActorState): TakeoverKind[] {
  const out: TakeoverKind[] = [];
  if (bestFood(host) || storeFood(state)) out.push("eat");
  if (gateOf(state)) out.push("gate");
  if (wellOf(state)) out.push("well");
  return out;
}
export const isTakeoverKind = (kind: SlipKind): kind is TakeoverKind =>
  kind === "eat" || kind === "gate" || kind === "well";
// Steal the host: queue cleared, list claim released so another
// colonist pulls the row, current task/action dropped.
export function stealHost(state: SimState, host: ActorState): void {
  host.queue = [];
  for (const row of state.colony?.tasks ?? []) {
    if (row.claimedBy === host.id) row.claimedBy = null;
  }
}
// Give the host the daimon's job (existing acts only), or
// re-give it when the last leg finished. True while a job
// stands. Gate: walk there, then open it (wall entry cleared,
// beasts may pass until someone shuts it -- C-5 defence).
export function assignTakeover(
  state: SimState, host: ActorState, kind: TakeoverKind, events: SimEvent[],
): boolean {
  const dest = kind === "gate" ? gateOf(state) : kind === "well" ? wellOf(state) : undefined;
  if (dest && Math.hypot(dest.x - host.x, dest.y - host.y) <= 1.6) {
    host.task = null; host.order = null; // arrived: finish below
  } else if (host.task?.reason === REASON || host.action) return true;
  if (kind === "eat") {
    if (!bestFood(host)) {
      const food = storeFood(state);
      if (!food) return false;
      if (Math.hypot(food.at.x - host.x, food.at.y - host.y) > 1.6) {
        return assignJob(state, host,
          { act: "goto", score: 99, reason: REASON, x: food.at.x, y: food.at.y }, events);
      }
      const stack = food.at.stored.find((s) => s.item === food.item && s.count > 0)!;
      stack.count -= 1;
      addItem(state, host, food.item, 1, events, false, stack.storedStep);
    }
    const job = jobForAct(state, host, "eat", 99, REASON);
    return job ? assignJob(state, host, job, events) : false;
  }
  const target = kind === "gate" ? gateOf(state) : wellOf(state);
  if (!target) return false;
  if (Math.hypot(target.x - host.x, target.y - host.y) <= 1.6) {
    if (kind === "gate") {
      target.open = true;
      if (state.world.walls) {
        delete state.world.walls[wallKey(Math.floor(target.x), Math.floor(target.y))];
      }
      events.push({ type: "note", actor: host.id,
        text: `${host.name} opens the gate. Their eyes are not their own.` });
    }
    return false; // arrived: the deed is done, slip runs out
  }
  return assignJob(state, host,
    { act: "goto", score: 99, reason: REASON, x: target.x, y: target.y }, events);
}
export interface ColonyHostView { // Beta host card / ask sheet
  colony: boolean; hostId: ActorId | null; hostName: string | null; marked: boolean;
  dormant: boolean; adrift: boolean; distortion: string | null;
  takeover: { kind: string; phase: "warn" | "active"; ring: number;
    resisting: boolean; canResist: boolean; until: number } | null;
  offer: { kind: string; until: number } | null;
  signs: { actor: ActorId; name: string; signs: number; told: boolean;
    mundane: number; uncanny: number; net: number; stance: string }[]; // E-2 belief
  asking: { who: ActorId; name: string; until: number | null;
    answers: ["truth", "lie", "silence"] } | null;
}
// Read model for Beta's host card / ask-host sheet. Asking is
// derived from signs too, so a loaded save (asking is session
// state) still shows the question at three signs.
export function colonyHostView(state: SimState): ColonyHostView {
  const host = hostOf(state);
  const daimon = state.daimon;
  const slip = daimon?.slip;
  const signs = hostOthers(state).map((a) => {
    const belief = beliefOf(daimon?.seen?.[a.id]);
    return {
      actor: a.id, name: a.name,
      signs: daimon?.seen?.[a.id]?.signs ?? 0,
      told: daimon?.seen?.[a.id]?.told === true,
      mundane: belief.mundane, uncanny: belief.uncanny,
      net: belief.net, stance: belief.stance,
    };
  }).filter((s) => s.signs > 0 || s.told || s.uncanny > 0 || s.mundane > 0);
  const asker = daimon?.asking
    ? state.actors.find((a) => a.id === daimon.asking?.who)
    : signs.find((s) => s.signs >= SIGNS_ASK && !s.told) &&
      state.actors.find((a) => a.id === signs.find((s) => s.signs >= SIGNS_ASK && !s.told)?.actor);
  return {
    colony: colonyOn(state),
    hostId: host?.id ?? null, hostName: host?.name ?? null,
    marked: colonyOn(state) && !!host && !host.dead,
    dormant: !!state.parasite.adrift?.dormant,
    adrift: !!state.parasite.adrift && !state.parasite.adrift.dormant,
    takeover: slip ? {
      kind: slip.kind,
      phase: state.step < slip.start ? "warn" : "active",
      ring: slip.ring, resisting: daimon?.resisting === true,
      canResist: !!host && !host.dead, until: slip.until,
    } : null,
    offer: daimon?.offer ? { kind: daimon.offer.kind, until: daimon.offer.until } : null,
    distortion: slip && state.step >= slip.start &&
      ["sly", "warm", "rot", "words", "landmark"].includes(slip.kind) ? slip.kind : null,
    signs,
    asking: asker ? {
      who: asker.id, name: asker.name,
      until: daimon?.asking?.until ?? null,
      answers: ["truth", "lie", "silence"],
    } : null,
  };
}
