import type { Daimon } from "../rules/daimon.ts";
import type { FirstDay } from "../rules/first-day.ts";
import type { Growth } from "../rules/levels.ts";
import { animalAct, spawnAnimals } from "../rules/animals.ts";
import type { StockState } from "../rules/entities.ts";
import { fullStock, spawnEntities } from "../rules/entities.ts";
import { makeEntity, type EntityState } from "./entity-state.ts";
export type { DryingBatch, EntityState, StoredStack } from "./entity-state.ts";
export { makeEntity } from "./entity-state.ts";
import type { NeedsState } from "../rules/needs.ts";
import { startingNeeds } from "../rules/needs.ts";
import type { WornState } from "../rules/gear.ts";
import { GARMENTS } from "../rules/gear.ts";
import { dogName } from "../rules/predators.ts";
import { villageSiteSpawns } from "../rules/sites.ts";
import type { SiteSpawn } from "../rules/sites.ts";
import { genVillage } from "../rules/village-gen.ts";
import type { CharStats, RelState } from "../rules/bonds.ts";
import { MOOD_START, defaultStats, startRel } from "../rules/bonds.ts";
import type { DirectorState } from "../rules/beats.ts";
import { startDirector } from "../rules/beats.ts";
import { startConduct, type ConductState, type CrisisState, type RationPolicy } from "../rules/conduct.ts";
import { startMind, type MindState } from "../rules/mind.ts";
import { startParasite, type ParasiteState } from "../rules/parasite.ts";
import type { EffectState, MealState } from "../rules/mood.ts";
import { startEscape, type EscapeState } from "./escape-state.ts";
export type { EscapeState } from "./escape-state.ts";
export { startEscape } from "./escape-state.ts";
import type { ArrivalKind, Stance } from "../rules/companions.ts";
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
  | { kind: "say"; text: string }
  | { kind: "steer"; dx: number; dy: number; run: boolean };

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
  width: number; height: number; tiles: string[]; start: [number, number]; walls?: Record<string, "wall" | "gate">;
}
// The barge trip (sim/trip.ts): the map not in play waits here.
export interface PlaceState {
  world: WorldState; entities: EntityState[];
}
export interface TripState {
  atForge: boolean; other: PlaceState;
  berth?: { x: number; y: number }; // where the barge is moored at home
}
export interface PlayerState {
  id: PlayerId; actorId: ActorId; companionIds: ActorId[];
}

