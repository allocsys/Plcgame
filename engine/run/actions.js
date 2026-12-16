// Every action is one entry: what it costs, what it needs, what it trains and what it does (plan.md R4.1).
// The tables (ticks, base, needs, info, skill, trains, worky, labour, at, tool) live in engine/data/acts-*.js;
// the logic (bill, prep, run; prepAs/runAs borrow another act's) in engine/run/acts-*.js, by group:
// gather, food, camp, rescue, stores, craft, build, escape. Shared helpers are in acts-helpers.js.
// create(deps) merges table and logic per act, in registry order (the menu order). c is the situation,
// E the engine, passed to prep/run. To add an action, add its table and logic to a group and its name below.
import { gatherMeta } from "../data/acts-gather.js";
import { foodMeta } from "../data/acts-food.js";
import { campMeta } from "../data/acts-camp.js";
import { rescueMeta } from "../data/acts-rescue.js";
import { storesMeta } from "../data/acts-stores.js";
import { craftMeta } from "../data/acts-craft.js";
import { buildMeta } from "../data/acts-build.js";
import { escapeMeta } from "../data/acts-escape.js";
import { gatherActs } from "./acts-gather.js";
import { foodActs } from "./acts-food.js";
import { campActs } from "./acts-camp.js";
import { rescueActs } from "./acts-rescue.js";
import { storesActs } from "./acts-stores.js";
import { craftActs } from "./acts-craft.js";
import { buildActs } from "./acts-build.js";
import { escapeActs } from "./acts-escape.js";
import { createHelpers } from "./acts-helpers.js";

const ORDER = ["goto", "forage", "fish", "hunt", "chop", "gather", "dig", "drink", "boil", "fill", "eat", "cook", "fire", "shelter", "sleep", "treat", "stoke", "spear", "signal", "respects", "flash", "bed", "rack", "dry", "collect", "set", "check", "search", "make", "repair", "wear", "strip", "hut", "expand", "insulate", "storage", "stash", "retrieve", "firepit", "hearth", "lookout", "climb", "garden", "bench", "plant", "harvest", "salt", "cure", "light", "raft", "enlarge", "launch", "feed", "call", "stay", "wait"];

function create(D) {
  const H = createHelpers(D);
  const meta = { ...gatherMeta(D), ...foodMeta(D), ...campMeta(D), ...rescueMeta(D), ...storesMeta(D), ...craftMeta(D), ...buildMeta(D), ...escapeMeta(D) };
  const logic = { ...gatherActs(D, H), ...foodActs(D, H), ...campActs(D, H), ...rescueActs(D, H), ...storesActs(D, H), ...craftActs(D, H), ...buildActs(D, H), ...escapeActs(D, H) };
  const acts = {};
  for (const name of ORDER) acts[name] = { ...meta[name], ...logic[name] };
  return acts;
}

export default { create };
