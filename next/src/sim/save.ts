// Versioned save format (plan.md 6.9, S2-T7): the serialized state
// plus the seed and a format version. It doubles as a replay start
// point and, later, a network snapshot. Pure string in, state out --
// the storage adapter (platform/) and autosave timing live in the app.
//
// Loading an unknown or newer version fails safely with a reason and
// never corrupts data: parseSave only reads, and the caller keeps the
// stored text untouched when it refuses.
import { cleanGrowth } from "./levels.ts";
import { MOOD_START, cleanRel, defaultStats } from "../rules/bonds.ts";
import { cleanDirector } from "../rules/beats.ts";
import { cleanConduct, cleanRation } from "../rules/conduct.ts";
import { cleanMind } from "../rules/mind.ts";
import { cleanHostResidue } from "./host-residue.ts";
import { cleanParasite } from "../rules/parasite.ts";
import { cleanDaimon } from "./daimon-state.ts";
import { STATE_VERSION } from "./constants.ts";
import { cleanTools, isHandTool } from "../rules/tools.ts";
import { allocateId, makeEntity, startEscape, type SimState } from "./state.ts";
import { cleanEffects, cleanMeals } from "../rules/mood.ts";
import { cleanMilestones, cleanOmens } from "../rules/dreams.ts";
import { dayAtStep } from "../rules/time-scale.ts";
import { seasonAtStep } from "../rules/weather.ts";
import { fullStock } from "../rules/entities.ts";
import { siteSpawns } from "../rules/sites.ts";
import { cleanColony } from "./colony.ts";

export const SAVE_VERSION = 1;
export const SAVE_KEY = "plcgame-next-save-v1";
// The run that New game replaced (#267); Menu > Restore previous run swaps it back.
export const BACKUP_KEY = "plcgame-next-save-v1-backup";

export interface SaveEnvelope { version: number; seed: number; state: SimState }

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

// A plain {name: number} record: junk entries drop, no NaN poisoning.
function cleanNumberRecord(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {};
  const out: Record<string, number> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (isFiniteNumber(entry)) out[key] = entry;
  }
  return out;
}

function cleanStats(value: unknown): ReturnType<typeof defaultStats> {
  const base = defaultStats();
  if (!isRecord(value)) return base;
  for (const key of Object.keys(base) as (keyof typeof base)[]) {
    if (isFiniteNumber(value[key])) base[key] = value[key] as number;
  }
  return base;
}

// Enough shape checking that a corrupt or foreign save is refused with
// a message instead of crashing the first step. Fields the sim reads
// every step are checked; the rest is plain data the step tolerates.
function stateShapeProblem(state: Record<string, unknown>): string | null {
  if (state.version !== STATE_VERSION) return `state version ${String(state.version)} is not supported`;
  for (const field of ["seed", "rng", "step", "nextId"]) {
    if (!isFiniteNumber(state[field])) return `state.${field} is missing or not a number`;
  }
  if (!Number.isInteger(state.step) || (state.step as number) < 0) {
    return "state.step is not a whole step count";
  }
  if (!Number.isInteger(state.nextId) || (state.nextId as number) < 1) {
    return "state.nextId is malformed";
  }
  const world = state.world;
  if (!isRecord(world)) return "state.world is missing";
  if (!Number.isInteger(world.width) || !Number.isInteger(world.height) ||
      (world.width as number) < 1 || (world.height as number) < 1) {
    return "state.world size is missing";
  }
  if (!Array.isArray(world.tiles) || world.tiles.some((row) => typeof row !== "string")) {
    return "state.world.tiles is not a list of rows";
  }
  if (world.tiles.length !== world.height) return "state.world.tiles does not match its height";
  if (world.tiles.some((row) => (row as string).length !== world.width)) {
    return "state.world.tiles does not match its width";
  }
  if (!Array.isArray(world.start) || world.start.length !== 2 ||
      !world.start.every((n) => isFiniteNumber(n))) {
    return "state.world.start is malformed";
  }
  for (const field of ["players", "actors", "entities"]) {
    if (!Array.isArray(state[field])) return `state.${field} is not a list`;
  }
  for (const player of state.players as unknown[]) {
    if (!isRecord(player) || !isFiniteNumber(player.id) ||
        !isFiniteNumber(player.actorId) || !Array.isArray(player.companionIds)) {
      return "a player slot is malformed";
    }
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
    if (Object.values(actor.inv).some((n) => !isFiniteNumber(n) || n < 0)) {
      return "an actor's pack holds a malformed count";
    }
    delete actor.inv.mirror; // the signal mirror is gone (RESCUE-2b)
    for (const stack of actor.stacks as unknown[]) {
      if (!isRecord(stack) || typeof stack.item !== "string" ||
          !isFiniteNumber(stack.count) || !isFiniteNumber(stack.stockedStep)) {
        return "an actor's pack holds a malformed stack";
      }
    }
    for (const field of ["clean", "dirty", "risk"]) {
      if (!isFiniteNumber(actor.water[field])) return "an actor's water is malformed";
    }
  }
  for (const entity of state.entities as unknown[]) {
    if (!isRecord(entity) || !isFiniteNumber(entity.id) || typeof entity.kind !== "string" ||
        !isFiniteNumber(entity.x) || !isFiniteNumber(entity.y)) {
      return "an entity is malformed";
    }
  }
  return null;
}

