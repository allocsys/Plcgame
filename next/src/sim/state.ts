import { animalAct, spawnAnimals } from "../rules/animals.ts";
import type { EntityKind, StockState } from "../rules/entities.ts";
import { fullStock, spawnEntities } from "../rules/entities.ts";
import type { NeedsState } from "../rules/needs.ts";
import { startingNeeds } from "../rules/needs.ts";
import { genWorld } from "../rules/world-gen.ts";
import type { WornState } from "../rules/gear.ts";
import { GARMENTS } from "../rules/gear.ts";
import { dogName } from "../rules/predators.ts";
import type { ArrivalKind, Stance } from "../rules/companions.ts";
import { HERO_SPEED, STATE_VERSION } from "./constants.ts";
import type { PathSearchState, Waypoint } from "./pathfinding.ts";
import { normalizeSeed } from "./rng.ts";

// Plain-data sim state (plan.md 12.7): numbers, strings, booleans, arrays and
// plain objects only. No functions, class instances, Map/Set or cycles, so the
// state JSON round-trips to an identical state and doubles as save, replay
// start point and (later) network snapshot. World space is continuous in
// tile units: tile (x, y) occupies [x, x+1) by [y, y+1), centre (x+0.5, y+0.5).
export type ActorId = number;
export type EntityId = number;
export type PlayerId = number;
export type ActionId = string;
export type ItemId = string;
export type RecipeId = string;

// What an actor is currently ordered to do. A new order replaces the old one.
// moveTo is consumed by movement; doAction runs as a timed action (6.4).
export type Order =
  | { kind: "moveTo"; x: number; y: number }
  // Walk within reach of the target, then run `action` on it (the
  // entity's obvious action when unnamed). x/y is the approach point
  // movement steers to, set when the order is taken.
  | { kind: "interact"; target: EntityId; action?: ActionId; x?: number; y?: number; arrived?: boolean; repathStep?: number }
  | { kind: "doAction"; action: ActionId; target?: EntityId }
  | { kind: "use"; item: ItemId }
  | { kind: "craft"; recipe: RecipeId }
  | { kind: "sleep" }
  | { kind: "say"; text: string };

export type { Stance };

// A job lined up in a companion's work queue (old queue.js): do an
// action (on a target when named), go to a point, or rest. Taken up
// in order between jobs, urgent needs first (sim/party-ai.ts).
export type QueuedJob =
  | { kind: "do"; action: ActionId; target?: EntityId }
  | { kind: "go"; x: number; y: number }
  | { kind: "rest" };

// What a companion is currently about (old planning/party.js task):
// the act, why, the claim that keeps two actors off one spot, and
// whether the hero ordered it. Travel phase walks to x/y first,
// then the act starts on arrival. Null for the hero and for a
// companion between jobs.
export interface CompanionTask {
  act: string;
  reason: string;
  claim: string | null;
  target: EntityId | null;
  x: number | null;
  y: number | null;
  phase: "travel" | "work";
  ordered: boolean;
  atStep: number;
}

// A newcomer waiting to be invited (old gen.js s.newcomer): who
// they are, where they wait, and when they move on. counter means
// they countered a join offer -- invite again and they join on
// their terms (guard stance, camp at the edge first).
export interface NewcomerState {
  kind: ArrivalKind;
  name: string;
  background: string;
  traits: string[];
  x: number;
  y: number;
  arrivedStep: number;
  leavesStep: number;
  askWaitStep: number;
  counter: boolean;
}

export interface WorldState {
  width: number;
  height: number;
  // Terrain codes, row-major, one string per row (S1-T3).
  tiles: string[];
  // Start tile chosen by island generation; the hero spawns at its centre.
  start: [number, number];
}

export interface PlayerState {
  id: PlayerId;
  // The character this player owns, plus that character's companions.
  actorId: ActorId;
  companionIds: ActorId[];
}

// A timed action in progress (plan.md 6.4): progress is part of state and
// is drawn as a ring. keepProgress is copied from the action def at start
// so an interrupted action knows whether its progress is banked.
export interface ActionState {
  actionId: ActionId;
  targetId: EntityId | null;
  // The item or recipe the action works on (eat/make/cook/light), if any.
  item: string | null;
  progressSteps: number;
  totalSteps: number;
  keepProgress: boolean;
}

