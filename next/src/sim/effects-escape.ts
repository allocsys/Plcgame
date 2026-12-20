// Raft and rescue effects (S6-T1 part B), ported from
// acts-escape.js and acts-rescue.js (bed, drying and curing
// moved to effects-stores.ts). Each re-checks its context through validateEscapeAction,
// because the world kept running while the action did. Launch
// re-plans boarding without consent (asked at command time in
// step.ts) and resolves the voyage in sim/voyage.ts.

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
import { planLaunch, resolveLaunch } from "./voyage.ts";

const raft: ActionEffect = (state, actor, action, events) => {
  const bad = validateEscapeAction(state, actor, "raft", undefined, null);
  if (bad) return fail(actor, action, events, bad);
  const existing = raftEntity(state);
  if (existing) {
    removeItem(actor, "raftpart", RAFT_MEND.raftpart, events);
    removeItem(actor, "rope", RAFT_MEND.rope, events);
    existing.hull = 100;
    grantMood(state, actor, "hopeful", events);
    note(events, actor, "You mend the raft. She is sound again (hull 100/100).");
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
    "You lash the parts into a raft on the shore — room for two. " +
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
  note(events, actor, "You widen the raft. She has room for three now.");
  return true;
};

// Launch completion: boarding was chosen and consented at
// command time (encoded in action.item); re-plan quietly for
// whoever is still here and resolve the voyage.
const launch: ActionEffect = (state, actor, action, events) => {
  const bad = validateEscapeAction(state, actor, "launch", undefined, null);
  if (bad) return fail(actor, action, events, bad);
  let boarded: number[] | undefined;
  let supplies: number | undefined;
  const m = /^launch:([\d,]*):(\d+)$/.exec(action.item ?? "");
  if (m) {
    boarded = (m[1] as string).split(",").filter(Boolean).map(Number);
    supplies = Number(m[2]);
  }
  const planned = planLaunch(state, { boarded, supplies, skipConsent: true }, events);
  if ("reason" in planned) return fail(actor, action, events, planned.reason);
  resolveLaunch(state, planned.plan, events);
  return true;
};

export const ESCAPE_EFFECTS: Readonly<Record<string, ActionEffect>> = {
  raft, enlarge, launch,
};
