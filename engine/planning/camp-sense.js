// Camp sense (plan.md M7): the planner knows what the camp already has and
// where it is, for hero and companions alike. No second fire while one burns
// near camp (walk to it, stoke it), no duplicate shelter/rack/bench/storage/
// firepit within camp range unless the first is gone, full or too far to serve
// the need, and upgrading (firepit -> hearth -> fireplace, shelter -> hut) is
// preferred over building anew nearby. New buildings are sited as a camp:
// near the fire/shelter cluster, on fitting ground, with working room. How
// well that is done scales with intelligence, experience and a saved
// per-actor campSense that mistakes raise, so even a dull actor stops
// repeating a wasted duplicate or a badly sited building after paying for it
// once or twice. Pure logic over plain state; no DOM, no rolls.
import Ch from "../character/character.js";
import { clamp } from "../core/util.js";
import { BUILDINGS, FIRE_LEVELS, STORE_CAP, TENT_EXPAND, canPayBuild, fireLevelAt, storedCount, tentCapAt } from "../items/buildings.js";
import { FIRE_LOW } from "../items/fire.js";
import { tile, walkable } from "../world/gen.js";

export const CAMP_RANGE = 8; // a structure this close (Manhattan) is "the camp's"
export const FIRE_RANGE = CAMP_RANGE; // a burning fire this close is the camp fire, not a reason for another
export const BUILD_ACTS_CAMP = ["fire", "shelter", "bed", "rack", "storage", "firepit", "hearth", "hut", "expand", "insulate", "bench", "garden", "lookout"];
const dist = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);
const pair = p => Array.isArray(p) ? p : String(p).split(",").map(Number);

// Where the camp is: the burning fire nearest the actor, else a firepit,
// else a shelter/hut, else the densest cluster of structures, else null
// (no camp yet — where the actor stands becomes it).
export function campCentre(s, actor) {
  const ax = actor?.x ?? s.x, ay = actor?.y ?? s.y;
  const fires = (s.fires || []).filter(f => f.until > s.time);
  const near = list => list.map(p => { const [x, y] = pair(p); return { x, y, d: dist(ax, ay, x, y) }; })
    .sort((a, b) => a.d - b.d || a.x - b.x || a.y - b.y)[0] || null;
  return near(fires.map(f => [f.x, f.y])) || near(s.firepits || []) || near(s.huts || [])
    || near(s.shelters || []) || near(s.benches || []) || near(s.racks || []) || null;
}

// Every standing structure of a kind, as [{ x, y, d, level?, full? }].
export function structuresOf(s, kind, actor) {
  const ax = actor?.x ?? s.x, ay = actor?.y ?? s.y;
  const rows = list => (list || []).map(p => { const [x, y] = pair(p); return { x, y, d: dist(ax, ay, x, y) }; })
    .sort((a, b) => a.d - b.d || a.x - b.x || a.y - b.y);
  switch (kind) {
    case "fire": return (s.fires || []).filter(f => f.until > s.time && !f.signal)
      .map(f => ({ x: f.x, y: f.y, d: dist(ax, ay, f.x, f.y), until: f.until })).sort((a, b) => a.d - b.d);
    case "shelter": return rows(s.shelters).map(r => ({ ...r, hut: (s.huts || []).includes(r.x + "," + r.y) }));
    case "bed": return rows(s.beds);
    case "rack": return rows(s.racks).map(r => ({ ...r,
      full: (s.drying || []).filter(d => d.x === r.x && d.y === r.y).length >= 4 }));
    case "storage": return (s.stores || []).map(t => ({ x: t.x, y: t.y, d: dist(ax, ay, t.x, t.y),
      full: storedCount(t) >= STORE_CAP })).sort((a, b) => a.d - b.d);
    case "firepit": return rows(s.firepits).map(r => ({ ...r, level: fireLevelAt(s, r.x, r.y) }));
    case "bench": return rows(s.benches);
    case "garden": return (s.gardens || []).map(t => ({ x: t.x, y: t.y, d: dist(ax, ay, t.x, t.y) })).sort((a, b) => a.d - b.d);
    case "lookout": return rows(s.lookouts);
    default: return [];
  }
}

// How good this actor is at laying out a camp, 0..1: intelligence, building
// experience and learned campSense. A sharp seasoned actor is near 1 (tight
// camp from the start); a dull green one near 0 (builds where they stand).
export function campQuality(actor) {
  const int = actor?.char?.int ?? 3;
  const building = Ch.levelOf(actor?.xp?.building);
  const sense = clamp(Number.isFinite(actor?.campSense) ? actor.campSense : 0, 0, 100);
  return clamp(0.12 + (int - 1) * 0.13 + Math.min(building, 5) * 0.05 + sense / 140, 0, 1);
}
// How far from the camp cluster a new building may sit before this actor
// walks to a better tile instead: sharp 2, dull/green 8 (where they stand).
export const campReach = actor => Math.round(8 - 6 * campQuality(actor));