export interface ActorState {
  id: ActorId;
  playerId: PlayerId | null;
  kind: string;
  // Float position in tile units, facing in radians, speed in tiles/second.
  x: number;
  y: number;
  facing: number;
  speed: number;
  order: Order | null;
  // Remaining smoothed waypoints for a moveTo order and the next one to
  // steer to; empty when idle. search holds a resumable A* search while a
  // path is still being found under the per-step expansion budget.
  path: Waypoint[];
  pathIndex: number;
  search: PathSearchState | null;
  // Timed action in progress, or null. Banked partial progress from
  // interrupted keepProgress actions, keyed "actionId" or "actionId:targetId";
  // starting that action again resumes from the banked steps.
  action: ActionState | null;
  keptProgress: Record<string, number>;
  // The pack: counts by item id, perishable batches oldest first
  // (stacks carry the step they were stocked; inv is the total), and
  // carried water in drinks (rules/items.ts). Plain data throughout.
  inv: Record<string, number>;
  stacks: ItemStack[];
  water: WaterState;
  // Illness severity 0..3 (old s.illness); sick rolls raise it, sleep
  // lowers it. Full conditions land in Slice 3.
  illness: number;
  // Injury severity 0..3 (old s.injury): predators/boars raise it,
  // >=2 bleeds, treatment and rest lower it. Never direct HP loss.
  injury: number;
  // Worn garments by slot, wear left per garment in old ticks, and
  // gear tool uses left (spear/bow; rules/gear.ts, S3-T3).
  worn: WornState;
  gearWear: Record<string, number>;
  tools: Record<string, number>;
  // Wetness 0..100 (old s.wet): rain soaks, fire/dry air dries;
  // wet clothes pull warmth away (rules/weather.ts WET).
  wet: number;
  // Step at which a lit torch burns out; 0 when none is lit.
  torchUntilStep: number;
  // Hunger/thirst/warmth/energy/hp (rules/needs.ts), drained every step.
  needs: NeedsState;
  // Skill xp by skill name (rules/actions.ts derives levels); empty at start.
  skillXp: Record<string, number>;
  // Asleep: by order (order.kind "sleep", S2-T8) or collapsed from
  // exhaustion (collapseStepsLeft counts down to waking). Dead actors
  // take no orders and do not drain.
  asleep: boolean;
  collapseStepsLeft: number;
  // Steps of wake grace left before zero energy collapses them again.
  collapseGraceSteps: number;
  dead: boolean;
  // Companion identity and autonomy (Slice 4): name/background/traits
  // from rules/companions.ts, stance, the work queue, the current
  // task, and the next decision step (staggered). The hero carries
  // the same fields unused, so every actor is one shape.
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
}

// One perishable batch in a pack (old batches): count portions
// stocked at stockedStep, oldest first per item.
export interface ItemStack {
  item: ItemId;
  count: number;
  stockedStep: number;
}

// Carried water: clean and dirty drinks, and the worst pollution in
// the dirty share (topping up cleaner never dilutes it).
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
  // Terrain code the entity stands on ("" for placed things).
  tile: string;
  // Depletion stocks by gathering act (rules/entities.ts).
  stocks: Record<string, StockState>;
  // Campfire: burning, and steps of fuel left.
  lit: boolean;
  fuelSteps: number;
  // Ground item: what and how many.
  item: ItemId | null;
  count: number;
  // Animal (S3-T2): species, home spot, heading, and the plain-data
  // behaviour mode (graze/wander/flee/gone) with its step timer.
  // Null/zero on everything that is not an animal.
  species: string | null;
  // Trap (S3-T3): step it was last set/checked, checks it stands.
  // Predator/dog reuse animalMode/modeSteps/heading/home.
  setStep: number;
  usesLeft: number;
  homeX: number;
  homeY: number;
  heading: number;
  animalMode: string;
  modeSteps: number;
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
  };
}

// The dog (old s.dog, S3-T4): one per island, drawn to camp from
// day 3, tamed by feeding. Position lives on its entity (kind
// "dog"); this is the bond/body state. hunger is fullness 0..100.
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

// Night predators (old s.predators): signDay is the day warning
// tracks were found (0 = not yet; that night nothing closes in),
// met whether one has closed in, cooldownUntilStep spaces hunts.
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
  nextId: number;
}

export function allocateId(state: SimState): number {
  const id = state.nextId;
  state.nextId += 1;
  return id;
}

// A fresh actor with starting needs, pack and gear: the hero at
// createState, companions when they join (sim/companions.ts).
// Personal state only; shared things (campfire, stocks) are
// entities, so inventories stay personal by construction.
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
  };
}

// The controlled character (players[0].actorId) and the living
// party. actors[0] is the controlled character; a takeover on
// death reorders the array to keep that true (sim/companions.ts).
export function heroOf(state: SimState): ActorState | undefined {
  return state.actors[0];
}
export function livingParty(state: SimState): ActorState[] {
  return state.actors.filter((actor) => !actor.dead);
}
export function companionsOf(state: SimState): ActorState[] {
  return state.actors.slice(1).filter((actor) => !actor.dead);
}

// A fresh game: the island generated from the seed (same seed, same island
// as the old game), one player slot and its hero standing at the centre of
// the generation start tile. Generation uses its own seeded stream, so the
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
    nextId: 1,
  };
  const playerId = allocateId(state);
  const heroId = allocateId(state);
  state.players.push({ id: playerId, actorId: heroId, companionIds: [] });
  state.actors.push(makeActor(
    heroId, playerId, "hero",
    generated.start[0] + 0.5, generated.start[1] + 0.5, HERO_SPEED, "You",
  ));
  // Trees, bushes, rocks, shore water and swamps from the terrain
  // (rules/entities.ts), ids after the hero's, row-major.
  for (const spawn of spawnEntities(state.world)) {
    state.entities.push(makeEntity(allocateId(state), spawn.kind, spawn.x, spawn.y, spawn.tile, spawn.stocks));
  }
  // Animals at their old spots (rules/animals.ts), each carrying the
  // depletion stock of the act that takes it. Bird nests also carry
  // a forage stock; the hunt stock is the prey population.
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
  return state;
}

export function findActor(state: SimState, id: ActorId): ActorState | undefined {
  return state.actors.find((actor) => actor.id === id);
}

export function findEntity(state: SimState, id: EntityId): EntityState | undefined {
  return state.entities.find((entity) => entity.id === id);
}
