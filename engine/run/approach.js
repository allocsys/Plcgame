// Approach: the kind of place an act needs you to stand at, when you are not there
// yet and the act could otherwise work.
import { dogDist, dogPresent } from "../actors/dog.js";
import { dayNum } from "../core/clock.js";
import { raining } from "../core/weather.js";
import { hutHere, lookoutHere } from "../items/buildings.js";
import { WOOD } from "../items/fire.js";
import { RECIPES, raw } from "../items/food.js";
import { raftHere } from "../items/raft.js";
import { MAX_TRAPS } from "../items/traps.js";
import { canBoil, carried, waterAt } from "../items/water.js";
import { ACTS } from "./acts.js";
import { foundCamps } from "../save/legacy.js";
import { fireNear } from "../world/camp.js";
import { tile } from "../world/gen.js";
import { atSite } from "../world/kinds.js";
import { mirrorSky } from "../world/ship.js";
import Sites from "../world/sites.js";
import { atKind, findNear } from "../world/targets.js";

// The kind of place an act needs you to stand at, when you are not there yet and the act could otherwise work. null = nothing to do.
const NEEDS_AT = Object.fromEntries(Object.entries(ACTS).filter(([, a]) => a.at).map(([k, a]) => [k, a.at]));

export function approach(s, world, act, step) {
  let kind = NEEDS_AT[act];
  if (act === "forage" && step?.want?.item === "bamboo") return tile(world, s.x, s.y) === "F" ? null : "forest"; // bamboo only grows among trees
  // A named animal yield is looked for where that animal lives, not on the nearest generic ground.
  if (act === "forage" && step?.want?.item === "crab") return atKind(s, world, "crabs", s.x, s.y) ? null : "crabs";
  if (act === "forage" && ["eggs", "feathers"].includes(step?.want?.item)) return atKind(s, world, "nest", s.x, s.y) ? null : "nest";
  if (act === "hunt" && step?.want?.item === "shell") return atKind(s, world, "turtle", s.x, s.y) ? null : "turtle";
  if (kind === "drink") {
    const w = carried(s), boil = act === "boil" || step?.boil === true;
    if (!boil && w.clean) return null; // clean water in hand is drunk where he stands
    if (boil && w.dirty) return null; // carried water boils at any fire; the fire is the prep's problem
    if (w.dirty && fireNear(s) && canBoil(s)) return null; // a plain drink beside a fire boils the carried water where he stands
    if (boil && w.clean && !waterAt(s, world, s.x, s.y)) return null; // already boiled: nothing to fetch
    if (waterAt(s, world, s.x, s.y)) return null; // already at a source (a swamp underfoot counts)
    if (!boil && w.dirty && !findNear(world, s, "drink")) return null; // no source in reach: the dirty water is the last resort
  }
  if (act === "set") { // a snare wants forest or grass, a fish trap the water's edge; unnamed, whichever this tile suits
    if ((s.traps || []).length >= MAX_TRAPS) return null; // refused in place, not after a walk
    const want = step?.item === "fishtrap" ? "fishtrap" : step?.item === "snare" ? "snare" : null;
    if (want) return atKind(s, world, want, s.x, s.y) ? null : want;
    return atKind(s, world, "snare", s.x, s.y) || atKind(s, world, "fishtrap", s.x, s.y) ? null : "snare";
  }
  if (act === "search") { // a named site, or the nearest one he has found; standing on one is enough, found or not
    const want = Sites.KINDS.includes(step?.item) ? step.item : null;
    if (want) return atSite(world, want, s.x, s.y) ? null : want;
    return Sites.siteAt(world, s.x, s.y) ? null : "site";
  }
  if (act === "expand" || act === "insulate")
    return (s.shelters || []).includes(s.x + "," + s.y) ? null : (s.shelters || []).length ? "shelter" : null;
  if (act === "hut") return atKind(s, world, "upgradable", s.x, s.y) || hutHere(s) ? null : findNear(world, s, "upgradable") ? "upgradable" : null;
  if (act === "stash") return atKind(s, world, "storageroom", s.x, s.y) ? null : findNear(world, s, "storageroom") ? "storageroom" : "storage";
  if (act === "retrieve") return atKind(s, world, "storagefull", s.x, s.y) ? null : findNear(world, s, "storagefull") ? "storagefull" : "storage";
  if (act === "plant") return atKind(s, world, "gardenempty", s.x, s.y) ? null : findNear(world, s, "gardenempty") ? "gardenempty" : "garden";
  if (act === "harvest") return atKind(s, world, "gardenripe", s.x, s.y) ? null : findNear(world, s, "gardenripe") ? "gardenripe" : "garden";
  if (act === "raft" && s.raft) return raftHere(s) ? null : "raft"; // mending (or refusing) happens at the raft, not any shore
  if (act === "enlarge") return s.raft && !raftHere(s) ? "raft" : null;
  if (act === "feed" || act === "stay" || (act === "treat" && step?.item === "dog"))
    return dogPresent(s) && dogDist(s) > 1 ? "dog" : null; // walk to the dog first; an unseen or gone dog is refused in place
  if (act === "cook" && (RECIPES[step?.item] ? RECIPES[step.item].fire : raw(s) > 0)) kind = "fire";
  if (act === "signal" && s.inv.wood >= WOOD.signal && !s.signalDays.includes(dayNum(s.time)) && !raining(s)) kind = "rocks";
  if (act === "flash") return !s.inv.mirror || !mirrorSky(s) || s.mirrorDay === dayNum(s.time) || s.signalDays.includes(dayNum(s.time)) ? null // refused in place, not after a walk
    : lookoutHere(s) || atKind(s, world, "rocks", s.x, s.y) ? null : "rocks"; // high ground: the rocks, or his own platform
  if (act === "respects") return atKind(s, world, "remains", s.x, s.y) ? null : foundCamps(s).some(c => c.respectsDay !== dayNum(s.time)) ? "remains" : null;
  return kind && !atKind(s, world, kind, s.x, s.y) ? kind : null;
}