export interface ActionState {
  actionId: ActionId; targetId: EntityId | null;
  item: string | null; // item/recipe worked on, if any
  progressSteps: number; totalSteps: number; keepProgress: boolean;
  at?: { x: number; y: number }; // place: the tile being built on
  heldSteps?: number; // hunt: steps the strike waited for the creep (sim/stalk.ts)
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
  sneak?: boolean; // the sneak toggle, new play only
  hand?: string | null; // held tool, new play only
  gearWear: Record<string, number>;
  tools: Record<string, number>;
  wet: number;
  torchUntilStep: number;
  wardedUntilStep?: number; // the daimon keeps the dark off a new host
  darkSinceStep?: number; // E-1: when this actor entered the dark
  hostResidue?: { until: number; strength: number; day: number }; // E-2 former-host residue
  growth?: Growth; // level xp and perks (new play)
  fight?: { hitAt?: number; readyAt?: number; dodgeAt?: number; safeUntil?: number; dx?: number; dy?: number; heavy?: boolean; queued?: "light" | "heavy"; aim?: { x: number; y: number } }; // steps; new play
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
  mind: MindState; // strain and suspicion toward the voice (plan.md 5-6)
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

export interface GoalState { due: number; result?: "met" | "missed" } // due: a step

// Colony task list (colony-plan.md C-2, sim/colony.ts): one row
// per declared job. glyph is sim data for the UI: done, waiting,
// blocked (reason says why). pinnedTo beats the list for that
// person; refusals keep who said no and why.
export interface ColonyRefusal { actor: ActorId; reason: string; step: number }
export interface ColonyTask {
  id: number; act: ActionId; item?: string; target?: EntityId;
  priority: number; stockItem?: string; stockTarget?: number;
  pinnedTo?: ActorId; claimedBy: ActorId | null;
  glyph: "✓" | "…" | "!"; reason: string; refusals: ColonyRefusal[];
}
export type NightPreset = "dusk" | "watch" | "threshold"; // C-3 roster
export interface ColonyFirstDay { // C-6 prep kin asks
  ask: number; said: number; spoke: boolean; wood: number; food: number;
}
export interface ColonyState {
  enabled: boolean; cap: number; hostId: ActorId;
  tasks: ColonyTask[]; targets: Record<string, number>; nextTaskId: number;
  roster?: Record<ActorId, NightPreset>; // C-3; absent = dusk for all
  defence?: { alarmUntilStep: number; darkHits: number }; // C-5
  name?: string; firstDay?: ColonyFirstDay; // C-6 prep
  attritionGuard?: boolean; migratedStep?: number; // C-6 prep, guard default off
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
  trip?: TripState; // set by the first barge trip (sim/trip.ts)
  goal?: GoalState; // the season's ambition (sim/goal.ts)
  parasite: ParasiteState; // the voice itself: level, xp, taint; outlives any host (plan.md 8a)
  learnedTier?: number; // research stations stood at (new play), kept across hosts
  daimonName?: string; // the name the player gave it
  firstDay?: FirstDay; heroAuto?: boolean; heroAutoHold?: boolean; darkSteps?: number; newPlay?: boolean; // newPlay: direct control (plan.md RW-1); #8 opt-in; hold: UI sets per frame while a menu is open (not saved)
  daimon?: Daimon; // new play only (plan.md section 7)
  colony?: ColonyState; // colony pivot C-2; absent/off = direct mode, old saves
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
    effects: [], meals: [], lastRest: null, sleepSteps: 0, deathCause: "", mind: startMind(),
  };
}

// The controlled character and living party (actors[0] is hero).
export function heroOf(state: SimState): ActorState | undefined {
  return state.actors[0];
}
export function livingParty(state: SimState): ActorState[] {
  return state.actors.filter((actor) =>
    !actor.dead && actor.fate !== "deserted");
}
export function companionsOf(state: SimState): ActorState[] {
  return state.actors.slice(1).filter((actor) =>
    !actor.dead && actor.fate !== "deserted");
}

// A fresh game (plan.md 16): the village from the seed, its well, mine and
// cave known from the start, the hero at his own door.
export function createState(seed: number, width = 40, height = 40): SimState {
  const normalized = normalizeSeed(seed);
  const village = genVillage(normalized, width, height);
  return assembleState(normalized, village, () => villageSiteSpawns(village.layout), true);
}

export const createVillageState = createState;

export function assembleState(
  normalized: number,
  generated: { rows: string[]; start: [number, number] },
  sitesOf: (grid: { width: number; height: number; tiles: string[] }) => SiteSpawn[],
  knownSites: boolean,
): SimState {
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
    parasite: startParasite(),
    nextId: 1,
  };
  const playerId = allocateId(state);
  const heroId = allocateId(state);
  state.players.push({ id: playerId, actorId: heroId, companionIds: [] });
  const hero = makeActor(
    heroId, playerId, "hero",
    generated.start[0] + 0.5, generated.start[1] + 0.5, HERO_SPEED, "You",
  );
  hero.background = "farmer"; // default until createCharacter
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
  for (const site of sitesOf(state.world)) {
    const entity = makeEntity(
      allocateId(state), "site", site.x + 0.5, site.y + 0.5,
      state.world.tiles[site.y]?.[site.x] ?? "",
      site.kind === "cave" || site.kind === "mine" ? { gather: fullStock("gather") } : {},
    );
    entity.species = site.kind;
    if (knownSites) entity.seen = true; // people know their own well
    state.entities.push(entity);
  }
  return state;
}

export function findActor(state: SimState, id: ActorId): ActorState | undefined {
  return state.actors.find((actor) => actor.id === id);
}

export { findEntity } from "./entity-index.ts";
