import { animalAct, spawnAnimals } from "../rules/animals.ts";
import type { EntityKind, StockState } from "../rules/entities.ts";
import { fullStock, spawnEntities } from "../rules/entities.ts";
import type { NeedsState } from "../rules/needs.ts";
import { startingNeeds } from "../rules/needs.ts";
import { genWorld } from "../rules/world-gen.ts";
import type { WornState } from "../rules/gear.ts";
import { GARMENTS } from "../rules/gear.ts";
import { dogName } from "../rules/predators.ts";
import { siteSpawns } from "../rules/sites.ts";
import type { CharStats, RelState } from "../rules/bonds.ts";
import { MOOD_START, defaultStats, startRel } from "../rules/bonds.ts";
import type { DirectorState } from "../rules/beats.ts";
import { startDirector } from "../rules/beats.ts";
import type { ConductState, CrisisState, RationPolicy } from "../rules/conduct.ts";
import type { EffectState, MealState } from "../rules/mood.ts";
import type { EscapeState } from "./escape-state.ts";
import { startEscape } from "./escape-state.ts";
export type { EscapeState, RescueBoat } from "./escape-state.ts";
export { startEscape } from "./escape-state.ts";
import { startConduct } from "../rules/conduct.ts";
import type { ArrivalKind, Stance } from "../rules/companions.ts";
import { HERO_IDLE_STEPS } from "../rules/companions.ts";
import type { Proposal } from "../rules/persuasion.ts";
import { HERO_SPEED, STATE_VERSION } from "./constants.ts";
import type { PathSearchState, Waypoint } from "./pathfinding.ts";
import { normalizeSeed } from "./rng.ts";

export type ActorId = number;
export type EntityId = number;
export type PlayerId = number;
export type ActionId = string;
export type ItemId = string;
export type RecipeId = string;

export type Order =
  | { kind: "moveTo"; x: number; y: number }
  | { kind: "interact"; target: EntityId; action?: ActionId; x?: number; y?: number; arrived?: boolean; repathStep?: number }
  | { kind: "doAction"; action: ActionId; target?: EntityId; item?: string }
  | { kind: "use"; item: ItemId }
  | { kind: "craft"; recipe: RecipeId }
  | { kind: "sleep" }
  | { kind: "say"; text: string };

export type { Stance };

export type QueuedJob =
  | { kind: "do"; action: ActionId; target?: EntityId }
  | { kind: "go"; x: number; y: number }
  | { kind: "rest" };

export interface CompanionTask {
  act: string; reason: string; claim: string | null;
  target: EntityId | null; x: number | null; y: number | null;
  phase: "travel" | "work"; ordered: boolean; atStep: number;
}

export interface NewcomerState {
  kind: ArrivalKind; name: string; age: number; background: string;
  traits: string[]; stats: CharStats; rel: RelState; mood: number;
  x: number; y: number; arrivedStep: number; leavesStep: number;
  askWaitStep: number; counter: boolean;
}

export interface WorldState {
  width: number; height: number; tiles: string[]; start: [number, number];
}
export interface PlayerState {
  id: PlayerId; actorId: ActorId; companionIds: ActorId[];
}

export interface ActionState {
  actionId: ActionId; targetId: EntityId | null;
  item: string | null; // item/recipe worked on, if any
  progressSteps: number; totalSteps: number; keepProgress: boolean;
}

export interface ActorState {
  id: ActorId;
  playerId: PlayerId | null;
  kind: string;
  x: number;
  y: number;
  facing: number;
  speed: number;
  order: Order | null;
  path: Waypoint[];
  pathIndex: number;
  search: PathSearchState | null;
  action: ActionState | null;
  keptProgress: Record<string, number>;
  // The pack (stacks carry stocked step; inv is the total) and
  inv: Record<string, number>;
  stacks: ItemStack[];
  water: WaterState;
  illness: number;
  injury: number;
  worn: WornState;
  gearWear: Record<string, number>;
  tools: Record<string, number>;
  wet: number;
  torchUntilStep: number;
  needs: NeedsState;
  skillXp: Record<string, number>;
  asleep: boolean;
  collapseStepsLeft: number;
  collapseGraceSteps: number;
  dead: boolean;
  name: string;
  background: string;
  traits: string[];
  stance: Stance;
  queue: QueuedJob[];
  task: CompanionTask | null;
  decideStep: number;
  // Last job that failed at once (no path, refused on arrival):
  // autonomy avoids retrying it for a while instead of looping.
  lastFailKey: string;
  lastFailStep: number;
  // Identity and relation (S4-T3): age and the six stats feed
  // leading/charisma/persuasion; rel is bond/respect/grievance
  // toward the leader; mood is morale 0..100 (pace/willingness).
  age: number;
  stats: CharStats;
  rel: RelState;
  mood: number;
  // After a refused/countered proposal, asking again waits until
  // this step (old askWaitAt); counter is their counter-offer,
  // acceptable from the party sheet without a re-roll.
  askWaitStep: number;
  counter: Proposal | null;
  // "deserted" after a crisis/dismissal: out of the party, pack
  // kept, may return if leadership improves (sim/crisis.ts).
  fate: string;
  fateStep: number;
  // Camp sense (S6-T1, old camp-sense): learned 0..100, mistakes
  // raise it; placement quality scales with it and intelligence.
  campSense: number;
  // Mood in full (S6-T1 part B, rules/mood.ts): named timed
  // effects, recent meals for variety, last sleep's rest
  effects: EffectState[];
  meals: MealState[];
  lastRest: number | null;
  sleepSteps: number;
  deathCause: string;
}

