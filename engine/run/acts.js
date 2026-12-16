// The action registry: ACTS built by actions.js from the tables it needs, the
// menu text for the prompt, and per-act skill/training/worky derivations.
import Ch from "../character/character.js";
import { BUILDINGS, TENT_EXPAND, TENT_INSULATE } from "../items/buildings.js";
import { BED, GARMENTS } from "../items/clothing.js";
import { FIRE_TICKS, FIRE_TICKS_PIT, WOOD } from "../items/fire.js";
import Items from "../items/items.js";
import { TOOLS, repairCost } from "../items/tools.js";
import { TRAPS } from "../items/traps.js";
import Act from "./actions.js";
import { KINDS } from "../world/kinds.js";

// The registry of actions lives in actions.js.
export const ACTS = Act.create({ WOOD, BED, GARMENTS, TOOLS, TRAPS, BUILDINGS, TENT_EXPAND, TENT_INSULATE, repairCost, FIRE_TICKS, FIRE_TICKS_PIT, KINDS, Items });

export const ACT_NAMES = Object.keys(ACTS);

// Menu text for the prompt: what the AI may choose from.
export const menuText = () => ACT_NAMES.map(a => a + " - " + ACTS[a].info + " [needs " + ACTS[a].needs + "]").join("\n");

// Which skill each act draws on. Each level adds SKILL_STEP to the chance and takes SKILL_FAST off the time (never below half).
const ACT_SKILL = Object.fromEntries(Object.entries(ACTS).filter(([, a]) => a.skill).map(([k, a]) => [k, a.skill]));

export const SKILL_STEP = 0.04, SKILL_FAST = 0.05, WEAK_COST = 0.05;

export const skillOf = (s, act) => ACT_SKILL[act] ? Ch.levelOf(s.xp?.[ACT_SKILL[act]]) : 0;

export const WORKY = Object.keys(ACTS).filter(k => ACTS[k].worky);

// Which skills an act trains. A success teaches more than a failure; intelligence and traits set the speed.
// Acts train what their entry says; a boar fight or escape trains too.
export const TRAINS = { fight: ["fighting"], flee: ["sneaking"], ...Object.fromEntries(Object.entries(ACTS).filter(([, a]) => a.trains).map(([k, a]) => [k, a.trains])) };