// A mistake teaches: raise the actor's saved campSense, faster for a sharp
// mind, slower for a dull one — but one wasted duplicate teaches anyone
// enough to stop (the duplicate rule itself is absolute, below).
// kind: "duplicate" | "siting" | "trek". Returns the lesson line or null.
const LESSON = { duplicate: 22, siting: 14, trek: 9 };
export function learnCamp(actor, kind) {
  if (!actor || !LESSON[kind]) return null;
  const int = actor.char?.int ?? 3;
  const before = clamp(Number.isFinite(actor.campSense) ? actor.campSense : 0, 0, 100);
  actor.campSense = clamp(Math.round((before + LESSON[kind] * (0.65 + int * 0.14)) * 10) / 10, 0, 100);
  return {
    duplicate: "No sense in two of those — the camp already has one.",
    siting: "Lesson learned: build where the camp is, not where you happen to stand.",
    trek: "Lesson learned: scattered stations mean long treks between them."
  }[kind];
}
export const cleanCampSense = v => Number.isFinite(v) ? clamp(Math.round(v * 10) / 10, 0, 100) : 0;

// Is building `act` here a wasted duplicate? Returns a redirect
// { act, x, y, why, upgrade? } — walk to / stoke / upgrade what stands —
// or null when building anew is right (none near, gone, full, too far).
// The fire rule holds at any intelligence: a burning fire within
// FIRE_RANGE is walked to or stoked, never doubled.
export function campDuplicate(s, actor, act) {
  const inv = actor?.inv || s.inv || {};
  if (act === "fire") {
    const f = structuresOf(s, "fire", actor)[0];
    if (!f || f.d > FIRE_RANGE) return null;
    // Low means the same here as in the planner (#179): FIRE_LOW ticks
    // left once the walk to the fire is paid for, not a flat threshold.
    const low = f.until - s.time <= FIRE_LOW + f.d;
    return { act: low && inv.wood >= 1 ? "stoke" : "goto", x: f.x, y: f.y,
      why: "No sense in two fires — the camp fire is still burning, so " +
        (low && inv.wood >= 1 ? "you feed that one instead." : "you go to that one instead.") };
  }
  if (act === "hearth") { // upgrading is the point; only a maxed fireplace redirects
    const p = structuresOf(s, "firepit", actor)[0];
    return p && p.d <= CAMP_RANGE && p.level >= 3
      ? { act: "goto", x: p.x, y: p.y, why: "The stone fireplace is already as good as fire gets." } : null;
  }
  if (act === "hut") return null; // a hut is itself the upgrade
  const kind = act, near = structuresOf(s, kind, actor).filter(r => r.d <= CAMP_RANGE);
  if (!near.length) return null;
  if (kind === "storage" && near.every(r => r.full)) return null; // full: a second pit earns its place
  if (kind === "rack" && near.every(r => r.full)) return null;
  const r = near.find(x => !x.full) || near[0];
  const partySize = (s.actors || []).filter(a => a && a.hp > 0 && !a.fate).length || 1;
  if (kind === "shelter" && partySize > tentCapAt(s, r.x, r.y) && canPayBuild(inv, TENT_EXPAND[tentCapAt(s, r.x, r.y) + 1]))
    return { act: "expand", x: r.x, y: r.y, upgrade: true,
      why: "No sense in a second shelter — you add a wing to the camp tent so it sleeps " + (tentCapAt(s, r.x, r.y) + 1) + " instead." };
  if (kind === "shelter" && !r.hut && canPayBuild(inv, BUILDINGS.hut.make))
    return { act: "hut", x: r.x, y: r.y, upgrade: true,
      why: "No sense in a second shelter — you upgrade the camp shelter to a hut instead." };
  if (kind === "firepit" && r.level >= 1 && r.level < 3) {
    const cost = FIRE_LEVELS[r.level + 1].make;
    if (canPayBuild(inv, cost))
      return { act: "hearth", x: r.x, y: r.y, upgrade: true,
        why: "No sense in a second firepit — you upgrade the camp " + FIRE_LEVELS[r.level].name +
          " to a " + FIRE_LEVELS[r.level + 1].name + " instead." };
  }
  const names = { shelter: "shelter", bed: "bed", rack: "drying rack", storage: "storage pit",
    firepit: "firepit", bench: "workbench", garden: "garden plot", lookout: "lookout" };
  return { act: "goto", x: r.x, y: r.y,
    why: "No sense in two " + (names[kind] || kind) + "s — the camp already has one, so you go to it instead." };
}

// Ground a building act may stand on (null = anywhere walkable but water).
const GROUND = { storage: BUILDINGS.storage.ground, firepit: BUILDINGS.firepit.ground,
  lookout: BUILDINGS.lookout.ground, garden: BUILDINGS.garden.ground, bench: BUILDINGS.bench.ground,
  rack: ["G", "F", "S", "H"], shelter: ["G", "F", "S", "H", "R"], bed: ["G", "F", "S", "H"],
  fire: ["G", "F", "S", "H", "R", "M"] };
