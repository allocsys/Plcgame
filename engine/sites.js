// Exploration sites: one wreck, one cave and one spring on every island, placed from the world seed
// like the animals in survival.js, so nothing about where they are is ever saved (only seen/looted,
// in the state). The wreck washes up on the shore, the cave opens in high or rocky ground, the
// spring rises inland where the water runs clean. All three sit away from where he wakes, and apart
// from each other, so finding one is a walk worth taking. No DOM, no network.
(function () {
  "use strict";
  const isInt = Number.isInteger;
  // The same small seeded generator as survival.js, kept local so this file stands alone.
  function seeded(seed) {
    let a = (isInt(seed) ? seed : 1) >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // What each site is called, what finding it says, and the lead it leaves in the story memory.
  // hurt: the chance searching it injures him (the cave in the dark, the wreck in a storm);
  // survival.js applies the weather and fire rules around these numbers.
  const SITES = {
    wreck: { name: "wreck", title: "the wreck", hurt: 0.15, hurtStorm: 0.35,
      found: "Half-buried in the sand, the ribs of a wrecked boat stick out of the shore. Whatever the sea left in her is still there to search.",
      lead: "Found a wrecked boat on the shore; it can be searched for what the sea left in it." },
    cave: { name: "cave", title: "the cave", hurt: 0.2,
      found: "A cave mouth opens in the rock, dry and dark inside. It would shelter you from the weather, and loose stones litter the floor.",
      lead: "Found a cave: natural shelter, with loose stones to gather; searching it in the dark is risky without a fire." },
    spring: { name: "spring", title: "the spring", hurt: 0,
      found: "Water bubbles up clear and cold between the stones: a spring. It runs clean, and it never runs dry.",
      lead: "Found a spring of clean water that never runs dry; drinking and filling there is safe." }
  };
  const KINDS = Object.keys(SITES);
  // Ground each site prefers, best first. The wreck wants sand by the water, the cave rocks or
  // hills, the spring green ground away from the lake (its whole point is clean water inland).
  const WALK = "GFSRMH";
  const nearWater = (rows, x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => rows[y + dy]?.[x + dx] === "W");
  const PREF = {
    wreck: (rows, x, y) => rows[y][x] === "S" && nearWater(rows, x, y) ? 0 : rows[y][x] === "S" ? 1 : nearWater(rows, x, y) ? 2 : 3,
    cave: (rows, x, y) => rows[y][x] === "R" ? 0 : rows[y][x] === "H" ? 1 : "FG".includes(rows[y][x]) ? 2 : 3,
    spring: (rows, x, y) => "FGH".includes(rows[y][x]) && !nearWater(rows, x, y) ? 0 : "FGHS".includes(rows[y][x]) ? 1 : 2
  };
  const cache = new WeakMap();
  // The three sites of a world: [{ kind, x, y }]. Deterministic from the seed and the tiles, so the
  // same island always hides them in the same places and old saves get them too. Each is picked
  // from its best ground that is far enough from the start and from the sites already placed;
  // on a cramped or odd hand-made world the distances relax before the ground does, and a world
  // with almost no land simply gets fewer sites rather than one in the lake.
  function sites(world) {
    let out = cache.get(world);
    if (out) return out;
    const rows = world?.rows || [], [sx, sy] = Array.isArray(world?.start) ? world.start : [0, 0];
    const rng = seeded((isInt(world?.seed) ? world.seed : 1) * 131 + 4241);
    const land = [];
    rows.forEach((row, y) => [...row].forEach((c, x) => { if (WALK.includes(c)) land.push([x, y]); }));
    out = [];
    for (const kind of KINDS) {
      const free = land.filter(([x, y]) => !out.some(p => p.x === x && p.y === y));
      if (!free.length) break;
      // Away from the start (a third of the island's width, at least a short walk), apart from
      // each other; relax both a step at a time until somewhere qualifies.
      const far = Math.max(5, Math.round(rows[0].length / 3));
      let pool = [];
      for (let d = far; d >= 0 && !pool.length; d--)
        pool = free.filter(([x, y]) => Math.abs(x - sx) + Math.abs(y - sy) >= d && out.every(p => Math.abs(p.x - x) + Math.abs(p.y - y) >= Math.min(4, d)));
      const best = Math.min(...pool.map(([x, y]) => PREF[kind](rows, x, y)));
      const top = pool.filter(([x, y]) => PREF[kind](rows, x, y) === best);
      const [x, y] = top[Math.floor(rng() * top.length)];
      out.push({ kind, x, y });
    }
    cache.set(world, out);
    return out;
  }
  const siteAt = (world, x, y) => sites(world).find(p => p.x === x && p.y === y) || null;
  const siteOf = (world, kind) => sites(world).find(p => p.kind === kind) || null;
  // Saved state for the sites: only what he has found and what he has taken. Anything unreadable
  // is simply not found yet, which is also what an old save means.
  const emptySites = () => Object.fromEntries(KINDS.map(k => [k, { seen: false, looted: false }]));
  const cleanSites = v => Object.fromEntries(KINDS.map(k => [k, { seen: v?.[k]?.seen === true, looted: v?.[k]?.looted === true }]));

  const api = { SITES, KINDS, sites, siteAt, siteOf, emptySites, cleanSites };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.Sites = api;
})();