// Never throws (S6-T3): unforeseen damage refuses safely with a
// reason, so boot can fall back and leave the stored text untouched.
export function parseSave(text: string): LoadResult {
  try {
    return parseSaveInner(text);
  } catch {
    return { ok: false, reason: "the save is damaged" };
  }
}

function parseSaveInner(text: string): LoadResult {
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
  if (parsed.seed !== parsed.state.seed) {
    return { ok: false, reason: "the save seed does not match its state" };
  }
  const state = parsed.state as unknown as SimState;
  // Backfill fields added since the save was written (wet S3-T1,
  // animal fields S3-T2) so an older v1 save still steps cleanly.
  for (const actor of state.actors) {
    if (typeof actor.wet !== "number") actor.wet = 0;
    if (typeof actor.injury !== "number") actor.injury = 0;
    if (typeof actor.illness !== "number") actor.illness = 0;
    if (typeof actor.facing !== "number") actor.facing = 0;
    if (typeof actor.speed !== "number" || !(actor.speed > 0)) actor.speed = 2;
    if (typeof actor.asleep !== "boolean") actor.asleep = false;
    if (typeof actor.dead !== "boolean") actor.dead = false;
    if (!isRecord(actor.worn) ||
        (typeof actor.worn.body !== "string" && actor.worn.body !== null) ||
        (typeof actor.worn.head !== "string" && actor.worn.head !== null)) {
      actor.worn = { body: "shirt", head: null };
    }
    actor.gearWear = cleanNumberRecord(actor.gearWear);
    actor.skillXp = cleanNumberRecord(actor.skillXp);
    actor.keptProgress = cleanNumberRecord(actor.keptProgress);
    // A half-finished order/action survives only if it is whole;
    // junk here would crash the first step, so it drops to idle.
    delete actor.fight; // nor a swing or a dodge
    // A held stick does not outlive the session.
    if (!isRecord(actor.order) || typeof actor.order.kind !== "string" || actor.order.kind === "steer") actor.order = null;
    if (!isRecord(actor.action) || typeof actor.action.actionId !== "string" ||
        !isFiniteNumber(actor.action.progressSteps) ||
        !isFiniteNumber(actor.action.totalSteps) || actor.action.totalSteps < 1) {
      actor.action = null;
    }
    if (!Array.isArray(actor.path)) actor.path = [];
    actor.path = actor.path.filter((w) => isRecord(w) &&
      isFiniteNumber(w.x) && isFiniteNumber(w.y));
    if (typeof actor.pathIndex !== "number") actor.pathIndex = 0;
    actor.pathIndex = Math.min(actor.path.length, Math.max(0, Math.floor(actor.pathIndex)));
    if (!isRecord(actor.search)) actor.search = null;
    actor.tools = cleanTools(actor.tools);
    if (actor.growth !== undefined) actor.growth = cleanGrowth(actor.growth);
    if (actor.hand !== undefined && !(typeof actor.hand === "string" && isHandTool(actor.hand))) actor.hand = null;
    if (typeof actor.campSense !== "number") actor.campSense = 0;
    // Companion fields (Slice 4).
    if (typeof actor.name !== "string") actor.name = actor.kind === "hero" ? "You" : "Companion";
    if (typeof actor.background !== "string") actor.background = "";
    if (!Array.isArray(actor.traits)) actor.traits = [];
    actor.traits = actor.traits.filter((t) => typeof t === "string");
    if (!["follow", "work", "guard"].includes(actor.stance)) actor.stance = "follow";
    if (!Array.isArray(actor.queue)) actor.queue = [];
    actor.queue = actor.queue.filter((job) => isRecord(job) && typeof job.kind === "string");
    if (!isRecord(actor.task)) actor.task = null;
    if (typeof actor.decideStep !== "number") actor.decideStep = 0;
    if (typeof actor.lastFailKey !== "string") actor.lastFailKey = "";
    if (typeof actor.lastFailStep !== "number") actor.lastFailStep = -9999;
    // Relation/mood fields (S4-T3): an older save starts fresh.
    if (typeof actor.age !== "number") actor.age = 30;
    actor.stats = cleanStats(actor.stats);
    actor.rel = cleanRel(actor.rel,
      { traits: actor.traits, background: actor.background, stats: actor.stats }, null);
    if (typeof actor.mood !== "number") actor.mood = MOOD_START;
    if (typeof actor.askWaitStep !== "number") actor.askWaitStep = 0;
    if (!isRecord(actor.counter)) actor.counter = null;
    if (typeof actor.fate !== "string") actor.fate = "";
    if (typeof actor.fateStep !== "number") actor.fateStep = 0;
    // Mood/endings fields (S6-T1 part B).
    actor.effects = cleanEffects(actor.effects, state.step);
    actor.meals = cleanMeals(actor.meals, state.step);
    if (typeof actor.lastRest !== "number") actor.lastRest = null;
    if (typeof actor.sleepSteps !== "number") actor.sleepSteps = 0;
    if (typeof actor.deathCause !== "string") actor.deathCause = "";
    actor.mind = cleanMind(actor.mind); // P1: older saves load Unaware, zero strain
    cleanHostResidue(actor); // E-2: absent in old saves = none
  }
  state.conduct = cleanConduct(state.conduct);
  state.ration = cleanRation(state.ration);
  const daimon = cleanDaimon(state.daimon);
  if (daimon) state.daimon = daimon; else delete state.daimon;
  if (!isRecord(state.firstDay)) delete state.firstDay; if (typeof state.daimonName !== "string") delete state.daimonName;
  state.parasite = cleanParasite(state.parasite); // P7b: older saves load at level 1, no taint, not adrift
  if (!isRecord(state.crisis)) state.crisis = null;
  state.colony = cleanColony(state.colony, state.actors[0]?.id ?? 0, state.actors.map((a) => a.id)); // C-2/C-4; absent = direct
  if (!state.colony) delete state.colony;
  // Director state (Slice 5): older saves start with no beats;
  // pending beats re-validate against the loaded step.
  state.director = cleanDirector(state.director, state.step);
  if (!isRecord(state.newcomer)) state.newcomer = null;
  if (state.newcomer) {
    const n = state.newcomer;
    n.kind = "neighbour"; // old wreck/cave/ashore arrivals load as neighbours
    if (typeof n.name !== "string") n.name = "Stranger";
    if (typeof n.background !== "string") n.background = "";
    if (!Array.isArray(n.traits)) n.traits = [];
    n.traits = n.traits.filter((t) => typeof t === "string");
    if (typeof n.x !== "number" || typeof n.y !== "number") {
      const hero = state.actors[0] as (typeof state.actors)[number];
      n.x = hero.x; n.y = hero.y;
    }
    if (typeof n.arrivedStep !== "number") n.arrivedStep = state.step;
    if (typeof n.leavesStep !== "number") n.leavesStep = state.step;
    if (typeof n.askWaitStep !== "number") n.askWaitStep = 0;
    if (typeof n.counter !== "boolean") n.counter = false;
    if (typeof n.age !== "number") n.age = 30;
    n.stats = cleanStats(n.stats);
    n.rel = cleanRel(n.rel,
      { traits: n.traits, background: n.background, stats: n.stats }, null);
    if (typeof n.mood !== "number") n.mood = MOOD_START;
  }
  if (!isRecord(state.dog)) {
    state.dog = { state: "wild", trust: 0, hunger: 55, hp: 10, injury: 0,
      name: "Bracken", following: false, seen: false, fedDay: 0, feeds: 0, goneAtStep: 0 };
  } else {
    const dog = state.dog;
    if (!["wild", "taming", "tamed", "gone", "dead"].includes(dog.state)) dog.state = "wild";
    for (const field of ["trust", "hunger", "hp", "injury", "fedDay", "feeds", "goneAtStep"] as const) {
      if (typeof dog[field] !== "number") dog[field] = field === "hunger" ? 55 : field === "hp" ? 10 : 0;
    }
    if (typeof dog.name !== "string") dog.name = "Bracken";
    if (typeof dog.following !== "boolean") dog.following = false;
    if (typeof dog.seen !== "boolean") dog.seen = false;
  }
  if (!isRecord(state.predators)) {
    state.predators = { signDay: 0, met: false, cooldownUntilStep: 0 };
  } else {
    if (typeof state.predators.signDay !== "number") state.predators.signDay = 0;
    if (typeof state.predators.met !== "boolean") state.predators.met = false;
    if (typeof state.predators.cooldownUntilStep !== "number") {
      state.predators.cooldownUntilStep = 0;
    }
  }
  for (const entity of state.entities) {
    if (typeof entity.tile !== "string") entity.tile = "";
    if (typeof entity.lit !== "boolean") entity.lit = false;
    if (typeof entity.fuelSteps !== "number") entity.fuelSteps = 0;
    if (typeof entity.item !== "string") entity.item = null;
    if (typeof entity.count !== "number") entity.count = 0;
    if (!isRecord(entity.stocks)) entity.stocks = {};
    for (const [act, stock] of Object.entries(entity.stocks)) {
      if (!isRecord(stock) || !isFiniteNumber(stock.left) || !isFiniteNumber(stock.atStep)) {
        delete entity.stocks[act];
      }
    }
    if (typeof entity.species !== "string") entity.species = null;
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
    entity.stored = entity.stored.filter((stack) => isRecord(stack) &&
      typeof stack.item === "string" && isFiniteNumber(stack.count) &&
      isFiniteNumber(stack.stockedStep) && isFiniteNumber(stack.storedStep));
    if (typeof entity.seen !== "boolean") entity.seen = false;
    if (typeof entity.looted !== "boolean") entity.looted = false; if (typeof entity.built !== "boolean") delete entity.built; // unmarked wells stand
    // Drying/raft (S6-T1 part B).
    if (!Array.isArray(entity.drying)) entity.drying = [];
    entity.drying = entity.drying.filter((b) => b &&
      typeof b.kind === "string" && Number.isInteger(b.count) && b.count > 0 &&
      Number.isInteger(b.doneStep)).slice(0, 4);
    if (typeof entity.hull !== "number") entity.hull = 100;
    entity.hull = Math.min(100, Math.max(0, entity.hull));
    if (entity.size !== 2) entity.size = 1;
    delete (entity as { signal?: unknown }).signal;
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
  // Removed rescue fields in an older save are dropped (RESCUE-2a/2b).
  for (const k of ["rescue", "signalDays", "mirrorDay"]) delete (esc as unknown as Record<string, unknown>)[k];
  esc.milestones = cleanMilestones(esc.milestones, day);
  esc.omens = cleanOmens(esc.omens, state.step, day);
  // The end screen is gone (RESCUE-3b): an ended save plays on, and
  // whoever had sailed away is back.
  for (const k of ["ending", "over"]) delete (esc as unknown as Record<string, unknown>)[k];
  for (const a of state.actors) if (a.fate === "rescued") a.fate = "";
  delete (esc as { raftNo?: unknown }).raftNo; // boarding refusals are gone
  // Barge parts became rung 7: a save that already has them knows how.
  const host = state.actors[0];
  const hasBarge = state.entities.some((e) => e.kind === "raft") ||
    state.actors.some((a) => (a.inv.raftpart ?? 0) > 0);
  if (host && hasBarge && !host.mind.known.includes("raftpart")) host.mind.known.push("raftpart");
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
  return { ok: true, state };
}
