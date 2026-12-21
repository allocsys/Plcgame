// Why a raft or rescue action cannot start (S6-T1 part B):
// the old acts' refusals as plain reasons (bed, drying and
// curing moved to validate-stores.ts). Undefined means "not one of these actions", like
// validate-build. Launch boarding/consent is planned in
// sim/voyage.ts at command time; here only the raft itself.

import {
  RAFT_ENLARGE, RAFT_MEND, RAFT_PARTS,
} from "../rules/escape.ts";
import { dayAtStep } from "../rules/time-scale.ts";
import { nearTileCode, tileCodeAt } from "./context.ts";
import { raftEntity } from "./escape.ts";
import { countOf } from "./inventory.ts";
import type { ActorState, EntityId, SimState } from "./state.ts";
import { findEntity } from "./state.ts";

const ESCAPE_ACTIONS = new Set([
  "raft", "enlarge", "launch",
]);

export function validateEscapeAction(
  state: SimState,
  actor: ActorState,
  actionId: string,
  targetId: EntityId | undefined,
  _item: string | null,
): string | null | undefined {
  if (!ESCAPE_ACTIONS.has(actionId)) return undefined;
  if (state.escape.over) return "The tale is over.";
  const target = targetId !== undefined ? findEntity(state, targetId) : undefined;
  const code = tileCodeAt(state, actor.x, actor.y);
  const day = dayAtStep(state.step);
  switch (actionId) {
    case "raft": {
      const raft = raftEntity(state);
      if (raft) {
        const near = Math.abs(actor.x - raft.x) + Math.abs(actor.y - raft.y) <= 2.2;
        if (!near) return "The barge is not here to mend.";
        if (raft.hull >= 100) return "The barge is already sound.";
        if (countOf(actor, "raftpart") < RAFT_MEND.raftpart || countOf(actor, "rope") < 1) {
          return "Mending takes 1 barge part and 1 rope.";
        }
        return null;
      }
      const shore = code === "S" && nearTileCode(state, actor.x, actor.y, "W");
      if (!shore) return "Assemble the barge on the shore.";
      if (countOf(actor, "raftpart") < RAFT_PARTS) {
        return `You need ${RAFT_PARTS} barge parts. Make them at a workbench.`;
      }
      return null;
    }
    case "enlarge": {
      const raft = raftEntity(state);
      if (!raft) return "You have no barge to enlarge.";
      if (Math.abs(actor.x - raft.x) + Math.abs(actor.y - raft.y) > 2.2) {
        return "The barge is not here to enlarge.";
      }
      if (raft.size >= 2) return "The barge already has room for three.";
      if (raft.hull < 100) return "Mend the barge before enlarging her.";
      if (countOf(actor, "raftpart") < RAFT_ENLARGE.raftpart || countOf(actor, "rope") < 1) {
        return `Enlarging takes ${RAFT_ENLARGE.raftpart} barge parts and 1 rope.`;
      }
      return null;
    }
    case "launch": {
      const raft = raftEntity(state);
      if (!raft) return "You have no barge. Assemble one on the shore from barge parts.";
      if (Math.abs(actor.x - raft.x) + Math.abs(actor.y - raft.y) > 2.2) {
        return "The barge is not here to launch.";
      }
      return null;
    }
    default:
      return undefined;
  }
}
