// Camp cover: burning fires, the cave, shelter, and stoking a fire with a log.
import { FIRE_LEVELS, fireLevelAt, hutHere, tentCapAt, tentInsAt } from "../items/buildings.js";
import { FIRE_LOW, WOOD } from "../items/fire.js";
import { atSite } from "./kinds.js";

export const here = s => s.x + "," + s.y;

export const fireNear = s => (s.fires || []).some(f => f.until > s.time && Math.abs(f.x - s.x) + Math.abs(f.y - s.y) <= 1);

// Cover: a shelter he built, or the cave, which shelters whoever stands in it. The cave is placed
// by the seed, so knowing he is in it takes the world; callers without one only see built shelters.
export const caveHere = (s, world) => !!world && atSite(world, "cave", s.x, s.y);

// Capacity is real: a shelter sleeps tentCapAt people. When more of the
// party stand on the tile than it sleeps, cover goes in fixed actor order
// (hero first, then companions as recruited) and the rest sleep rough
// beside it. The cave has no capacity. s may be the root state (hero) or
// an actorView (companion, id resolves to that actor).
const coverRank = s => {
  const actors = Array.isArray(s?.actors) && s.actors.length ? s.actors : [s];
  const selfId = s?.id ?? actors[0]?.id;
  const hereActors = actors.filter(a => a && a.hp > 0 && !a.fate && a.x === s.x && a.y === s.y);
  const i = hereActors.findIndex(a => a.id === selfId);
  return i < 0 ? 0 : i;
};
export const shelterFull = s => (s.shelters || []).includes(here(s)) && coverRank(s) >= tentCapAt(s, s.x, s.y);
export const sheltered = (s, world) => caveHere(s, world)
  || ((s.shelters || []).includes(here(s)) && coverRank(s) < tentCapAt(s, s.x, s.y));
// Hut benefits (warmth, rest, predators) only reach sleepers inside the
// capacity; hutHere stays the structural check for building on the tile.
export const hutCover = s => hutHere(s) && sheltered(s);
// Share of the cold that still gets in under cover: shelter 40%, hut 20%,
// each insulation step keeps a quarter, then 45%, more of it out (shelter
// 30%/22%, hut 15%/11%). Fire and clothes still do the rest.
export const coverKeeps = (s, world) => {
  if (caveHere(s, world)) return 0.4;
  const base = hutHere(s) ? 0.2 : 0.4;
  return base * [1, 0.75, 0.55][tentInsAt(s, s.x, s.y)];
};
// Share of wet-clothes chill that still bites under cover.
export const wetChillShare = (s, world) => !sheltered(s, world) ? 1
  : (hutCover(s) ? [0.25, 0.2, 0.15] : [0.5, 0.4, 0.3])[caveHere(s, world) ? 0 : tentInsAt(s, s.x, s.y)];

// Put one wood on the burning fire next to you that has the least left. Returns that fire, or null (no fire, no wood, or it burns well enough).
// low = only a fire with FIRE_LOW ticks or fewer left (the automatic top-up); without it any fire with fewer than FIRE_TICKS - 5 left takes wood.
export function stokeFire(s, low) {
  if ((s.inv?.wood || 0) < WOOD.stoke) return null;
  const capOf = f => FIRE_LEVELS[fireLevelAt(s, f.x, f.y)].ticks;
  const burning = (s.fires || []).filter(f => f.until > s.time && Math.abs(f.x - s.x) + Math.abs(f.y - s.y) <= 1 && f.until - s.time < (low ? FIRE_LOW + 1 : capOf(f) - 5)); // not worth a log when it would mostly spill over the cap
  const f = burning.sort((a, b) => a.until - b.until)[0];
  if (!f) return null;
  s.inv.wood -= WOOD.stoke;
  f.until = s.time + Math.min(capOf(f), f.until - s.time + FIRE_LEVELS[fireLevelAt(s, f.x, f.y)].stoke);
  return f;
}
