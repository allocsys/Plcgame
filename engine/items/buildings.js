// Buildings (expansion E): one table drives recipes, caps, ground and craft text,
// plus fireplace levels and where each building stands.
import { SEASONS, seasonOf } from "../core/clock.js";
import { clamp, isInt } from "../core/util.js";

// ---- Buildings (expansion E) ----
// One table drives recipes, caps, ground and craft text. A hut is an upgraded shelter (its tile stays in
// shelters, and also in huts); the rest stand on a tile like a rack. Saved additively (huts, stores,
// firepits, lookouts, gardens), so an old save simply has none. All numbers are starting values.
export const BUILDINGS = {
  hut: { name: "hut", icon: "home", make: { wood: 6, leaves: 4, hides: 1 }, max: 6, ground: null, info: "upgrade a shelter: warmer, better rest, predators and weather kept further out" },
  storage: { name: "storage pit", icon: "chest", make: { wood: 4, stones: 2 }, max: 2, ground: ["G", "F", "S", "H"], info: "store up to 12 portions of food; it ages at half rate in the pit" },
  firepit: { name: "stone firepit", icon: "firepit", make: { stones: 4 }, max: 3, ground: ["G", "F", "S", "H"], info: "fires lit in it burn half again as long, shrug off wind and rain, light in a storm; upgrade it to a clay hearth, then a stone fireplace" },
  lookout: { name: "lookout platform", icon: "lookout", make: { wood: 8, leaves: 2 }, max: 2, ground: ["G", "F", "S", "H", "R"], info: "from it places are spotted further off, the forecast is surer and predators are seen sooner" },
  garden: { name: "garden plot", icon: "garden", make: { wood: 3, leaves: 3 }, max: 3, ground: ["G", "F", "H"], info: "plant 2 berries, harvest about 5 after about three days; rain and summer hurry growth, cold, storm and winter slow it" },
  bench: { name: "workbench", icon: "bench", make: { wood: 4, stones: 2 }, max: 2, ground: ["G", "F", "S", "H"], info: "advanced tools and arrows are made and mended standing at it" }
};

// Fireplace levels: 0 a bare campfire, 1 the stone firepit, 2 a clay hearth, 3 a stone fireplace
// with a chimney. Each level burns longer on the same wood, shrugs off more of the weather's
// fire-drain (wind and rain), and a stoked log lasts longer. make = the upgrade cost from the
// level below. A firepit entry is [x, y] at level 1, [x, y, level] above it (old saves read as 1).
export const FIRE_LEVELS = [
  { name: "campfire", ticks: 20, drainShare: 1, stoke: 10 },
  { name: "stone firepit", ticks: 30, drainShare: 0.5, stoke: 12 },
  { name: "clay hearth", ticks: 45, drainShare: 0.25, stoke: 15, make: { clay: 4, bricks: 2 } },
  { name: "stone fireplace", ticks: 65, drainShare: 0, stoke: 20, make: { bricks: 4, stones: 4, planks: 2 } }
];

export const fireLevelAt = (s, x, y) => { const p = (s.firepits || []).find(([a, b]) => a === x && b === y); return p ? clamp(isInt(p[2]) ? p[2] : 1, 1, 3) : 0; };

// Worked materials pay a building's shares: planks stand in for wood, clay bricks for stones, rope lashes
// where leaves would bind, each spent first.
export const buildHave = (inv, m) => (inv[m] || 0) + (m === "wood" ? inv.planks || 0 : m === "stones" ? inv.bricks || 0 : m === "leaves" ? inv.rope || 0 : 0);

export const canPayBuild = (inv, recipe) => Object.entries(recipe).every(([m, n]) => buildHave(inv, m) >= n);

export function payBuild(inv, recipe) {
  for (const [m, n] of Object.entries(recipe)) {
    let left = n;
    if (m === "wood" || m === "stones" || m === "leaves") { const sub = m === "wood" ? "planks" : m === "stones" ? "bricks" : "rope", take = Math.min(left, inv[sub] || 0); inv[sub] -= take; left -= take; }
    inv[m] -= left;
  }
}

export const STORE_CAP = 12, STORE_RATE = 0.5; // portions a pit holds; stored food ages at this share of the pack rate

export const GROW_TICKS = 72, GARDEN_YIELD = 5, PLANT_BERRIES = 2, OVERRIPE = 96; // plant to ripe, berries back, ticks ripe before the crop rots

export const hutHere = s => (s.huts || []).includes(s.x + "," + s.y);

export const storeAt = (s, x, y) => (s.stores || []).find(t => t.x === x && t.y === y) || null;

export const firepitAt = (s, x, y) => (s.firepits || []).some(([a, b]) => a === x && b === y);

export const lookoutAt = (s, x, y) => (s.lookouts || []).some(([a, b]) => a === x && b === y);

export const lookoutHere = s => lookoutAt(s, s.x, s.y);

export const gardenAt = (s, x, y) => (s.gardens || []).find(t => t.x === x && t.y === y) || null;

export const storedCount = t => Object.values(t?.food || {}).reduce((n, list) => n + list.reduce((m, b) => m + b[0], 0), 0);

export const storedFood = s => (s.stores || []).reduce((n, t) => n + storedCount(t), 0);

export const gardenRipe = (s, t) => !!t && t.planted != null && s.time >= t.done;

export const gardenYield = s => Math.max(1, Math.round(GARDEN_YIELD * SEASONS[seasonOf(s)].yield)); // a summer crop gives more, a winter one less

export const benchAt = (s, x, y) => (s.benches || []).some(([a, b]) => a === x && b === y);

export const benchHere = s => benchAt(s, s.x, s.y);
