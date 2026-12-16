// Camp cover: burning fires, the cave, shelter, and stoking a fire with a log.
import { FIRE_LEVELS, fireLevelAt } from "../items/buildings.js";
import { FIRE_LOW, WOOD } from "../items/fire.js";
import { atSite } from "./kinds.js";

export const here = s => s.x + "," + s.y;

export const fireNear = s => (s.fires || []).some(f => f.until > s.time && Math.abs(f.x - s.x) + Math.abs(f.y - s.y) <= 1);

// Cover: a shelter he built, or the cave, which shelters whoever stands in it. The cave is placed
// by the seed, so knowing he is in it takes the world; callers without one only see built shelters.
export const caveHere = (s, world) => !!world && atSite(world, "cave", s.x, s.y);

export const sheltered = (s, world) => (s.shelters || []).includes(here(s)) || caveHere(s, world);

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
