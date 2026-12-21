// Raft and rescue effects (S6-T1 part B), ported from
// acts-escape.js and acts-rescue.js (bed, drying and curing
// moved to effects-stores.ts). Each re-checks its context through validateEscapeAction,
// because the world kept running while the action did. Launch
// takes the household across (sim/barge.ts).

import {
  RAFT_ENLARGE, RAFT_MEND, RAFT_PARTS,
} from "../rules/escape.ts";
import type { ActionEffect } from "./effects-shared.ts";
import { fail, note } from "./effects-shared.ts";
import { raftEntity } from "./escape.ts";
import { removeItem } from "./inventory.ts";
import { awardMilestones, grantMood } from "./mood.ts";
import { allocateId, makeEntity } from "./state.ts";
import { validateEscapeAction } from "./validate-escape.ts";
import { crossBarge } from "./barge.ts";

const raft: ActionEffect = (state, actor, action, events) => {
  const bad = validateEscapeAction(state, actor, "raft", undefined, null);
  if (bad) return fail(actor, action, events, bad);
  const existing = raftEntity(state);
  if (existing) {
    removeItem(actor, "raftpart", RAFT_MEND.raftpart, events);
    removeItem(actor, "rope", RAFT_MEND.rope, events);
    existing.hull = 100;
    grantMood(state, actor, "hopeful", events);
    note(events, actor, "You mend the barge. She is sound again (hull 100/100).");
    return true;
  }
  removeItem(actor, "raftpart", RAFT_PARTS, events);
  const entity = makeEntity(allocateId(state), "raft", actor.x, actor.y);
  entity.hull = 100;
  entity.size = 1;
  state.entities.push(entity);
  grantMood(state, actor, "hopeful", events);
  awardMilestones(state, ["raft"], events);
  note(events, actor,
    "You lash the parts into a barge on the shore — room for two. " +
    "Stock food and clean water, pick a calm day, and launch.");
  return true;
};

const enlarge: ActionEffect = (state, actor, action, events) => {
  const bad = validateEscapeAction(state, actor, "enlarge", undefined, null);
  if (bad) return fail(actor, action, events, bad);
  const entity = raftEntity(state) as NonNullable<ReturnType<typeof raftEntity>>;
  removeItem(actor, "raftpart", RAFT_ENLARGE.raftpart, events);
  removeItem(actor, "rope", RAFT_ENLARGE.rope, events);
  entity.size = 2;
  grantMood(state, actor, "hopeful", events);
  note(events, actor, "You widen the barge. She has room for three now.");
  return true;
};

// Launch completion: the barge crosses, whoever stands where.
const launch: ActionEffect = (state, actor, action, events) => {
  const bad = validateEscapeAction(state, actor, "launch", undefined, null);
  if (bad) return fail(actor, action, events, bad);
  crossBarge(state, events);
  return true;
};

export const ESCAPE_EFFECTS: Readonly<Record<string, ActionEffect>> = {
  raft, enlarge, launch,
};
