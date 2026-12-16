// Where the island's animals live, derived from the world (seed + tiles) so nothing
// is saved. The spot cache is module state, single-instance by construction.
import { isInt, seeded } from "../core/util.js";
import { neighbours, tile, walkable } from "./gen.js";

// ---- Animals ----
// Spots where the island's animals live. Derived from the world (seed + tiles), so nothing is saved and old saves get them too.
// One table per kind: homes (terrain it lives on), spots (how many on a full-size island), shore (only beside water),
// hunt (chance added when hunted on its tile; absent = not hunted: crabs are foraged, fish are fished), meat (portions a
// kill gives before haul and knife), hide/shell/feathers (what else a kill leaves), sign (what the status line reports
// standing there) and note (the journal's line). Deer, boar and fish come first, so their spots are exactly where they
// always were; no two animals share a tile.
export const ANIMALS = {
  deer: { homes: ["G", "H"], spots: 4, hunt: 0.2, meat: 2, hide: true, sign: "deer tracks", note: "deer on the grass and hills (hunt: meat and a hide)" },
  boar: { homes: ["F", "M"], spots: 3, hunt: 0, meat: 2, hide: true, sign: "boar tracks", note: "boar in the forest and swamp (hunt: meat and a hide, but they charge)" },
  fish: { homes: ["W"], spots: 4, shore: true, sign: "a fish shoal", note: "fish shoals in the water (fish beside one)" },
  goat: { homes: ["H", "R"], spots: 3, hunt: 0.1, meat: 2, hide: true, sign: "goat tracks", note: "goats on the hills and rocks (hunt: meat and a hide)" },
  crab: { homes: ["S"], spots: 4, shore: true, sign: "crabs scuttling", note: "crabs on the shore (forage: easy small food, turns fast)" },
  snake: { homes: ["M", "F"], spots: 3, hunt: 0.05, meat: 1, bite: { win: 0.15, lose: 0.4 }, sign: "a snake coiled", note: "snakes in the swamp and forest (hunt: meat, but it may bite)" },
  turtle: { homes: ["S"], spots: 2, shore: true, hunt: 0.25, meat: 2, shell: true, sign: "a turtle", note: "turtles on the shore (hunt: slow, meat and a shell that carries a drink)" },
  bird: { homes: ["F", "G"], spots: 4, hunt: -0.05, meat: 1, feathers: 2, sign: "a bird's nest", note: "birds nesting in the forest and grass (forage: eggs and feathers; hunt: meat and feathers)" }
};

const spotCache = new WeakMap();

export function animals(world) {
  let out = spotCache.get(world);
  if (out) return out;
  const rng = seeded((isInt(world.seed) ? world.seed : 1) * 31 + 977);
  out = [];
  for (const [kind, d] of Object.entries(ANIMALS)) {
    const taken = new Set(out.map(a => a.x + "," + a.y)), free = [];
    world.rows.forEach((row, y) => [...row].forEach((c, x) => {
      if (d.homes.includes(c) && !taken.has(x + "," + y) && (!d.shore || neighbours(world, x, y).some(([a, b]) => kind === "fish" ? walkable(world, a, b) : tile(world, a, b) === "W"))) free.push([x, y]);
    }));
    const n = Math.round(d.spots * Math.min(1, world.rows.length * world.rows[0].length / 576)); // fewer on small maps
    for (let i = 0; i < n && free.length; i++) {
      const [x, y] = free.splice(Math.floor(rng() * free.length), 1)[0];
      out.push({ x, y, kind });
    }
  }
  spotCache.set(world, out);
  return out;
}

// The animal on tile (x, y), if any; the huntable prey there (crabs are foraged and fish are fished, so neither counts);
// and whether a fish shoal is next to it.
export const animalAt = (world, x, y) => animals(world).find(a => a.x === x && a.y === y)?.kind || null;

export const gameAt = (world, x, y) => { const k = animalAt(world, x, y); return k && ANIMALS[k].hunt != null ? k : null; };

export const shoalNear = (world, x, y) => animals(world).some(a => a.kind === "fish" && Math.abs(a.x - x) + Math.abs(a.y - y) === 1);
