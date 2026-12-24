// The Bag sheet as the voice sees it (CRAFT-UNKNOWN-3): a thing it does
// not know yet shows a placeholder name and no use button, a glimpsed one
// shows its name only. Every row stays; carried water is never hidden.
import { hasTool, isHandTool } from "../rules/tools.ts";
import { isPerishable } from "../rules/items.ts";
import { packSlots, slotsUsed } from "../rules/slots.ts";
import { coolShare } from "../sim/cool-store.ts";
import { oldestAgeSteps } from "../sim/inventory.ts";
import { freshness } from "../rules/freshness.ts";
import type { SimState } from "../sim/state.ts";
import { voiceKnowing } from "../sim/lore.ts";
import type { Knowing } from "../rules/lore.ts";
import { BAG_GLIMPSED_NOTE, BAG_UNKNOWN_NOTE, hiddenName } from "./lore-view.ts";
import { bagModel } from "./model.ts";
import type { BagModel, BagRow } from "./model.ts";
import type { ActorState } from "../sim/state.ts";

export interface LoreBagRow extends BagRow {
  equip?: boolean;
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
    if (k === "known") {
      if (row.group === "tools" && actor.hand !== undefined && isHandTool(row.item)) {
        const held = actor.hand === row.item;
        return { ...row, knowing: k, sub: held ? `${row.sub} \u00b7 in hand` : row.sub,
          equip: !held && hasTool(actor.tools, row.item) };
      }
      if (!state.newPlay || !isPerishable(row.item)) return { ...row, knowing: k };
      const age = oldestAgeSteps(state, actor, row.item) * coolShare(state, actor);
      const stage = freshness(row.item, age);
      return { ...row, knowing: k, sub: row.sub ? `${row.sub} \u00b7 ${stage}` : stage };
    }
    const title = k === "unknown" ? hiddenName(row.item) : row.title;
    return {
      ...row, knowing: k, title, name: title, useLabel: null,
      sub: k === "unknown" ? BAG_UNKNOWN_NOTE : BAG_GLIMPSED_NOTE,
    };
  });
  const slots = state.newPlay && actor === state.actors[0]
    ? `Slots ${slotsUsed(actor.inv)}/${packSlots(actor.worn.body)}` : undefined;
  return { rows, water: bag.water, slots };
}
