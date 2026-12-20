// Why a raft or rescue action cannot start (S6-T1 part B):
// the old acts' refusals as plain reasons (bed, drying and
// curing moved to validate-stores.ts). Undefined means "not one of these actions", like
// validate-build. Launch boarding/consent is planned in
// sim/voyage.ts at command time; here only the raft itself.

import {
  RAFT_ENLARGE, RAFT_MEND, RAFT_PARTS, mirrorSky,
} from "../rules/escape.ts";
import { WOOD } from "../rules/fire.ts";
import { dayAtStep } from "../rules/time-scale.ts";
import { isNightAtStep, weatherCodeAtStep } from "../rules/weather.ts";
import { buildingNear } from "./camp.ts";
import { nearTileCode, tileCodeAt } from "./context.ts";
import { raftEntity } from "./escape.ts";
import { countOf } from "./inventory.ts";
import type { ActorState, EntityId, SimState } from "./state.ts";
import { findEntity } from "./state.ts";

const ESCAPE_ACTIONS = new Set([
  "signal", "flash", "raft", "enlarge", "launch",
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
    case "signal": {
      if (code !== "R") return "A signal fire needs the high rocks.";
      const weather = weatherCodeAtStep(state.seed, state.step);
      if (["rain", "storm", "thunder"].includes(weather)) {
        return "No signal fire will catch in this weather.";
      }
      if (state.escape.signalDays.includes(day)) {
        return "You have already been seen today. Wait for a new day.";
      }
      if (state.entities.some((e) => e.kind === "campfire" && e.signal && e.lit)) {
        return "A signal fire is already burning.";
      }
      if (countOf(actor, "wood") < WOOD.signal) {
        return `You need ${WOOD.signal} wood for a signal fire.`;
      }
      return null;
    }
    case "flash": {
      if (countOf(actor, "mirror") < 1) {
        return "You need a signal mirror. Make one at a workbench.";
      }
      if (state.escape.signalDays.includes(day)) {
        return "You have already been seen today. Wait for a new day.";
      }
      if (state.escape.mirrorDay === day) {
        return "You have already flashed the mirror today.";
      }
      const weather = weatherCodeAtStep(state.seed, state.step);
      if (!mirrorSky(weather, isNightAtStep(state.step))) {
        return "The mirror needs clear daylight to catch the sun.";
      }
      const lookout = buildingNear(state, "lookout", actor.x, actor.y, 1.6);
      if (code !== "R" && !lookout) {
        return "Flash the mirror from high ground: the rocks or a lookout.";
      }
      return null;
    }
    case "raft": {
      const raft = raftEntity(state);
      if (raft) {
        const near = Math.abs(actor.x - raft.x) + Math.abs(actor.y - raft.y) <= 2.2;
        if (!near) return "The raft is not here to mend.";
        if (raft.hull >= 100) return "The raft is already sound.";
        if (countOf(actor, "raftpart") < RAFT_MEND.raftpart || countOf(actor, "rope") < 1) {
          return "Mending takes 1 raft part and 1 rope.";
        }
        return null;
      }
      const shore = code === "S" && nearTileCode(state, actor.x, actor.y, "W");
      if (!shore) return "Assemble the raft on the shore.";
      if (countOf(actor, "raftpart") < RAFT_PARTS) {
        return `You need ${RAFT_PARTS} raft parts. Make them at a workbench.`;
      }
      return null;
    }
    case "enlarge": {
      const raft = raftEntity(state);
      if (!raft) return "You have no raft to enlarge.";
      if (Math.abs(actor.x - raft.x) + Math.abs(actor.y - raft.y) > 2.2) {
        return "The raft is not here to enlarge.";
      }
      if (raft.size >= 2) return "The raft already has room for three.";
      if (raft.hull < 100) return "Mend the raft before enlarging her.";
      if (countOf(actor, "raftpart") < RAFT_ENLARGE.raftpart || countOf(actor, "rope") < 1) {
        return `Enlarging takes ${RAFT_ENLARGE.raftpart} raft parts and 1 rope.`;
      }
      return null;
    }
    case "launch": {
      const raft = raftEntity(state);
      if (!raft) return "You have no raft. Assemble one on the shore from raft parts.";
      if (Math.abs(actor.x - raft.x) + Math.abs(actor.y - raft.y) > 2.2) {
        return "The raft is not here to launch.";
      }
      return null;
    }
    default:
      return undefined;
  }
}
