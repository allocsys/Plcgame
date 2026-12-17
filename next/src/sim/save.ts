// Versioned save format (plan.md 6.9, S2-T7): the serialized state
// plus the seed and a format version. It doubles as a replay start
// point and, later, a network snapshot. Pure string in, state out --
// the storage adapter (platform/) and autosave timing live in the app.
//
// Loading an unknown or newer version fails safely with a reason and
// never corrupts data: parseSave only reads, and the caller keeps the
// stored text untouched when it refuses.
import { MOOD_START, cleanRel, defaultStats } from "../rules/bonds.ts";
import { cleanDirector } from "../rules/beats.ts";
import { cleanConduct, cleanRation } from "../rules/conduct.ts";
import { STATE_VERSION } from "./constants.ts";
import { cleanTools } from "../rules/tools.ts";
import type { SimState } from "./state.ts";
import { allocateId, makeEntity, startEscape } from "./state.ts";
import { cleanEffects, cleanMeals } from "../rules/mood.ts";
import { cleanMilestones, cleanOmens } from "../rules/dreams.ts";
import { cleanEnding } from "../rules/escape.ts";
import { dayAtStep } from "../rules/time-scale.ts";
import { seasonAtStep } from "../rules/weather.ts";
import { fullStock } from "../rules/entities.ts";
import { siteSpawns } from "../rules/sites.ts";

export const SAVE_VERSION = 1;
export const SAVE_KEY = "plcgame-next-save-v1";

export interface SaveEnvelope {
  version: number;
  seed: number;
  state: SimState;
}

export type LoadResult =
  | { ok: true; state: SimState }
  | { ok: false; reason: string };

