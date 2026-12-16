// A new game: the starting state every other system reads and mutates.
// Shared fields live on the state; personal fields live on state.actors[]
// (actors[0] is the hero, mirrored on the root by attachHero — see
// engine/actors/actor.js). `party` is an optional list of companion character
// specs who start beside the hero, capped at PARTY_CAP total; each starts
// with a relation toward the hero from traits/background (actors/bond.js).
// Conduct, rationing policy and a waiting newcomer are shared party fields
// (actors/conduct.js, actors/gen.js), additive with defaults in cleanState.
import { PARTY_CAP, attachHero, makeActor } from "../actors/actor.js";
import { startRel } from "../actors/bond.js";
import { cleanConduct } from "../actors/conduct.js";
import { emptyDog } from "../actors/dog.js";
import { emptyPredators } from "../actors/predators.js";
import { isInt } from "../core/util.js";
import Sites from "../world/sites.js";

export function newGame(world, char, party = []) {
  const [x, y] = world.start;
  const chars = [char, ...(Array.isArray(party) ? party : [])].slice(0, PARTY_CAP);
  const actors = chars.map((c, i) => makeActor(c, x, y, i));
  for (const a of actors.slice(1)) a.rel = startRel(a.char, actors[0].char);
  return attachHero({
    v: 1, time: 0, wseed: isInt(world.seed) ? world.seed : 1,
    actors,
    conduct: cleanConduct(null), ration: "equal", newcomer: null,
    fires: [], shelters: [], beds: [], racks: [], drying: [], traps: [], huts: [], stores: [], firepits: [], lookouts: [], gardens: [], benches: [], sites: Sites.emptySites(), predators: emptyPredators(), signalDays: [], mirrorDay: 0, legacyGift: null, camps: [], used: {}, raft: null, dog: emptyDog(world.seed),
    milestones: [], over: false, escaped: false, cause: null
  });
}