export interface ItemStack {
  item: ItemId;
  count: number;
  stockedStep: number;
}

export interface WaterState {
  clean: number;
  dirty: number;
  risk: number;
}

export interface EntityState {
  id: EntityId;
  kind: EntityKind | string;
  x: number;
  y: number;
  tile: string;
  stocks: Record<string, StockState>;
  lit: boolean;
  fuelSteps: number;
  item: ItemId | null;
  count: number;
  species: string | null;
  // Predator/dog reuse animalMode/modeSteps/heading/home.
  setStep: number;
  usesLeft: number;
  // Buildings/sites (S6-T1): shelter hut flag, tent capacity and
  // insulation, firepit level, garden planting, storage contents,
  // site seen/looted. Defaults are the un-upgraded building.
  hut: boolean;
  cap: number;
  ins: number;
  level: number;
  plantedStep: number;
  doneStep: number;
  stored: StoredStack[];
  seen: boolean;
  looted: boolean;
  // Drying rack batches (kind/count/doneStep, doneStep moves
  // with the weather rate) and the raft's hull/size on its
  drying: DryingBatch[];
  hull: number;
  size: number;
  signal: boolean;
  homeX: number;
  homeY: number;
  heading: number;
  animalMode: string;
  modeSteps: number;
}

// Food in a storage pit: stockedStep is when it was gathered,
// storedStep when it went in; pit time ages at STORE_RATE.
export interface DryingBatch {
  kind: string;
  count: number;
  doneStep: number;
}

export interface StoredStack {
  item: ItemId;
  count: number;
  stockedStep: number;
  storedStep: number;
}

export function makeEntity(
  id: EntityId,
  kind: EntityKind | string,
  x: number,
  y: number,
  tile = "",
  stocks: Record<string, StockState> = {},
): EntityState {
  return {
    id, kind, x, y, tile, stocks, lit: false, fuelSteps: 0, item: null, count: 0,
    species: null, homeX: x, homeY: y, heading: 0, animalMode: "", modeSteps: 0,
    setStep: 0, usesLeft: 0,
    hut: false, cap: 1, ins: 0, level: 0, plantedStep: -1, doneStep: -1,
    stored: [], seen: false, looted: false,
    drying: [], hull: 100, size: 1, signal: false,
  };
}

// The dog (old s.dog); position lives on its entity.
export interface DogState {
  state: "wild" | "taming" | "tamed" | "gone" | "dead";
  trust: number;
  hunger: number;
  hp: number;
  injury: number;
  name: string;
  following: boolean;
  seen: boolean;
  fedDay: number;
  feeds: number;
  goneAtStep: number;
}

export interface PredatorState {
  signDay: number;
  met: boolean;
  cooldownUntilStep: number;
}

export interface SimState {
  version: 1;
  seed: number;
  rng: number;
  step: number;
  world: WorldState;
  players: PlayerState[];
  actors: ActorState[];
  entities: EntityState[];
  dog: DogState;
  predators: PredatorState;
  // A waiting newcomer, or null (Slice 4 arrivals).
  newcomer: NewcomerState | null;
  // Leadership conduct, the ration policy in force, and an
  // unfolding crisis (theft/desertion warning or cooldown).
  conduct: ConductState;
  ration: RationPolicy;
  crisis: CrisisState | null;
  // Story director (Slice 5): pending beats, narration journal and
  // per-day call counters, all plain data (rules/beats.ts).
  director: DirectorState;
  escape: EscapeState;
  // Hero idle autonomy (#8) switch. Off in a bare createState (tests,
  // scripted and perf scenarios keep a passive hero); the app turns it
  // on for a real game at boot (app/main.ts). Plain data, so a save
  // keeps it; a save without it loads as off until the app sets it.
  heroAuto: boolean;
  nextId: number;
}

export function allocateId(state: SimState): number {
  const id = state.nextId;
  state.nextId += 1;
  return id;
}