export function serializeSave(state: SimState): string {
  const envelope: SaveEnvelope = { version: SAVE_VERSION, seed: state.seed, state };
  return JSON.stringify(envelope);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

// Enough shape checking that a corrupt or foreign save is refused with
// a message instead of crashing the first step. Fields the sim reads
// every step are checked; the rest is plain data the step tolerates.
function stateShapeProblem(state: Record<string, unknown>): string | null {
  if (state.version !== STATE_VERSION) return `state version ${String(state.version)} is not supported`;
  for (const field of ["seed", "rng", "step", "nextId"]) {
    if (!isFiniteNumber(state[field])) return `state.${field} is missing or not a number`;
  }
  const world = state.world;
  if (!isRecord(world)) return "state.world is missing";
  if (!isFiniteNumber(world.width) || !isFiniteNumber(world.height)) return "state.world size is missing";
  if (!Array.isArray(world.tiles) || world.tiles.some((row) => typeof row !== "string")) {
    return "state.world.tiles is not a list of rows";
  }
  if (world.tiles.length !== world.height) return "state.world.tiles does not match its height";
  for (const field of ["players", "actors", "entities"]) {
    if (!Array.isArray(state[field])) return `state.${field} is not a list`;
  }
  const actors = state.actors as unknown[];
  if (!actors.length) return "state has no actors";
  for (const actor of actors) {
    if (!isRecord(actor)) return "an actor is not an object";
    if (!isFiniteNumber(actor.id) || !isFiniteNumber(actor.x) || !isFiniteNumber(actor.y)) {
      return "an actor is missing its id or position";
    }
    if (!isRecord(actor.needs)) return "an actor is missing its needs";
    for (const need of ["hunger", "thirst", "warmth", "energy", "hp", "maxHp"]) {
      if (!isFiniteNumber(actor.needs[need])) return `an actor's ${need} is not a number`;
    }
    if (!isRecord(actor.inv) || !Array.isArray(actor.stacks) || !isRecord(actor.water)) {
      return "an actor's pack is malformed";
    }
  }
  for (const entity of state.entities as unknown[]) {
    if (!isRecord(entity) || !isFiniteNumber(entity.id) || typeof entity.kind !== "string") {
      return "an entity is malformed";
    }
  }
  return null;
}

export function parseSave(text: string): LoadResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reason: "the save is not readable data" };
  }
  if (!isRecord(parsed)) return { ok: false, reason: "the save is not an object" };
  const version = parsed.version;
  if (!isFiniteNumber(version)) return { ok: false, reason: "the save has no version" };
  if (version > SAVE_VERSION) {
    return { ok: false, reason: `the save is from a newer version of the game (v${version})` };
  }
  if (version < 1) return { ok: false, reason: `unknown save version ${version}` };
  if (!isRecord(parsed.state)) return { ok: false, reason: "the save has no state" };
  const problem = stateShapeProblem(parsed.state);
  if (problem) return { ok: false, reason: problem };
  const state = parsed.state as unknown as SimState;
  // Backfill fields added since the save was written (wet S3-T1,
  // animal fields S3-T2) so an older v1 save still steps cleanly.
  for (const actor of state.actors) {
    if (typeof actor.wet !== "number") actor.wet = 0;
    if (typeof actor.injury !== "number") actor.injury = 0;
    if (!actor.worn) actor.worn = { body: "shirt", head: null };
    if (!actor.gearWear) actor.gearWear = {};
    actor.tools = cleanTools(actor.tools);
    if (typeof actor.campSense !== "number") actor.campSense = 0;
    // Companion fields (Slice 4).
    if (typeof actor.name !== "string") actor.name = actor.kind === "hero" ? "You" : "Companion";
    if (typeof actor.background !== "string") actor.background = "";
    if (!Array.isArray(actor.traits)) actor.traits = [];
    if (!["follow", "work", "guard"].includes(actor.stance)) actor.stance = "follow";
    if (!Array.isArray(actor.queue)) actor.queue = [];
    if (actor.task === undefined) actor.task = null;
    if (typeof actor.decideStep !== "number") actor.decideStep = 0;
    if (typeof actor.lastFailKey !== "string") actor.lastFailKey = "";
    if (typeof actor.lastFailStep !== "number") actor.lastFailStep = -9999;
    // Relation/mood fields (S4-T3): an older save starts fresh.
    if (typeof actor.age !== "number") actor.age = 30;
    if (!actor.stats) actor.stats = defaultStats();
    actor.rel = cleanRel(actor.rel,
      { traits: actor.traits, background: actor.background, stats: actor.stats }, null);
    if (typeof actor.mood !== "number") actor.mood = MOOD_START;
    if (typeof actor.askWaitStep !== "number") actor.askWaitStep = 0;
    if (actor.counter === undefined) actor.counter = null;
    if (typeof actor.fate !== "string") actor.fate = "";
    if (typeof actor.fateStep !== "number") actor.fateStep = 0;
    // Mood/endings fields (S6-T1 part B).
    actor.effects = cleanEffects(actor.effects, state.step);
    actor.meals = cleanMeals(actor.meals, state.step);
    if (typeof actor.lastRest !== "number") actor.lastRest = null;
    if (typeof actor.sleepSteps !== "number") actor.sleepSteps = 0;
    if (typeof actor.deathCause !== "string") actor.deathCause = "";
  }
  state.conduct = cleanConduct(state.conduct);
  state.ration = cleanRation(state.ration);
  if (state.crisis === undefined) state.crisis = null;
  // Director state (Slice 5): older saves start with no beats;
  // pending beats re-validate against the loaded step.
  state.director = cleanDirector(state.director, state.step);
  if (state.newcomer === undefined) state.newcomer = null;
  if (state.newcomer) {
    const n = state.newcomer;
    if (typeof n.age !== "number") n.age = 30;
    if (!n.stats) n.stats = defaultStats();
    n.rel = cleanRel(n.rel,
      { traits: n.traits, background: n.background, stats: n.stats }, null);
    if (typeof n.mood !== "number") n.mood = MOOD_START;
  }
  if (!state.dog) {
    state.dog = { state: "wild", trust: 0, hunger: 55, hp: 10, injury: 0,
      name: "Bracken", following: false, seen: false, fedDay: 0, feeds: 0, goneAtStep: 0 };
  }
  if (!state.predators) state.predators = { signDay: 0, met: false, cooldownUntilStep: 0 };
  for (const entity of state.entities) {
    if (entity.species === undefined) entity.species = null;
    if (typeof entity.homeX !== "number") entity.homeX = entity.x;
    if (typeof entity.homeY !== "number") entity.homeY = entity.y;
    if (typeof entity.heading !== "number") entity.heading = 0;
    if (typeof entity.animalMode !== "string") entity.animalMode = "";
    if (typeof entity.modeSteps !== "number") entity.modeSteps = 0;
    if (typeof entity.setStep !== "number") entity.setStep = 0;
    if (typeof entity.usesLeft !== "number") entity.usesLeft = 0;
    // Buildings/sites (S6-T1): older saves have none standing;
    // sites are re-placed from the seed when absent.
    if (typeof entity.hut !== "boolean") entity.hut = false;
    if (typeof entity.cap !== "number") entity.cap = 1;
    if (typeof entity.ins !== "number") entity.ins = 0;
    if (typeof entity.level !== "number") entity.level = 0;
    if (typeof entity.plantedStep !== "number") entity.plantedStep = -1;
    if (typeof entity.doneStep !== "number") entity.doneStep = -1;
    if (!Array.isArray(entity.stored)) entity.stored = [];
    if (typeof entity.seen !== "boolean") entity.seen = false;
    if (typeof entity.looted !== "boolean") entity.looted = false;
    // Drying/raft/signal (S6-T1 part B).
    if (!Array.isArray(entity.drying)) entity.drying = [];
    entity.drying = entity.drying.filter((b) => b &&
      typeof b.kind === "string" && Number.isInteger(b.count) && b.count > 0 &&
      Number.isInteger(b.doneStep)).slice(0, 4);
    if (typeof entity.hull !== "number") entity.hull = 100;
    entity.hull = Math.min(100, Math.max(0, entity.hull));
    if (entity.size !== 2) entity.size = 1;
    if (typeof entity.signal !== "boolean") entity.signal = false;
  }
  if (!state.entities.some((e) => e.kind === "site")) {
    for (const site of siteSpawns(state.world, state.seed, state.world.start)) {
      const entity = makeEntity(allocateId(state), "site",
        site.x + 0.5, site.y + 0.5, state.world.tiles[site.y]?.[site.x] ?? "",
        site.kind === "cave" ? { gather: fullStock("gather") } : {});
      entity.species = site.kind;
      state.entities.push(entity);
    }
  }
  // Escape/endings (S6-T1 part B): an older save starts with
  // none, and its standing firsts backfill silently so a hut
  // already standing never re-awards its milestone in play.
  const day = dayAtStep(state.step);
  const hadEscape = !!state.escape && typeof state.escape === "object";
  if (!hadEscape) state.escape = startEscape();
  const esc = state.escape;
  esc.signalDays = [...new Set((Array.isArray(esc.signalDays) ? esc.signalDays : [])
    .filter((d) => Number.isInteger(d) && d >= 1 && d <= day))].slice(-3);
  if (!Number.isInteger(esc.mirrorDay) || esc.mirrorDay < 0 || esc.mirrorDay > day) esc.mirrorDay = 0;
  if (!esc.rescue || typeof esc.rescue !== "object" ||
      !(esc.rescue.untilStep > state.step) ||
      !Number.isFinite(esc.rescue.x) || !Number.isFinite(esc.rescue.y)) {
    esc.rescue = null;
  } else {
    esc.rescue.room = Math.min(3, Math.max(1, Math.round(esc.rescue.room) || 1));
    if (esc.rescue.via !== "flash") esc.rescue.via = "signal";
  }
  esc.milestones = cleanMilestones(esc.milestones, day);
  esc.omens = cleanOmens(esc.omens, state.step, day);
  esc.ending = cleanEnding(esc.ending);
  esc.over = esc.over === true || esc.ending !== null;
  if (!esc.raftNo || typeof esc.raftNo !== "object" ||
      !Number.isInteger(esc.raftNo.step) || typeof esc.raftNo.msg !== "string") {
    esc.raftNo = null;
  }
  if (!hadEscape) {
    const hero = state.actors[0];
    const facts: Record<string, number> = {};
    const mark = (kind: string, at = day): void => { facts[kind] = at; };
    if (state.entities.some((e) => e.kind === "campfire")) mark("fire");
    if (state.entities.some((e) => e.kind === "shelter")) mark("shelter");
    if (state.entities.some((e) => e.kind === "shelter" && e.hut)) mark("hut");
    if (state.dog?.state === "tamed") mark("dog");
    if (state.entities.some((e) => e.kind === "site" && e.seen)) mark("site");
    if (hero && (hero.inv.raftpart ?? 0) > 0) mark("raftpart");
    if (state.entities.some((e) => e.kind === "raft")) { mark("raftpart"); mark("raft"); }
    if (day >= 7) mark("day7", 7);
    if (day >= 30) mark("day30", 30);
    if (day >= 100) mark("day100", 100);
    if (seasonAtStep(state.step) === "winter") mark("winter");
    esc.milestones = cleanMilestones(
      Object.entries(facts).map(([kind, d]) => ({ kind, day: d })), day);
  }
  if (parsed.seed !== state.seed) return { ok: false, reason: "the save seed does not match its state" };
  return { ok: true, state };
}
