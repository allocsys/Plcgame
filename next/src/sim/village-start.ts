// The village start (plan.md 16, VILLAGE-3): once the hero sheet is final the
// household wakes with him -- his own house with a roof and a cold hearth, a
// few hand tools and one of his kin, bonded from day one. Only a generated
// village gets this; any other world (old fixtures) is left as it is.

import { genVillage } from "../rules/village-gen.ts";
import {
  HOUSE, KIN_BOND, KIN_MOOD, KIN_PACK, KIN_RESPECT, KIN_TOOLS, START_PACK, START_TOOLS, householdOf,
} from "../rules/household.ts";
import { addCompanion } from "./companions.ts";
import type { SimEvent } from "./events.ts";
import { addItem } from "./inventory.ts";
import type { ActorState, SimState } from "./state.ts";
import { allocateId, heroOf, makeEntity } from "./state.ts";

// True when the world rows are the village this seed makes.
export function isVillageWorld(state: SimState): boolean {
  const { width, height, tiles } = state.world;
  const village = genVillage(state.seed, width, height);
  return village.rows.length === tiles.length && village.rows.every((row, y) => row === tiles[y]);
}

function stock(state: SimState, actor: ActorState, pack: Readonly<Record<string, number>>,
  tools: Readonly<Record<string, number>>, events: SimEvent[]): void {
  for (const [item, count] of Object.entries(pack)) addItem(state, actor, item, count, events);
  for (const [tool, uses] of Object.entries(tools)) actor.tools[tool] = uses;
}

// Build the house and wake the household. Returns false when there is
// nothing to do (not a village, the tale started, or the household is there).
export function startVillage(state: SimState, events: SimEvent[]): boolean {
  const hero = heroOf(state);
  if (!hero || state.step > 0 || state.actors.length > 1) return false;
  if (!isVillageWorld(state)) return false;
  const home = genVillage(state.seed, state.world.width, state.world.height).layout.houses[0];
  if (!home) return false;
  // The roof stands on the house's own tile; the hearth by the door.
  const roof = makeEntity(allocateId(state), "shelter", home.x + 0.5, home.y + 0.5,
    state.world.tiles[home.y]?.[home.x] ?? "");
  roof.hut = true; roof.cap = HOUSE.cap; roof.ins = HOUSE.ins;
  const hearth = makeEntity(allocateId(state), "campfire", home.x + 1.5, home.y + 2.5,
    state.world.tiles[home.y + 2]?.[home.x + 1] ?? "");
  state.entities.push(roof, hearth);
  stock(state, hero, START_PACK, START_TOOLS, events);
  for (const member of householdOf(state.seed, hero)) {
    const kin = addCompanion(state, member.candidate, hero.x + 1, hero.y, "work", events);
    if (!kin) continue;
    kin.rel = { ...kin.rel, bond: Math.max(kin.rel.bond, KIN_BOND), respect: Math.max(kin.rel.respect, KIN_RESPECT) };
    kin.mood = KIN_MOOD;
    stock(state, kin, KIN_PACK, KIN_TOOLS, events);
    events.push({ type: "note", actor: kin.id, text: `${kin.name}, your ${member.kin}, shares the house.` });
  }
  return true;
}