// A fresh actor; packs are personal by construction.
export function makeActor(
  id: ActorId, playerId: PlayerId | null, kind: string,
  x: number, y: number, speed: number, name: string,
): ActorState {
  return {
    id, playerId, kind, x, y, facing: 0, speed, order: null,
    inv: {}, stacks: [], water: { clean: 0, dirty: 0, risk: 0 },
    illness: 0, injury: 0,
    worn: { body: "shirt", head: null },
    gearWear: { shirt: GARMENTS.shirt?.life ?? 480 },
    tools: {}, wet: 0, torchUntilStep: 0,
    path: [], pathIndex: 0, search: null, action: null, keptProgress: {},
    needs: startingNeeds(), skillXp: {},
    asleep: false, collapseStepsLeft: 0, collapseGraceSteps: 0, dead: false,
    name, background: "", traits: [], stance: "follow",
    queue: [], task: null, decideStep: 0, lastFailKey: "", lastFailStep: -9999,
    age: 30, stats: defaultStats(), rel: startRel(null, null), mood: MOOD_START,
    askWaitStep: 0, counter: null, fate: "", fateStep: 0, campSense: 0,
    effects: [], meals: [], lastRest: null, sleepSteps: 0, deathCause: "",
  };
}

// The controlled character and living party (actors[0] is hero).
export function heroOf(state: SimState): ActorState | undefined {
  return state.actors[0];
}
export function livingParty(state: SimState): ActorState[] {
  return state.actors.filter((actor) =>
    !actor.dead && actor.fate !== "deserted" && actor.fate !== "rescued");
}
export function companionsOf(state: SimState): ActorState[] {
  return state.actors.slice(1).filter((actor) =>
    !actor.dead && actor.fate !== "deserted" && actor.fate !== "rescued");
}

// A fresh game: island from the seed, hero at the start tile.
// sim PRNG still starts at the seed.
export function createState(seed: number, width = 24, height = 24): SimState {
  const normalized = normalizeSeed(seed);
  const generated = genWorld(normalized, width, height);
  const worldWidth = generated.rows[0]?.length ?? 0;
  const worldHeight = generated.rows.length;
  const state: SimState = {
    version: STATE_VERSION,
    seed: normalized,
    rng: normalized,
    step: 0,
    world: {
      width: worldWidth,
      height: worldHeight,
      tiles: generated.rows,
      start: generated.start,
    },
    players: [],
    actors: [],
    entities: [],
    dog: {
      state: "wild", trust: 0, hunger: 55, hp: 10, injury: 0,
      name: dogName(normalized), following: false, seen: false,
      fedDay: 0, feeds: 0, goneAtStep: 0,
    },
    predators: { signDay: 0, met: false, cooldownUntilStep: 0 },
    newcomer: null,
    conduct: startConduct(),
    ration: "equal",
    crisis: null,
    director: startDirector(),
    escape: startEscape(),
    heroAuto: false,
    nextId: 1,
  };
  const playerId = allocateId(state);
  const heroId = allocateId(state);
  state.players.push({ id: playerId, actorId: heroId, companionIds: [] });
  const hero = makeActor(
    heroId, playerId, "hero",
    generated.start[0] + 0.5, generated.start[1] + 0.5, HERO_SPEED, "You",
  );
  hero.background = "castaway"; // default until createCharacter
  // Hero autonomy (#8): the idle delay runs from the start, so he
  // waits for the player's first tap instead of wandering off at step 0.
  hero.decideStep = HERO_IDLE_STEPS;
  state.actors.push(hero);
  for (const spawn of spawnEntities(state.world)) {
    state.entities.push(makeEntity(allocateId(state), spawn.kind, spawn.x, spawn.y, spawn.tile, spawn.stocks));
  }
  // Animals at their old spots with depletion stocks.
  for (const spawn of spawnAnimals(state.world, normalized)) {
    const act = animalAct(spawn.kind) ?? "hunt";
    const stocks: Record<string, StockState> = { [act]: fullStock(act) };
    if (spawn.kind === "bird") stocks.forage = fullStock("forage");
    const entity = makeEntity(allocateId(state), "animal", spawn.x, spawn.y, spawn.tile, stocks);
    entity.species = spawn.kind;
    entity.animalMode = "graze";
    entity.modeSteps = 80 + (entity.id % 5) * 40; // stagger first wander, no rng draw
    state.entities.push(entity);
  }
  // Exploration sites (S6-T1): placed from the seed, hidden until
  // discovered by proximity (sim/sites.ts); cave carries the
  // gather stock its loose stones draw on.
  for (const site of siteSpawns(state.world, normalized, generated.start)) {
    const entity = makeEntity(
      allocateId(state), "site", site.x + 0.5, site.y + 0.5,
      state.world.tiles[site.y]?.[site.x] ?? "",
      site.kind === "cave" ? { gather: fullStock("gather") } : {},
    );
    entity.species = site.kind;
    state.entities.push(entity);
  }
  return state;
}

export function findActor(state: SimState, id: ActorId): ActorState | undefined {
  return state.actors.find((actor) => actor.id === id);
}

export function findEntity(state: SimState, id: EntityId): EntityState | undefined {
  return state.entities.find((entity) => entity.id === id);
}
