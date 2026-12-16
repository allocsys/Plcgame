// Targets by kind: the nearest tile that fits a named kind of place, home cover,
// distances for the planner, and what a lookout climb spots.
import { dogOf, dogPresent } from "../actors/dog.js";
import { raining } from "../core/weather.js";
import { STORE_CAP, gardenRipe, storedCount } from "../items/buildings.js";
import { foundCamps } from "../save/legacy.js";
import { animalAt, animals, gameAt } from "./animals.js";
import { spent } from "./depletion.js";
import { MAX_PATH, inside, nearTile, neighbours, tile, walkable } from "./gen.js";
import { KIND_TEXT, atSite, seenSite, siteState } from "./kinds.js";
import Sites from "./sites.js";

// Does tile (x, y) meet the kind, for state s?
export function atKind(s, w, kind, x, y) {
  const c = tile(w, x, y);
  switch (kind) {
    case "water": return walkable(w, x, y) && nearTile(w, x, y, "W");
    case "forest": return c === "F" && !spent(s, "chop", x, y);
    case "fishing": return walkable(w, x, y) && nearTile(w, x, y, "W") && !spent(s, "fish", x, y);
    case "rocks": return c === "R";
    case "sand": return c === "S";
    case "grass": return c === "G";
    case "swamp": return c === "M";
    case "hills": return c === "H";
    case "forage": return (c === "G" || c === "F" || c === "M" || c === "H" || animalAt(w, x, y) === "crab") && !spent(s, "forage", x, y); // crabs are foraged off the shore
    case "crabs": return animalAt(w, x, y) === "crab" && !spent(s, "forage", x, y);
    case "nest": return animalAt(w, x, y) === "bird" && !spent(s, "forage", x, y);
    case "turtle": return animalAt(w, x, y) === "turtle" && !spent(s, "hunt", x, y);
    case "drink": return walkable(w, x, y) && (raining(s) || nearTile(w, x, y, "W") || (seenSite(s, "spring") && atSite(w, "spring", x, y))); // clean-ish water: the shore, the spring once found, or anywhere in the rain (swamps are only drunk from underfoot)
    case "game": return (c === "F" || (walkable(w, x, y) && !!gameAt(w, x, y))) && !spent(s, "hunt", x, y);
    case "stones": return (c === "R" || c === "H" || (seenSite(s, "cave") && atSite(w, "cave", x, y))) && !spent(s, "gather", x, y); // the cave floor is littered with loose stones
    case "fire": return (s.fires || []).some(f => f.until > s.time && Math.abs(f.x - x) + Math.abs(f.y - y) <= 1);
    case "shelter": return (s.shelters || []).includes(x + "," + y) || (seenSite(s, "cave") && atSite(w, "cave", x, y)); // a found cave is cover he already owns
    case "bed": return (s.beds || []).includes(x + "," + y);
    case "remains": return foundCamps(s).some(c => c.x === x && c.y === y);
    case "rack": return (s.racks || []).some(([a, b]) => a === x && b === y);
    case "hut": return (s.huts || []).includes(x + "," + y);
    case "storage": return (s.stores || []).some(t => t.x === x && t.y === y);
    case "firepit": return (s.firepits || []).some(([a, b]) => a === x && b === y);
    case "lookout": return (s.lookouts || []).some(([a, b]) => a === x && b === y);
    case "garden": return (s.gardens || []).some(t => t.x === x && t.y === y);
    case "bench": return (s.benches || []).some(([a, b]) => a === x && b === y);
    case "shore": return c === "S" && nearTile(w, x, y, "W"); // sand beside the water: seawater to boil, a raft to launch
    case "raft": return !!s.raft && s.raft.x === x && s.raft.y === y;
    case "dog": { const d = dogOf(s); return dogPresent(s) && d.x === x && d.y === y; }
    case "clay": return (c === "M" || (c === "S" && nearTile(w, x, y, "W"))) && !spent(s, "dig", x, y); // clay in the swamp mud and the wet shore sand
    case "upgradable": return (s.shelters || []).includes(x + "," + y) && !(s.huts || []).includes(x + "," + y);
    case "storageroom": { const t = (s.stores || []).find(t => t.x === x && t.y === y); return !!t && storedCount(t) < STORE_CAP; }
    case "storagefull": { const t = (s.stores || []).find(t => t.x === x && t.y === y); return !!t && storedCount(t) > 0; }
    case "gardenempty": { const t = (s.gardens || []).find(t => t.x === x && t.y === y); return !!t && t.planted == null; }
    case "gardenripe": { const t = (s.gardens || []).find(t => t.x === x && t.y === y); return !!t && gardenRipe(s, t); }
    case "trap": return (s.traps || []).some(t => t.x === x && t.y === y);
    case "wreck": case "cave": case "spring": return seenSite(s, kind) && atSite(w, kind, x, y);
    case "site": return Sites.KINDS.some(k => seenSite(s, k) && atSite(w, k, x, y)); // any found site, for a plain "search"
    // Where a trap can be set: a snare on forest or grass with game still about, a fish trap beside water that is not fished out, one trap to a tile.
    case "snare": return (c === "F" || c === "G") && !spent(s, "hunt", x, y) && !(s.traps || []).some(t => t.x === x && t.y === y);
    case "fishtrap": return walkable(w, x, y) && nearTile(w, x, y, "W") && !spent(s, "fish", x, y) && !(s.traps || []).some(t => t.x === x && t.y === y);
    default: return false;
  }
}

