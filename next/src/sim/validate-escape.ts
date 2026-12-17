// Why a drying/curing, bed, raft or rescue action cannot
// start (S6-T1 part B): the old acts' refusals as plain
// reasons. Undefined means "not one of these actions", like
// validate-build. Launch boarding/consent is planned in
// sim/voyage.ts at command time; here only the raft itself.

import { BED_LEAVES, BED_MAX } from "../rules/buildings.ts";
import {
  RAFT_ENLARGE, RAFT_MEND, RAFT_PARTS, RACK_BATCH_MAX,
  cureSaltNeeded, mirrorSky,
} from "../rules/escape.ts";
import { WOOD } from "../rules/fire.ts";
import { dayAtStep } from "../rules/time-scale.ts";
import { isNightAtStep, weatherCodeAtStep } from "../rules/weather.ts";
import { buildingNear } from "./camp.ts";
import { nearLitFire, nearTileCode, tileCodeAt } from "./context.ts";
import { raftEntity } from "./escape.ts";
import { countOf, rawCount } from "./inventory.ts";
import type { ActorState, EntityId, SimState } from "./state.ts";
import { findEntity } from "./state.ts";

const ESCAPE_ACTIONS = new Set([
  "bed", "dry", "collect", "salt", "cure", "signal", "flash",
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
