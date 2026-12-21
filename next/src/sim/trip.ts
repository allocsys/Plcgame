// The barge trip to the forge village (plan.md 18): the two maps swap
// places in the state. Only the map in play is stepped, so the other one
// waits exactly as it was left (user: home pauses). No sim RNG. Not wired
// to a command or the UI yet.

import { fullStock, spawnEntities } from "../rules/entities.ts";
import { genForgeVillage } from "../rules/forge-gen.ts";
import { villageSiteSpawns } from "../rules/sites.ts";
import { clearMovement } from "./movement.ts";
import type { PlaceState, SimState, WorldState } from "./state.ts";
import { allocateId, livingParty, makeEntity } from "./state.ts";

// The forge village as first found: its trees and plants, the three
// sites, a roof on each home, and the forge.
function newForgePlace(state: SimState): PlaceState {
  const village = genForgeVillage(state.seed);
  const world: WorldState = {
    width: village.rows[0]?.length ?? 0, height: village.rows.length,
    tiles: village.rows, start: [village.layout.dock.x, village.layout.dock.y],
  };
  const tile = (x: number, y: number): string => world.tiles[y]?.[x] ?? "";
  const entities = spawnEntities(world).map((s) =>
    makeEntity(allocateId(state), s.kind, s.x, s.y, s.tile, s.stocks));
  for (const site of villageSiteSpawns(village.layout)) {
    const entity = makeEntity(allocateId(state), "site", site.x + 0.5, site.y + 0.5, tile(site.x, site.y),
      site.kind === "well" ? {} : { gather: fullStock("gather") });
    entity.species = site.kind;
    entity.seen = true;
    entities.push(entity);
  }
  const { forge, houses } = village.layout;
  for (const plot of [...houses, forge]) {
    const roof = makeEntity(allocateId(state), "shelter", plot.x + 0.5, plot.y + 0.5, tile(plot.x, plot.y));
    roof.hut = true;
    if (plot === forge) roof.species = "forge";
    entities.push(roof);
  }
  return { world, entities };
}

export const atForge = (state: SimState): boolean => state.trip?.atForge === true;

// Take the whole living party to the other map, landing at its start.
// The barge and a following dog come along; a waiting newcomer does not.
// The barge ties up at the forge dock, and at home where it left from.
export function sail(state: SimState): void {
  const there = state.trip?.other ?? newForgePlace(state);
  const dogs = state.dog.following ? state.entities.filter((e) => e.kind === "dog") : [];
  const barge = state.entities.find((e) => e.kind === "raft") ?? null;
  const here: PlaceState = {
    world: state.world, entities: state.entities.filter((e) => e !== barge && !dogs.includes(e)),
  };
  const leaving = !atForge(state);
  const berth = leaving && barge ? { x: barge.x, y: barge.y } : state.trip?.berth;
  state.world = there.world;
  state.entities = [...there.entities, ...(barge ? [barge] : []), ...dogs];
  state.trip = { atForge: leaving, other: here, ...(berth ? { berth } : {}) };
  state.newcomer = null;
  const [sx, sy] = state.world.start;
  const mooring = !leaving && berth ? berth : { x: sx + 0.5, y: sy + 0.5 };
  if (barge) {
    barge.x = mooring.x;
    barge.y = mooring.y;
    barge.tile = state.world.tiles[Math.floor(barge.y)]?.[Math.floor(barge.x)] ?? "";
  }
  for (const actor of livingParty(state)) {
    clearMovement(actor);
    actor.x = mooring.x;
    actor.y = mooring.y;
    actor.order = null;
    actor.action = null;
    actor.task = null;
    actor.queue = [];
  }
  for (const dog of dogs) {
    dog.x = mooring.x;
    dog.y = mooring.y;
  }
}
