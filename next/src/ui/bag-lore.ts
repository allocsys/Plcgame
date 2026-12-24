// The Bag sheet as the voice sees it (CRAFT-UNKNOWN-3): a thing it does
// not know yet shows a placeholder name and no use button, a glimpsed one
// shows its name only. Every row stays; carried water is never hidden.
import { PACK_SLOTS, slotsUsed } from "../rules/slots.ts";
import type { SimState } from "../sim/state.ts";
import { voiceKnowing } from "../sim/lore.ts";
import type { Knowing } from "../rules/lore.ts";
import { BAG_GLIMPSED_NOTE, BAG_UNKNOWN_NOTE, hiddenName } from "./lore-view.ts";
import { bagModel } from "./model.ts";
import type { BagModel, BagRow } from "./model.ts";
import type { ActorState } from "../sim/state.ts";

export interface LoreBagRow extends BagRow {
  knowing: Knowing;
}

export interface LoreBagModel {
  rows: LoreBagRow[];
  water: BagModel["water"];
  slots?: string; // new play: slots used of those carried
}

export function bagLoreModel(state: SimState, actor: ActorState): LoreBagModel {
  const bag = bagModel(actor);
  const rows = bag.rows.map((row): LoreBagRow => {
    const k = voiceKnowing(state, row.item);
    if (k === "known") return { ...row, knowing: k };
    const title = k === "unknown" ? hiddenName(row.item) : row.title;
    return {
      ...row, knowing: k, title, name: title, useLabel: null,
      sub: k === "unknown" ? BAG_UNKNOWN_NOTE : BAG_GLIMPSED_NOTE,
    };
  });
  const slots = state.newPlay && actor === state.actors[0]
    ? `Slots ${slotsUsed(actor.inv)}/${PACK_SLOTS}` : undefined;
  return { rows, water: bag.water, slots };
}