// Working room: what a station wants beside it. bench near fire + storage,
// rack near fire (smoking), garden in the open, lookout high, storage and
// firepit by the shelter, shelter by the fire.
function sitingScore(s, world, act, x, y, centre) {
  let score = -dist(x, y, centre.x, centre.y) * 2;
  const nearKind = kind => Math.min(12, structuresOf(s, kind, { x, y })[0]?.d ?? 12);
  const code = tile(world, x, y);
  if (act === "bench") score -= nearKind("fire") * 1.5 + nearKind("storage");
  if (act === "rack") score -= nearKind("fire") * 2;
  if (act === "garden") score += code === "G" ? 6 : code === "H" ? 3 : 0; // open ground
  if (act === "lookout") score += code === "H" ? 8 : code === "R" ? 6 : 0; // high ground
  if (act === "storage" || act === "firepit") score -= nearKind("shelter") * 1.5;
  if (act === "shelter" || act === "bed") score -= nearKind("fire") * 1.5;
  if (act === "fire") score -= nearKind("shelter") * 1.5 + nearKind("firepit") * 3;
  // Working room: a tile already crowded with structures is worse.
  const crowded = ["shelter", "rack", "bench", "storage", "firepit", "garden", "lookout"]
    .reduce((n, k) => n + structuresOf(s, k, { x, y }).filter(r => r.d === 0).length, 0);
  return score - crowded * 4;
}

// Where this actor would site a new `act` building: the best fitting tile
// within their camp reach of the cluster (sharp = tight, dull = wherever,
// which in practice is where they stand). Returns { x, y, d, score } where
// d is the distance from the camp centre. Deterministic tie-breaks.
export function campPlacement(s, world, actor, act) {
  if (!world) return { x: actor.x, y: actor.y, d: 0, score: 0 };
  const centre = campCentre(s, actor) || { x: actor.x, y: actor.y };
  const reach = campReach(actor), ground = GROUND[act];
  let best = null;
  for (let y = Math.max(0, centre.y - reach); y <= Math.min(world.rows.length - 1, centre.y + reach); y++)
    for (let x = Math.max(0, centre.x - reach); x <= Math.min(world.rows[0].length - 1, centre.x + reach); x++) {
      if (!walkable(world, x, y) || (ground && !ground.includes(tile(world, x, y)))) continue;
      const d = dist(x, y, centre.x, centre.y);
      if (d > reach) continue;
      const score = sitingScore(s, world, act, x, y, centre)
        - dist(x, y, actor.x, actor.y) * (5 - 4 * campQuality(actor)); // dull/green: where they stand wins; sharp: the cluster wins
      if (!best || score > best.score || (score === best.score && (d < best.d || (d === best.d && (x < best.x || (x === best.x && y < best.y))))))
        best = { x, y, d, score };
    }
  return best || { x: actor.x, y: actor.y, d: dist(actor.x, actor.y, centre.x, centre.y), score: -99 };
}

// Should the planner walk this actor to a better tile before building, or
// build where they stand? Only when they stand further from camp than
// their reach allows and a fitting tile inside it exists. Returns the
// placement or null. A badly sited build that goes ahead anyway (dull,
// green) teaches siting afterwards — see noteSiting.
export function placementWalk(s, world, actor, act) {
  const centre = campCentre(s, actor);
  if (!centre || !world) return null;
  // Never site a second one into the camp: if the camp already has this
  // kind, the duplicate rule (near) or building where they stand (far, a
  // new camp) decides — placement does not walk them back to double it.
  const kind = act === "hearth" ? "firepit" : ["hut", "expand", "insulate"].includes(act) ? "shelter" : act;
  if (structuresOf(s, kind, { x: centre.x, y: centre.y }).some(r => r.d <= CAMP_RANGE)) return null;
  if (dist(actor.x, actor.y, centre.x, centre.y) <= campReach(actor)) return null;
  const p = campPlacement(s, world, actor, act);
  return p && (p.x !== actor.x || p.y !== actor.y) ? p : null;
}

// After a building goes up: if it sits far from the camp cluster, that was
// the mistake — campSense rises and the lesson is named. Returns line|null.
export function noteSiting(s, actor, act) {
  const centre = campCentre(s, actor);
  if (!centre) return null;
  const d = dist(actor.x, actor.y, centre.x, centre.y);
  // The new building may itself be the centre now; judge against the rest.
  if (d <= 3) return null;
  return learnCamp(actor, "siting");
}
// A long trek between scattered stations teaches the same lesson.
export function noteTrek(actor, steps) {
  return steps >= 10 ? learnCamp(actor, "trek") : null;
}
export const isBuildAct = act => BUILD_ACTS_CAMP.includes(act);
