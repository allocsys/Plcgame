// Why a bed, drying-rack or salt-curing action cannot start
// (moved out of validate-escape.ts, RESCUE-1): the old acts'
// refusals as plain reasons. Undefined means "not one of these
// actions", like validate-build.

import { BED_LEAVES, BED_MAX } from "../rules/buildings.ts";
import { RACK_BATCH_MAX, cureSaltNeeded } from "../rules/drying.ts";
import { buildingNear } from "./camp.ts";
import { nearLitFire, nearTileCode, tileCodeAt } from "./context.ts";
import { countOf, rawCount } from "./inventory.ts";
import type { ActorState, EntityId, SimState } from "./state.ts";
import { findEntity } from "./state.ts";

const STORES_ACTIONS = new Set(["bed", "dry", "collect", "salt", "cure"]);

export function validateStoresAction(
  state: SimState,
  actor: ActorState,
  actionId: string,
  targetId: EntityId | undefined,
  _item: string | null,
): string | null | undefined {
  if (!STORES_ACTIONS.has(actionId)) return undefined;
  if (state.escape.over) return "The tale is over.";
  const target = targetId !== undefined ? findEntity(state, targetId) : undefined;
  const code = tileCodeAt(state, actor.x, actor.y);
  switch (actionId) {
    case "bed": {
      if (code === "W") return "You cannot make a bed on water.";
      if (code === "M") return "The swamp is no place for a bed of leaves.";
      const cave = state.entities.some((e) => e.kind === "site" &&
        e.species === "cave" && Math.floor(e.x) === Math.floor(actor.x) &&
        Math.floor(e.y) === Math.floor(actor.y));
      if (code === "R" && !cave) return "Bare rock is no place for a bed of leaves.";
      if (state.entities.some((e) => e.kind === "bed" &&
        Math.floor(e.x) === Math.floor(actor.x) &&
        Math.floor(e.y) === Math.floor(actor.y))) {
        return "There is already a bed here.";
      }
      if (state.entities.filter((e) => e.kind === "bed").length >= BED_MAX) {
        return "You keep enough beds already.";
      }
      if (countOf(actor, "leaves") < BED_LEAVES) {
        return `You need ${BED_LEAVES} leaves for a bed.`;
      }
      return null;
    }
    case "dry": {
      const rack = target?.kind === "rack" ? target
        : buildingNear(state, "rack", actor.x, actor.y, 1.6);
      if (!rack) return "You need a drying rack next to you to hang food.";
      if (!rawCount(actor)) return "You have nothing raw to dry.";
      if (rack.drying.length >= RACK_BATCH_MAX) return "The rack is full.";
      return null;
    }
    case "collect": {
      const rack = target?.kind === "rack" ? target
        : buildingNear(state, "rack", actor.x, actor.y, 1.6);
      if (!rack) return "You need a drying rack next to you.";
      if (!rack.drying.some((b) => state.step >= b.doneStep)) {
        return rack.drying.length
          ? "Nothing on the rack is dry yet." : "Nothing is drying on the rack.";
      }
      return null;
    }
    case "salt": {
      const shore = code === "S" && nearTileCode(state, actor.x, actor.y, "W");
      if (!shore) return "You need the shore to boil seawater.";
      if (countOf(actor, "pot") < 1) return "You need a clay pot to boil seawater in.";
      if (!nearLitFire(state, actor.x, actor.y)) return "You need a fire next to you.";
      return null;
    }
    case "cure": {
      const raw = rawCount(actor);
      if (!raw) return "You have nothing raw to salt.";
      const need = cureSaltNeeded(raw);
      if (countOf(actor, "salt") < need) {
        return `You need ${need} salt to cure ${raw} raw food.`;
      }
      return null;
    }
  }
  return null;
}
