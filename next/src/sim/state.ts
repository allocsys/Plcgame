import { STATE_VERSION } from "./constants.ts";
import { normalizeSeed } from "./rng.ts";

// Plain-data sim state (plan.md 12.7): numbers, strings, booleans, arrays and
// plain objects only. No functions, class instances, Map/Set or cycles, so the
// state JSON round-trips to an identical state and doubles as save, replay
// start point and (later) network snapshot.
export type ActorId = number;
export type EntityId = number;
export type PlayerId = number;
export type ActionId = string;
export type ItemId = string;
export type RecipeId = string;

// What an actor is currently ordered to do. A new order replaces the old one.
// Movement and timed actions consume this in later slices; for now it is the
// recorded, deterministic result of a command.
export type Order =
  | { kind: "moveTo"; x: number; y: number }
  | { kind: "interact"; target: EntityId }
  | { kind: "doAction"; action: ActionId; target?: EntityId }
  | { kind: "use"; item: ItemId }
  | { kind: "craft"; recipe: RecipeId }
  | { kind: "say"; text: string };

export interface WorldState {
  width: number;
  height: number;
  // Terrain codes, row-major, one string per row (ported in S1-T3).
  tiles: string[];
}

export interface PlayerState {
  id: PlayerId;
  // The character this player owns, plus that character's companions.
  actorId: ActorId;
  companionIds: ActorId[];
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
}

export interface EntityState {
  id: EntityId;
  kind: string;
  x: number;
  y: number;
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
  nextId: number;
}

export function allocateId(state: SimState): number {
  const id = state.nextId;
  state.nextId += 1;
  return id;
}

// Skeleton world with one player slot and its hero. Terrain, island
// generation and spawn position arrive with S1-T3.
export function createState(seed: number): SimState {
  const normalized = normalizeSeed(seed);
  const state: SimState = {
    version: STATE_VERSION,
    seed: normalized,
    rng: normalized,
    step: 0,
    world: { width: 0, height: 0, tiles: [] },
    players: [],
    actors: [],
    entities: [],
    nextId: 1,
  };
  const playerId = allocateId(state);
  const heroId = allocateId(state);
  state.players.push({ id: playerId, actorId: heroId, companionIds: [] });
  state.actors.push({
    id: heroId,
    playerId,
    kind: "hero",
    x: 0,
    y: 0,
    facing: 0,
    speed: 2.0,
    order: null,
  });
  return state;
}

export function findActor(state: SimState, id: ActorId): ActorState | undefined {
  return state.actors.find((actor) => actor.id === id);
}

export function findEntity(state: SimState, id: EntityId): EntityState | undefined {
  return state.entities.find((entity) => entity.id === id);
}
