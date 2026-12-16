// A new game: the starting state every other system reads and mutates.
// Shared fields live on the state; personal fields live on state.actors[]
// (actors[0] is the hero, mirrored on the root by attachHero — see
// engine/actors/actor.js). `party` is an optional list of companion character
// specs who start beside the hero, capped at PARTY_CAP total.
import { PARTY_CAP, attachHero, makeActor } from "../actors/actor.js";
import { emptyDog } from "../actors/dog.js";
import { emptyPredators } from "../actors/predators.js";
import { isInt } from "../core/util.js";
import Sites from "../world/sites.js";

export function newGame(world, char, party = []) {
  const [x, y] = world.start;
  const chars = [char, ...(Array.isArray(party) ? party : [])].slice(0, PARTY_CAP);
  return attachHero({
    v: 1, time: 0, wseed: isInt(world.seed) ? world.seed : 1,
    actors: chars.map((c, i) => makeActor(c, x, y, i)),
    fires: [], shelters: [], beds: [], racks: [], drying: [], traps: [], huts: [], stores: [], firepits: [], lookouts: [], gardens: [], benches: [], sites: Sites.emptySites(), predators: emptyPredators(), signalDays: [], mirrorDay: 0, legacyGift: null, camps: [], used: {}, raft: null, dog: emptyDog(world.seed),
    milestones: [], over: false, escaped: false, cause: null
  });
}