// Nearest walkable tile that passes test(x, y) (breadth first, within `limit` steps). [x, y] (the player's own tile counts) or null.
export function findWhere(w, s, test, limit = MAX_PATH) {
  if (!inside(w, s.x, s.y)) return null;
  const wd = w.rows[0].length, key = (x, y) => y * wd + x, seen = new Set([key(s.x, s.y)]);
  let frontier = [[s.x, s.y]];
  for (let d = 0; d <= limit && frontier.length; d++) {
    for (const [x, y] of frontier) if (test(x, y)) return [x, y];
    const next = [];
    for (const [x, y] of frontier) for (const [a, b] of neighbours(w, x, y)) {
      const k = key(a, b);
      if (seen.has(k) || !walkable(w, a, b)) continue;
      seen.add(k); next.push([a, b]);
    }
    frontier = next;
  }
  return null;
}

// Nearest walkable tile that meets the kind. [x, y] (the player's own tile counts) or null.
export const findNear = (w, s, kind, limit = MAX_PATH) => KIND_TEXT[kind] ? findWhere(w, s, (x, y) => atKind(s, w, kind, x, y), limit) : null;

// Cover you already own is used, not rebuilt: a shelter (or a bed) within HOME_RANGE steps is walked back to instead of making another.
// ok(x, y) narrows it (a shelter that also has water next to it, say). [x, y] or null.
export const HOME_RANGE = 12;

export const homeShelter = (s, w, ok) => findWhere(w, s, (x, y) => atKind(s, w, "hut", x, y) && (!ok || ok(x, y)), HOME_RANGE) || findWhere(w, s, (x, y) => atKind(s, w, "shelter", x, y) && (!ok || ok(x, y)), HOME_RANGE); // a hut is home first

export const homeBed = (s, w) => findNear(w, s, "bed", HOME_RANGE);

// Climbing the lookout: places within three tiles are spotted (seen, not looted), animal sign within
// two is read, and tomorrow's sky is judged from up high. Returns { found: [site kinds], sign: [kinds] }.
export function scanLookout(s, world) {
  const found = [];
  for (const p of Sites.sites(world)) {
    if (seenSite(s, p.kind) || Math.abs(p.x - s.x) + Math.abs(p.y - s.y) > 3) continue;
    s.sites = { ...Sites.cleanSites(s.sites), [p.kind]: { ...siteState(s, p.kind), seen: true } };
    found.push(p.kind);
  }
  const sign = [...new Set(animals(world).filter(a => Math.abs(a.x - s.x) + Math.abs(a.y - s.y) <= 2).map(a => a.kind))];
  return { found, sign };
}

// ---- Prerequisites ----
// What has to happen before `act` can work: the next { act, why } to do first, or null when nothing is missing (or nothing can be done
// about it). Called again after every step, so a failed catch or a burnt-out fire is simply planned for again.
export const nearKind = (s, w, kind) => !!findNear(w, s, kind);

// Steps to the nearest tile of a kind (or to x, y), breadth first within MAX_PATH; null when out of reach. The planner's trip length.
export function findDist(w, s, kind, x, y) {
  if (!inside(w, s.x, s.y)) return null;
  const wd = w.rows[0].length, key = (a, b) => b * wd + a, seen = new Set([key(s.x, s.y)]);
  let frontier = [[s.x, s.y]];
  for (let d = 0; d <= MAX_PATH && frontier.length; d++) {
    for (const [a, b] of frontier) if (kind ? atKind(s, w, kind, a, b) : a === x && b === y) return d;
    const next = [];
    for (const [a, b] of frontier) for (const [c, e] of neighbours(w, a, b)) {
      const k = key(c, e);
      if (seen.has(k) || !walkable(w, c, e)) continue;
      seen.add(k); next.push([c, e]);
    }
    frontier = next;
  }
  return null;
}
