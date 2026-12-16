// Survival engine: the code owns every number and every roll. The AI only plans.
// One LLM call per player command returns a plan ({ route, steps }) built from ACTS; this module
// validates the plan (sanitizePlan), then executes it tick by tick (runPlan), rolling every chance.
// Loaded by index.html (global `Survival`) and by the tests (CommonJS). No DOM, no network.
(function () {
  "use strict";
  const Ch = typeof module !== "undefined" && module.exports ? require("./character.js") : globalThis.Character;
  const Pl = typeof module !== "undefined" && module.exports ? require("./planner.js") : globalThis.Planner;
  const mods = s => Ch.mods(s.char);
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const isInt = Number.isInteger;

  // ---- Clock ----
  // One tick per move, action step or sleep hour. A day is 24 ticks and the last 8 are night.
  const DAY_LEN = 24, NIGHT_FROM = 16;
  const isNight = t => (t || 0) % DAY_LEN >= NIGHT_FROM;
  const dayNum = t => Math.floor((t || 0) / DAY_LEN) + 1;

  // Daylight 0 (dark) .. 1 (full day): dusk and dawn each fade over a few hours around the night boundaries.
  const DUSK = [14, 17], DAWN = [21.5, 24];
  const ramp = (x, [a, b]) => clamp((x - a) / (b - a), 0, 1);
  function daylight(t) {
    const h = (((t || 0) % DAY_LEN) + DAY_LEN) % DAY_LEN;
    return h < 12 ? ramp(h + DAY_LEN, DAWN) : h < DAWN[0] ? 1 - ramp(h, DUSK) : ramp(h, DAWN);
  }

  // ---- Weather ----
  // One weather per day, rolled from the world seed and the day number (day 1 is always clear), so it needs no stored state and the same
  // world always has the same weather. chill = warmth lost per tick on top of day or night (a shelter keeps most of it out), drain = how many
  // ticks an open fire burns down per tick (a fire on a sheltered tile is safe), work = chance lost on outdoor jobs (unless sheltered).
  // level places a kind on the clear -> storm ladder that weather climbs and descends; wet = wetness per tick in the open.
  const WEATHER = {
    clear: { name: "clear", icon: "sun", level: 0, chill: 0, drain: 1, work: 0, wet: 0, start: "The sky clears." },
    overcast: { name: "overcast", icon: "cloud", level: 1, chill: 0, drain: 1, work: 0, wet: 0, start: "Clouds gather.", ease: "The rain stops, but the sky stays grey." },
    drizzle: { name: "drizzle", icon: "drizzle", level: 2, chill: -0.5, drain: 1, work: 0.05, wet: 3, start: "A light drizzle begins.", ease: "The rain thins to a drizzle." },
    rain: { name: "rain", icon: "rain", level: 3, chill: -1, drain: 2, work: 0.1, wet: 8, start: "Rain sets in.", ease: "The storm eases to steady rain." },
    cold: { name: "cold snap", icon: "snow", level: 0, wet: 0, chill: -2, drain: 1, work: 0, start: "A bitter cold settles over the island." },
    storm: { name: "storm", icon: "storm", level: 4, chill: -2, drain: 3, work: 0.2, wet: 14, start: "A storm breaks over the island." }
  };
  const WEATHER_ODDS = [["clear", 0.62], ["rain", 0.2], ["cold", 0.1], ["storm", 0.08]];
  function weatherOfDay(seed, day) {
    if (!isInt(day) || day <= 1) return "clear";
    const r = seeded((isInt(seed) ? seed : 1) * 7919 + day * 104729)();
    let sum = 0;
    for (const [k, p] of WEATHER_ODDS) { sum += p; if (r < sum) return k; }
    return "clear";
  }
  // Weather turns gradually: over the last TURN ticks of a day the sky moves toward tomorrow's weather, one step of the ladder at a time.
  // Returns { code, chill }: chill is blended, everything else comes from the code's row.
  const TURN = 5, LADDER = ["clear", "overcast", "drizzle", "rain", "storm"];
  function weatherAt(seed, t) {
    const day = dayNum(t), a = weatherOfDay(seed, day), b = weatherOfDay(seed, day + 1);
    const p = clamp((((t || 0) % DAY_LEN) - (DAY_LEN - TURN - 1)) / (TURN + 1), 0, 1);
    if (p === 0 || a === b) return { code: a, chill: WEATHER[a].chill };
    const mix = (x, y) => x + (y - x) * p, level = Math.round(mix(WEATHER[a].level, WEATHER[b].level));
    const cold = mix(a === "cold" ? 1 : 0, b === "cold" ? 1 : 0);
    return { code: level === 0 && cold >= 0.5 ? "cold" : LADDER[level], chill: mix(WEATHER[a].chill, WEATHER[b].chill) };
  }
  // The weather code now and its row in WEATHER, for a state s.
  const weatherOf = s => weatherAt(s.wseed, s.time).code;
  const wx = s => ({ ...WEATHER[weatherOf(s)], chill: weatherAt(s.wseed, s.time).chill });
  // What to say when the sky changes from one code to the next.
  const turnNote = (from, to) => from === to ? null : WEATHER[to].level < WEATHER[from].level && WEATHER[to].ease ? WEATHER[to].ease : WEATHER[to].start;

  // ---- Needs (0 = empty, 100 = full) ----
  const MAX_NEED = 100, HP_MAX = 20, LOW = 20;
  const RATE = { hunger: 1.2, thirst: 1.5, energy: 1, sleepEnergy: 6, sleepRough: 0.5 };
  const WARM = { day: 1, night: -3, fire: 4, shelterKeeps: 0.4 }; // shelter keeps 40% of the cold; fire adds heat
  const DMG = { thirst: 2, hunger: 1, cold: 2, bleed: 1, sick: 1 }; // HP lost per tick while the cause lasts
  const MAX_LEVEL = 3; // injury and illness severity 0..3
  const REGEN_EVERY = 3, REGEN_AT = 40;
  const COLLAPSE_TICKS = 6;

  // ---- World ----
  const TERRAIN = {
    G: { name: "grass", walk: true, cost: 1 },
    F: { name: "forest", walk: true, cost: 1 },
    S: { name: "sand", walk: true, cost: 1 },
    R: { name: "rocks", walk: true, cost: 2 },
    W: { name: "water", walk: false, cost: 1 },
    M: { name: "swamp", walk: true, cost: 2 },
    H: { name: "hills", walk: true, cost: 2 }
  };
  // Small seeded generator so a world is reproducible from its seed.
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
  const rollDie = (sides, rng = Math.random) => 1 + Math.floor(rng() * sides);
  const size = w => ({ w: w.rows[0].length, h: w.rows.length });
  const inside = (w, x, y) => isInt(x) && isInt(y) && y >= 0 && y < w.rows.length && x >= 0 && x < w.rows[0].length;
  const tile = (w, x, y) => inside(w, x, y) ? w.rows[y][x] : null;
  const walkable = (w, x, y) => !!TERRAIN[tile(w, x, y)]?.walk;
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const neighbours = (w, x, y) => DIRS.map(([dx, dy]) => [x + dx, y + dy]).filter(([a, b]) => inside(w, a, b));
  const nearTile = (w, x, y, code) => neighbours(w, x, y).some(([a, b]) => tile(w, a, b) === code);

  // Generate a w*h island: a lake near the centre with a sand shore, forests and rocky outcrops.
  function genWorld(seed, w = 24, h = 24) {
    const rng = seeded(seed);
    w = clamp(isInt(w) ? w : 24, 12, 48); h = clamp(isInt(h) ? h : 24, 12, 48);
    const g = Array.from({ length: h }, () => Array(w).fill("G"));
    const blob = (cx, cy, r, code, only) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const d = Math.hypot(x - cx, y - cy) + (rng() - 0.5) * 1.4;
        if (d <= r && (!only || only.includes(g[y][x]))) g[y][x] = code;
      }
    };
    const mx = Math.floor(w / 2), my = Math.floor(h / 2);
    const lx = mx + rollDie(7, rng) - 4, ly = my + rollDie(7, rng) - 4;
    blob(lx, ly, 4.5, "S"); blob(lx, ly, 3, "W");
    for (let i = 0; i < 5; i++) blob(rollDie(w, rng) - 1, rollDie(h, rng) - 1, 2 + rng() * 2.5, "F", ["G"]);
    for (let i = 0; i < 3; i++) blob(rollDie(w, rng) - 1, rollDie(h, rng) - 1, 1.5 + rng() * 1.5, "R", ["G", "F"]);
    // Guarantee a forest and rocks exist, whatever the dice said.
    if (!g.some(r => r.includes("F"))) blob(2, 2, 3, "F", ["G"]);
    if (!g.some(r => r.includes("R"))) blob(w - 3, h - 3, 2, "R", ["G", "F"]);
    // Swamps and hills come after everything else, so they only take over open grass.
    for (let i = 0; i < 2; i++) blob(rollDie(w, rng) - 1, rollDie(h, rng) - 1, 1.6 + rng() * 1.4, "M", ["G"]);
    for (let i = 0; i < 3; i++) blob(rollDie(w, rng) - 1, rollDie(h, rng) - 1, 1.6 + rng() * 1.6, "H", ["G"]);
    // Start on dry land next to the lake shore if possible: the closest walkable tile to the lake.
    let best = null;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!TERRAIN[g[y][x]].walk || g[y][x] === "R") continue;
      const d = Math.hypot(x - lx, y - ly);
      if (d >= 6 && (!best || d < best.d)) best = { x, y, d };
    }
    best = best || { x: 0, y: 0 };
    const rows = g.map(r => r.join(""));
    return { rows, start: [best.x, best.y], seed: isInt(seed) ? seed : 1 };
  }
  // Check a stored world (also used when loading a save). Returns a safe world or null.
  function cleanWorld(v) {
    if (!v || !Array.isArray(v.rows) || !v.rows.length || v.rows.length > 48) return null;
    const w = v.rows[0]?.length;
    if (!isInt(w) || w < 4 || w > 48) return null;
    const rows = v.rows.map(r => typeof r === "string" && r.length === w && [...r].every(c => TERRAIN[c]) ? r : null);
    if (rows.includes(null)) return null;
    const s = Array.isArray(v.start) ? v.start : [0, 0];
    const start = walkable({ rows }, s[0], s[1]) ? [s[0], s[1]] : null;
    if (!start) return null;
    return { rows, start, seed: isInt(v.seed) ? v.seed : 1 };
  }
  // Shortest walkable path (breadth first). Returns the tiles after the start, or null if unreachable or too far.
  const MAX_PATH = 40;
  function findPath(w, x0, y0, x1, y1) {
    if (!inside(w, x0, y0) || !inside(w, x1, y1) || !walkable(w, x1, y1)) return null;
    if (x0 === x1 && y0 === y1) return [];
    const key = (x, y) => y * w.rows[0].length + x, prev = new Map([[key(x0, y0), null]]);
    let frontier = [[x0, y0]];
    while (frontier.length) {
      const next = [];
      for (const [x, y] of frontier) for (const [a, b] of neighbours(w, x, y)) {
        const k = key(a, b);
        if (prev.has(k) || !walkable(w, a, b)) continue;
        prev.set(k, [x, y]);
        if (a === x1 && b === y1) {
          const path = [];
          for (let c = [a, b]; c && !(c[0] === x0 && c[1] === y0); c = prev.get(key(c[0], c[1]))) path.unshift(c);
          return path.length <= MAX_PATH ? path : null;
        }
        next.push([a, b]);
      }
      frontier = next;
    }
    return null;
  }

  // ---- Animals ----
  // Spots where deer, boar and fish shoals live. Derived from the world (seed + tiles), so nothing is saved and old saves get them too.
  const HOMES = { deer: ["G", "H"], boar: ["F", "M"], fish: ["W"] }, SPOTS = { deer: 4, boar: 3, fish: 4 };
  const spotCache = new WeakMap();
  function animals(world) {
    let out = spotCache.get(world);
    if (out) return out;
    const rng = seeded((isInt(world.seed) ? world.seed : 1) * 31 + 977);
    out = [];
    for (const kind of Object.keys(SPOTS)) {
      const free = [];
      world.rows.forEach((row, y) => [...row].forEach((c, x) => {
        if (HOMES[kind].includes(c) && (kind !== "fish" || neighbours(world, x, y).some(([a, b]) => walkable(world, a, b)))) free.push([x, y]);
      }));
      const n = Math.round(SPOTS[kind] * Math.min(1, world.rows.length * world.rows[0].length / 576)); // fewer on small maps
      for (let i = 0; i < n && free.length; i++) {
        const [x, y] = free.splice(Math.floor(rng() * free.length), 1)[0];
        out.push({ x, y, kind });
      }
    }
    spotCache.set(world, out);
    return out;
  }
  // The land animal on tile (x, y), if any, and whether a fish shoal is next to it.
  const gameAt = (world, x, y) => animals(world).find(a => a.kind !== "fish" && a.x === x && a.y === y)?.kind || null;
  const shoalNear = (world, x, y) => animals(world).some(a => a.kind === "fish" && Math.abs(a.x - x) + Math.abs(a.y - y) === 1);

  // ---- Targets by kind ----
  // The AI (or a tap) names a kind of place; the engine finds the nearest tile that fits, so nobody has to guess coordinates.
  // water = a land tile with water next to it (where you can fish and drink); fire = next to a burning fire; forage = grass or forest.
  const KIND_TEXT = {
    water: "You make your way to the water's edge.", forest: "You head into the trees.", rocks: "You climb up to the rocks.",
    sand: "You head to the sand.", grass: "You head to open grass.", fire: "You go back to the fire.", shelter: "You return to your shelter.", remains: "You make your way to the old camp.",
    swamp: "You wade into the swamp.", hills: "You climb into the hills.",
    forage: "You look for a place to forage.", game: "You follow the tracks.", drink: "You make your way to the water's edge.", bed: "You go back to your bed of leaves."
  };
  const KINDS = ["water", "forest", "rocks", "sand", "grass", "swamp", "hills", "fire", "shelter", "remains"]; // what a plan may ask for (forage and game are internal)
  const KIND_ALIAS = { lake: "water", shore: "water", river: "water", pond: "water", woods: "forest", trees: "forest", rock: "rocks", beach: "sand", camp: "shelter", ruins: "remains", grave: "remains", "old camp": "remains", campfire: "fire", marsh: "swamp", bog: "swamp", hill: "hills" };
  const kindOf = v => { const k = String(v || "").trim().toLowerCase(); return KINDS.includes(k) ? k : KIND_ALIAS[k] || null; };
  // Does tile (x, y) meet the kind, for state s?
  function atKind(s, w, kind, x, y) {
    const c = tile(w, x, y);
    switch (kind) {
      case "water": return walkable(w, x, y) && nearTile(w, x, y, "W");
      case "forest": return c === "F";
      case "rocks": return c === "R";
      case "sand": return c === "S";
      case "grass": return c === "G";
      case "swamp": return c === "M";
      case "hills": return c === "H";
      case "forage": return c === "G" || c === "F" || c === "M" || c === "H";
      case "drink": return walkable(w, x, y) && (raining(s) || nearTile(w, x, y, "W")); // clean-ish water: the shore, or anywhere in the rain (swamps are only drunk from underfoot)
      case "game": return c === "F" || (walkable(w, x, y) && !!gameAt(w, x, y));
      case "fire": return (s.fires || []).some(f => f.until > s.time && Math.abs(f.x - x) + Math.abs(f.y - y) <= 1);
      case "shelter": return (s.shelters || []).includes(x + "," + y);
      case "bed": return (s.beds || []).includes(x + "," + y);
      case "remains": return foundCamps(s).some(c => c.x === x && c.y === y);
      default: return false;
    }
  }
  // Nearest walkable tile that passes test(x, y) (breadth first, within `limit` steps). [x, y] (the player's own tile counts) or null.
  function findWhere(w, s, test, limit = MAX_PATH) {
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
  const findNear = (w, s, kind, limit = MAX_PATH) => KIND_TEXT[kind] ? findWhere(w, s, (x, y) => atKind(s, w, kind, x, y), limit) : null;
  // Cover you already own is used, not rebuilt: a shelter (or a bed) within HOME_RANGE steps is walked back to instead of making another.
  // ok(x, y) narrows it (a shelter that also has water next to it, say). [x, y] or null.
  const HOME_RANGE = 12;
  const homeShelter = (s, w, ok) => findWhere(w, s, (x, y) => atKind(s, w, "shelter", x, y) && (!ok || ok(x, y)), HOME_RANGE);
  const homeBed = (s, w) => findNear(w, s, "bed", HOME_RANGE);

  // ---- Clothing, wetness and beds ----
  // A garment fills one slot and has warm (the share of cold it keeps out) and rain (the share of rain it sheds). Heavy warm clothes
  // make a hot, clear midday uncomfortable. Everyone starts in what their background wears; the rest is made from leaves and hides.
  const GARMENTS = {
    shirt: { name: "shirt", slot: "body", warm: 0.08, rain: 0.05 },
    suit: { name: "office suit", slot: "body", warm: 0.12, rain: 0.05 },
    scrubs: { name: "scrubs", slot: "body", warm: 0.06, rain: 0.02 },
    jacket: { name: "jacket", slot: "body", warm: 0.25, rain: 0.4 },
    oilskin: { name: "oilskin coat", slot: "body", warm: 0.18, rain: 0.7 },
    leafcloak: { name: "leaf cloak", slot: "body", warm: 0.15, rain: 0.35, make: { leaves: 6 } },
    hidecoat: { name: "hide coat", slot: "body", warm: 0.35, rain: 0.55, make: { hides: 3 } },
    hidecap: { name: "hide cap", slot: "head", warm: 0.1, rain: 0.2, make: { hides: 1 } }
  };
  const SLOTS = ["body", "head"], MAX_WARM = 0.6, MAX_RAIN = 0.8, HEAVY = 0.3;
  const BED = { leaves: 4 }, STIFF_TICKS = 12;
  const WET = { dryFire: 12, dryCover: 5, dryClear: 5, dryDamp: 2, chill: 100, sick: 0.04 }; // wetness per tick; WET.chill = wetness per point of chill
  const clothes = s => {
    let warm = 0, rain = 0;
    for (const slot of SLOTS) { const g = GARMENTS[s.worn?.[slot]]; if (g) { warm += g.warm; rain += g.rain; } }
    return { warm: Math.min(MAX_WARM, warm), rain: Math.min(MAX_RAIN, rain) };
  };
  const wetLabel = w => w >= 60 ? "soaked" : w >= 25 ? "wet" : w >= 8 ? "damp" : "dry";
  // Beds sit on a tile like shelters do.
  const bedHere = s => (s.beds || []).includes(s.x + "," + s.y);

  // ---- State ----
  const FOOD = ["cooked", "berries", "fish", "meat"];
  const emptyInv = () => ({ wood: 0, berries: 0, fish: 0, meat: 0, cooked: 0, herbs: 0, leaves: 0, hides: 0 });
  const startWear = c => ({ body: Ch.BACKGROUNDS[c.bg]?.wear in GARMENTS ? Ch.BACKGROUNDS[c.bg].wear : "shirt", head: null });
  function newGame(world, char) {
    const [x, y] = world.start, c = Ch.clean(char), max = HP_MAX + Ch.mods(c).hp;
    return {
      v: 1, x, y, time: 0, hp: max, max, char: c, xp: Ch.startXp(c), lessons: Ch.cleanLessons(), wseed: isInt(world.seed) ? world.seed : 1,
      hunger: 80, thirst: 80, warmth: 80, energy: 90, injury: 0, illness: 0,
      inv: emptyInv(), fresh: { fish: 0, meat: 0 }, spear: false, fires: [], shelters: [], beds: [], signalDays: [], camps: [],
      wet: 0, worn: startWear(c), gear: [], stiff: 0,
      over: false, escaped: false, cause: null
    };
  }
  // ---- Remains of earlier castaways (permadeath with legacy) ----
  // When a permadeath castaway dies, a later one can wash up on the same island days to months afterwards. The dead one's camp is still out
  // there: fires are long dead, beds have rotted, shelters have mostly come down (each leaves a little wood), food has spoiled, but hides,
  // clothes, a spear and some dry wood survive. A camp is found by walking next to it; its journal and remains come with it.
  const MAX_CAMPS = 4, MIN_GAP = 3, MAX_GAP = 150, SHELTER_LIFE = 60, WOOD_LIFE = 150;
  const cleanLoot = v => ({
    inv: Object.fromEntries(Object.keys(emptyInv()).map(k => [k, isInt(v?.inv?.[k]) ? clamp(v.inv[k], 0, 99) : 0]).filter(([, n]) => n > 0)),
    gear: [...new Set(Array.isArray(v?.gear) ? v.gear : [])].filter(g => typeof g === "string" && Object.hasOwn(GARMENTS, g)).slice(0, 8),
    spear: v?.spear === true
  });
  function cleanCamps(v, world) {
    const text = (t, n) => typeof t === "string" ? t.trim().slice(0, n) : "";
    return (Array.isArray(v) ? v : []).filter(c => c && typeof c === "object" && inside(world, c.x, c.y) && walkable(world, c.x, c.y)).slice(-MAX_CAMPS).map(c => ({
      x: c.x, y: c.y, who: text(c.who, 30) || "A castaway", bg: Object.hasOwn(Ch.BACKGROUNDS, c.bg) ? c.bg : "castaway", days: isInt(c.days) && c.days > 0 ? Math.min(c.days, 99999) : 1,
      cause: text(c.cause, 60) || "died", died: isInt(c.died) && c.died >= 0 ? c.died : 0, journal: (Array.isArray(c.journal) ? c.journal : []).map(l => text(l, 160)).filter(Boolean).slice(0, 6),
      found: c.found === true, loot: c.found === true ? cleanLoot(null) : cleanLoot(c.loot), spoiled: c.found === true ? 0 : isInt(c.spoiled) ? clamp(c.spoiled, 0, 999) : 0
    }));
  }
  // The camp a dead castaway leaves: where they fell, what they carried and wore, and the journal.
  function campOf(s, journal) {
    const gear = [...new Set([...(s.gear || []), ...SLOTS.map(k => s.worn?.[k]).filter(Boolean)])].slice(0, 8);
    return {
      x: s.x, y: s.y, who: s.char?.name || "A castaway", bg: s.char?.bg || "castaway", days: dayNum(s.time), cause: s.cause || "died", died: s.time,
      journal: (journal || []).slice(0, 6), found: false, loot: cleanLoot({ inv: s.inv, gear, spear: s.spear }), spoiled: 0
    };
  }
  // Time passes over a camp that has not been found: food rots, dry wood slowly goes, hides keep.
  function ageCamp(c, gap) {
    if (c.found) return c;
    const inv = {}; let spoiled = c.spoiled || 0;
    for (const [k, n] of Object.entries(c.loot.inv)) {
      if (k === "hides") inv.hides = n;
      else if (k === "wood") { const keep = Math.floor(n * Math.max(0.3, 1 - gap / DAY_LEN / WOOD_LIFE)); if (keep) inv.wood = keep; }
      else spoiled += n;
    }
    return { ...c, spoiled: Math.min(999, spoiled), loot: { ...c.loot, inv } };
  }
  // A new castaway on the same island, `gapDays` after the last one died (clamped to MIN_GAP..MAX_GAP), at the start of that day. Needs
  // and skills are the new character's own; the old camp, aged, waits somewhere out there. prev is the dead castaway's final state.
  function legacyGame(world, char, prev, gapDays, journal) {
    const days = clamp(isInt(gapDays) ? gapDays : 30, MIN_GAP, MAX_GAP), g = newGame(world, char);
    g.time = (Math.floor(prev.time / DAY_LEN) + days) * DAY_LEN;
    g.fresh = { fish: g.time, meat: g.time };
    const gap = g.time - prev.time, rng = seeded((isInt(world.seed) ? world.seed : 1) + prev.time), camp = campOf(prev, journal);
    const keep = clamp(1 - gap / DAY_LEN / SHELTER_LIFE, 0, 1), old = prev.shelters || [];
    g.shelters = old.filter(() => rng() < keep).slice(-6); // the rest came down (their wood lies about the camp); beds rotted, fires are long out
    const fell = old.length - g.shelters.length;
    if (fell) camp.loot.inv.wood = Math.min(99, (camp.loot.inv.wood || 0) + fell);
    g.camps = [...(prev.camps || []).map(c => ageCamp(c, gap)), ageCamp(camp, gap)].slice(-MAX_CAMPS);
    return g;
  }
  const foundCamps = s => (s.camps || []).filter(c => c.found);
  const listOf = a => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1];
  // Walking next to an unfound camp finds it: you read the journal and take what is left. Events go through `events` so they play back and log.
  function discover(s, events) {
    for (const c of s.camps || []) {
      if (c.found || Math.abs(c.x - s.x) + Math.abs(c.y - s.y) > 1) continue;
      const got = [], inv = c.loot.inv;
      for (const [k, n] of Object.entries(inv)) { const had = s.inv[k]; s.inv[k] = Math.min(99, had + n); if (s.inv[k] > had) got.push((s.inv[k] - had) + " " + k); }
      const gear = c.loot.gear.filter(g => !(s.gear || []).includes(g));
      s.gear = [...new Set([...(s.gear || []), ...gear])].slice(0, 8);
      for (const g of gear) got.push("a " + GARMENTS[g].name);
      if (c.loot.spear && !s.spear) { s.spear = true; got.push("a spear"); }
      const cause = /^(died|starved|froze|bled)/.test(c.cause) ? c.cause : "died";
      c.found = true; c.loot = cleanLoot(null);
      const lost = c.spoiled; c.spoiled = 0;
      events.push({ act: "find", ok: true, camp: { who: c.who, days: c.days, cause }, msg: "You find the ruins of an old camp. " + c.who + " " + cause + " here after " + c.days + " day" + (c.days > 1 ? "s" : "") + ".", notes: [], gains: [] });
      for (const l of c.journal) events.push({ act: "journal", ok: true, msg: "Journal: " + l, notes: [], gains: [] });
      events.push({ act: "find", ok: true, msg: (got.length ? "You take " + listOf(got) + " from what is left." : "Nothing useful is left.") + (lost ? " The food has long since rotted." : ""), notes: [], gains: [] });
    }
  }

  const here = s => s.x + "," + s.y;
  const fireNear = s => (s.fires || []).some(f => f.until > s.time && Math.abs(f.x - s.x) + Math.abs(f.y - s.y) <= 1);
  const sheltered = s => (s.shelters || []).includes(here(s));
  // Put one wood on the burning fire next to you that has the least left. Returns that fire, or null (no fire, no wood, or it burns well enough).
  // low = only a fire with FIRE_LOW ticks or fewer left (the automatic top-up); without it any fire with fewer than FIRE_TICKS - 5 left takes wood.
  function stokeFire(s, low) {
    if ((s.inv?.wood || 0) < WOOD.stoke) return null;
    const burning = (s.fires || []).filter(f => f.until > s.time && Math.abs(f.x - s.x) + Math.abs(f.y - s.y) <= 1 && f.until - s.time < (low ? FIRE_LOW + 1 : FIRE_TICKS - 5)); // not worth a log when it would mostly spill over the cap
    const f = burning.sort((a, b) => a.until - b.until)[0];
    if (!f) return null;
    s.inv.wood -= WOOD.stoke;
    f.until = s.time + Math.min(FIRE_TICKS, f.until - s.time + STOKE_TICKS);
    return f;
  }
  const level = n => clamp(isInt(n) ? n : 0, 0, MAX_LEVEL);
  const num = (n, d) => Number.isFinite(n) ? clamp(Math.round(n), 0, MAX_NEED) : d;
  // Validate stored state against the world (also used when loading a save).
  function cleanState(v, world) {
    const s = v && typeof v === "object" ? v : {};
    const out = newGame(world, s.char);
    if (inside(world, s.x, s.y) && walkable(world, s.x, s.y)) { out.x = s.x; out.y = s.y; }
    out.time = isInt(s.time) && s.time >= 0 ? s.time : 0;
    out.hp = isInt(s.hp) ? clamp(s.hp, 0, out.max) : out.max;
    for (const k of ["hunger", "thirst", "warmth", "energy"]) out[k] = num(s[k], out[k]);
    out.injury = level(s.injury); out.illness = level(s.illness);
    for (const k of Object.keys(out.inv)) out.inv[k] = isInt(s.inv?.[k]) ? clamp(s.inv[k], 0, 99) : 0;
    out.fires = (Array.isArray(s.fires) ? s.fires : []).filter(f => f && inside(world, f.x, f.y) && isInt(f.until)).map(f => ({ x: f.x, y: f.y, until: f.until })).slice(-6);
    out.shelters = (Array.isArray(s.shelters) ? s.shelters : []).filter(p => typeof p === "string" && /^\d+,\d+$/.test(p)).slice(-6);
    out.signalDays = (Array.isArray(s.signalDays) ? s.signalDays : []).filter(isInt).slice(-ESCAPE_SIGNALS);
    out.spear = s.spear === true;
    out.beds = (Array.isArray(s.beds) ? s.beds : []).filter(p => typeof p === "string" && /^\d+,\d+$/.test(p)).slice(-6);
    out.wet = num(s.wet, 0); out.stiff = isInt(s.stiff) && s.stiff > 0 ? s.stiff : 0;
    out.gear = [...new Set(Array.isArray(s.gear) ? s.gear : [])].filter(g => typeof g === "string" && Object.hasOwn(GARMENTS, g)).slice(0, 8);
    if (s.worn && typeof s.worn === "object") for (const slot of SLOTS) out.worn[slot] = GARMENTS[s.worn[slot]]?.slot === slot ? s.worn[slot] : s.worn[slot] === null ? null : out.worn[slot]; // old saves keep their background's clothes
    for (const k of RAW) out.fresh[k] = isInt(s.fresh?.[k]) ? clamp(s.fresh[k], 0, out.time) : out.time; // old saves: the stock counts as fresh
    out.xp = Ch.cleanXp(s.xp, out.char); out.lessons = Ch.cleanLessons(s.lessons);
    out.camps = cleanCamps(s.camps, world);
    out.escaped = s.escaped === true;
    out.over = s.over === true || out.hp <= 0 || out.escaped;
    out.cause = out.over && typeof s.cause === "string" ? s.cause.slice(0, 60) : out.hp <= 0 ? "died" : null;
    return out;
  }

  // ---- Actions the AI may pick from ----
  // `ticks` is the time the step costs, `base` its base chance (null = always works). The engine checks the requirement first.
  const ESCAPE_SIGNALS = 3; // signal fires lit on three different days bring a rescue (the optional ending)
  const WOOD = { fire: 2, shelter: 4, signal: 6, spear: 1, stoke: 1 };
  const FIRE_TICKS = 20, SIGNAL_TICKS = 30, DRINK = 60;
  // Stoking: one wood on a fire adds STOKE_TICKS of burning (a fire never holds more than FIRE_TICKS). A fire next to you with FIRE_LOW ticks or
  // fewer left is stoked by the engine on its own when you carry wood and are awake, with no command and no AI call.
  const STOKE_TICKS = 10, FIRE_LOW = 6;
  // What one portion of each food gives, and the chance that eating it raw makes you ill.
  const EAT = { cooked: { gain: 40, risk: 0 }, berries: { gain: 10, risk: 0 }, fish: { gain: 30, risk: 0.4 }, meat: { gain: 35, risk: 0.4 } };
  // ---- Water and food safety ----
  // Every water source has a pollution level: the chance that a drink from it makes you ill before traits and health. Rainwater is cleanest, lake
  // water is so-so and standing swamp water is bad. Boiling (a fire next to you) makes any of it safe. Raw fish and meat carry RAW_RISK,
  // plus SPOIL_RISK once the stock has sat for SPOIL_AFTER ticks (a day). Cooking skill makes a cleaner job of raw food.
  const POLLUTION = { rain: 0.08, lake: 0.25, swamp: 0.55 };
  const WATER_NAME = { rain: "rainwater", lake: "lake water", swamp: "swamp water" };
  const RAW = ["fish", "meat"], RAW_RISK = 0.4, SPOIL_RISK = 0.25, SPOIL_AFTER = DAY_LEN, MAX_SICK = 0.9;
  const raining = s => weatherOf(s) === "rain" || weatherOf(s) === "storm";
  // The water you could drink at tile (x, y): rain (anywhere, cleanest), the lake when water is next to the tile, or swamp water on a swamp tile.
  // { kind, name, pollution } or null.
  function waterAt(s, world, x, y) {
    const mk = kind => ({ kind, name: WATER_NAME[kind], pollution: POLLUTION[kind] });
    if (!walkable(world, x, y)) return null;
    if (raining(s)) return mk("rain");
    if (nearTile(world, x, y, "W")) return mk("lake");
    return tile(world, x, y) === "M" ? mk("swamp") : null;
  }
  // Chance that something with this base risk makes the character ill: his stomach (iron gut, weak stomach) and being run down both count.
  const sickRisk = (s, base) => clamp(base * mods(s).sick * (s.hp < s.max * 0.5 ? 1.25 : 1), 0, MAX_SICK);
  const waterRisk = (s, src, boiled) => boiled || !src ? 0 : sickRisk(s, src.pollution);
  // Ticks since the current stock of raw fish or meat was started, and its chance of making you ill.
  const stockAge = (s, k) => Math.max(0, s.time - (isInt(s.fresh?.[k]) ? s.fresh[k] : s.time));
  const spoiled = (s, k) => stockAge(s, k) >= SPOIL_AFTER;
  const foodRisk = (s, k) => !RAW.includes(k) ? 0 : sickRisk(s, (RAW_RISK + (spoiled(s, k) ? SPOIL_RISK : 0)) * Math.max(0.4, 1 - 0.06 * Ch.levelOf(s.xp?.cooking)));
  // Add portions to the pack; a raw stock that was empty starts its clock now.
  function stock(s, k, n) {
    if (RAW.includes(k) && !s.inv[k]) s.fresh = { ...s.fresh, [k]: s.time };
    s.inv[k] = Math.min(99, s.inv[k] + n);
  }
  const ACTS = {
    goto:    { ticks: 0, base: null, needs: "\"to\": " + KINDS.join("|") + " (nearest one, no coordinates needed), or x and y of a land tile", info: "walk to the nearest place of a kind, or to a tile" },
    forage:  { ticks: 2, base: 0.6,  needs: "grass, forest, swamp or hills", info: "gather berries, sometimes herbs (most in swamps)" },
    fish:    { ticks: 3, base: 0.5,  needs: "water next to you", info: "catch a fish" },
    hunt:    { ticks: 4, base: 0.35, needs: "forest or an animal", info: "hunt; deer and boar give more meat (boar are dangerous). Optional fields: sneak (+10% shot), fight or flee (what to do if a boar charges)" },
    chop:    { ticks: 3, base: 0.9,  needs: "forest", info: "gather wood" },
    drink:   { ticks: 1, base: null, needs: "water next to you, rain, or a swamp underfoot", info: "drink (lake and swamp water can make you ill unless a fire boils it; rainwater is cleaner); {\"act\":\"drink\",\"boil\":true} is the same as boil" },
    boil:    { ticks: 2, base: null, needs: "water as for drink; a fire is lit first when there is none", info: "boil water and drink it: always safe" },
    eat:     { ticks: 1, base: null, needs: "food in the pack", info: "eat the best food you carry" },
    cook:    { ticks: 2, base: null, needs: "a fire next to you and raw fish or meat", info: "cook all raw food" },
    fire:    { ticks: 3, base: 0.8,  needs: WOOD.fire + " wood", info: "light a campfire (burns " + FIRE_TICKS + " ticks; wet wood and a poor hand may fail)" },
    shelter: { ticks: 6, base: null, needs: WOOD.shelter + " wood", info: "build a shelter on this tile" },
    sleep:   { ticks: 8, base: null, needs: "nothing (a shelter and fire make it safe)", info: "sleep 8 ticks" },
    treat:   { ticks: 2, base: null, needs: "herbs and an injury or illness", info: "use a herb to treat" },
    stoke:   { ticks: 1, base: null, needs: "a fire next to you and " + WOOD.stoke + " wood", info: "add wood to a burning fire so it lasts longer (the engine already does this by itself when a fire next to you runs low)" },
    spear:   { ticks: 2, base: null, needs: WOOD.spear + " wood", info: "carve a spear (better fishing and hunting)" },
    signal:  { ticks: 4, base: null, needs: "rocks, " + WOOD.signal + " wood, a new day each time", info: "light a signal fire for rescue" },
    bed:     { ticks: 4, base: null, needs: BED.leaves + " leaves, dry ground to build on", info: "make a bed of leaves on this tile (better rest on open ground, no stiffness)" },
    make:    { ticks: 3, base: null, needs: "materials: " + Object.entries(GARMENTS).filter(([, g]) => g.make).map(([k, g]) => k + " = " + Object.entries(g.make).map(([m, n]) => n + " " + m).join(", ")).join("; "), info: "sew a garment from leaves or hides and put it on: {\"act\":\"make\",\"item\":\"hidecoat\"} (leafcloak, hidecoat, hidecap)" },
    wear:    { ticks: 1, base: null, needs: "a garment you own", info: "put on a garment you carry: {\"act\":\"wear\",\"item\":\"jacket\"}" },
    strip:   { ticks: 1, base: null, needs: "something worn", info: "take off a garment or a slot (body, head): {\"act\":\"strip\",\"item\":\"body\"}; clothes you take off stay in the pack" },
    wait:    { ticks: 1, base: null, needs: "nothing", info: "pass a tick" }
  };
  const ACT_NAMES = Object.keys(ACTS);
  // Menu text for the prompt: what the AI may choose from.
  const menuText = () => ACT_NAMES.map(a => a + " - " + ACTS[a].info + " [needs " + ACTS[a].needs + "]").join("\n");

  // Which skill each act draws on. Each level adds SKILL_STEP to the chance and takes SKILL_FAST off the time (never below half).
  const ACT_SKILL = { forage: "foraging", fish: "fishing", hunt: "hunting", chop: "building", shelter: "building", fire: "firemaking", signal: "firemaking", spear: "crafting", cook: "cooking", boil: "cooking", treat: "medicine", bed: "building", make: "crafting" };
  const SKILL_STEP = 0.04, SKILL_FAST = 0.05, WEAK_COST = 0.05;
  const skillOf = (s, act) => ACT_SKILL[act] ? Ch.levelOf(s.xp?.[ACT_SKILL[act]]) : 0;
  // ---- Conditions: one model behind an act's time, chance and yield ----
  // Place (weather, light, terrain, game and shoals), the character (skill, traits, tools, injury, illness, tiredness, hunger, thirst, cold,
  // stiffness) and luck (the luck of the day, plus the roll itself) all push the three numbers the same way: a bad day is slow, unlikely and meagre.
  const FORTUNE = 0.04, CRIT = 0.12; // a lucky or unlucky day moves every chance by up to 4 points; 12% of the winning (or losing) band is a stroke of luck (or a mishap)
  function fortune(s) { // -1 (bad day) .. 1 (good day), seeded from the world and the day, so it needs no saved state; day 1 is always fair
    if (dayNum(s.time) <= 1) return 0;
    return seeded((isInt(s.wseed) ? s.wseed : 1) * 6007 + dayNum(s.time) * 7919 + 17)() * 2 - 1;
  }
  const strain = s => 0.1 * s.injury + 0.1 * s.illness + WEAK_COST * weak(s) + (stiff(s) ? WEAK_COST : 0) + (s.warmth < LOW ? WEAK_COST : 0);
  const gloom = s => fireNear(s) ? 0 : 1 - daylight(s.time); // working in the dark without a fire
  const WORKY = ["forage", "fish", "hunt", "chop", "shelter", "fire", "signal", "spear", "cook", "boil", "treat", "bed", "make"];
  // How long an act drags on: 1 is the usual pace. Strain, dark and bad weather slow it; good hands speed it.
  function pace(s, act) {
    if (!WORKY.includes(act)) return 1;
    return clamp(1 + 2 * strain(s) + 0.15 * gloom(s) + (sheltered(s) ? 0 : 2 * wx(s).work) - 0.8 * mods(s).work, 0.7, 2);
  }
  // How much an act brings in: 1 is the usual haul. Place, tools and skill raise it; strain, dark and weather cut it; a good day lifts it a little.
  function plenty(s, act, world) {
    if (!["forage", "fish", "hunt", "chop"].includes(act)) return 1;
    const place = act === "fish" ? (shoalNear(world, s.x, s.y) ? 0.25 : 0) : act === "hunt" ? (gameAt(world, s.x, s.y) ? 0.15 : 0) : act === "forage" ? (tile(world, s.x, s.y) === "F" ? 0.1 : 0) : 0;
    const tool = s.spear ? (act === "fish" ? 0.15 : act === "hunt" ? 0.1 : 0) : 0;
    return clamp(1 + place + tool + 0.03 * skillOf(s, act) + 0.5 * mods(s).work - strain(s) - 0.2 * gloom(s) - (sheltered(s) ? 0 : 1.5 * wx(s).work) + 0.1 * fortune(s), 0.5, 1.6);
  }
  const haul = (base, f) => Math.max(1, Math.round(base * f));
  // Time an act takes for this character, as expected before any luck: skilled hands are quicker, strain and weather slow it.
  const ticksFor = (s, act) => {
    const t = ACTS[act].ticks;
    if (t < 1) return t;
    const f = (1 - SKILL_FAST * skillOf(s, act)) * pace(s, act);
    return t === 1 ? (f >= 1.5 ? 2 : 1) : clamp(Math.round(t * f), Math.ceil(t / 2), t * 2);
  };
  // Tired, hungry or thirsty (each below LOW) all make work harder.
  const stiff = s => (s.stiff || 0) > s.time; // a night on the bare ground
  const weak = s => (s.energy < LOW) + (s.hunger < LOW) + (s.thirst < LOW);
  // Wood stays dry under cover or in dry weather; rain and storm soak it.
  const dry = s => sheltered(s) || !["rain", "storm"].includes(weatherOf(s));

  // Chance of an act working right now: base, plus terrain, spear, skill and traits, minus injury, illness, weakness, unlit night work
  // and bad weather (a shelter keeps weather out), kept within 5%..95%. Fire is about dry tinder, not light or sky: it ignores night and weather
  // work penalties and loses 20% on wet wood instead.
  // opts.sneak on a hunt (moving quietly, "hunt quietly") adds 10 points to the shot.
  function chance(s, act, world, opts) {
    const a = ACTS[act];
    if (!a || a.base == null) return 1;
    const code = tile(world, s.x, s.y);
    const bonus = (act === "forage" && code === "F" ? 0.15 : 0) + (act === "hunt" && gameAt(world, s.x, s.y) === "deer" ? 0.2 : 0) + (act === "fish" && shoalNear(world, s.x, s.y) ? 0.2 : 0);
    const spear = s.spear ? (act === "fish" ? 0.2 : act === "hunt" ? 0.15 : 0) : 0;
    const m = mods(s), hurt = strain(s);
    let p = a.base + bonus + spear + m.work + SKILL_STEP * skillOf(s, act) - hurt + FORTUNE * fortune(s);
    if (act === "fire") p += (dry(s) ? (weatherOf(s) === "drizzle" && !sheltered(s) ? -0.08 : 0) : -0.2) + (sheltered(s) ? 0.05 : 0);
    else p += (act === "hunt" ? m.sneak + SKILL_STEP * 0.75 * Ch.levelOf(s.xp?.sneaking) + (opts?.sneak ? SNEAK_SHOT : 0) : 0) - (fireNear(s) ? 0 : 0.15 * (1 - daylight(s.time))) - (sheltered(s) ? 0 : wx(s).work);
    return clamp(p, 0.05, 0.95);
  }

  // A boar that has noticed you charges. You fight if that is the better bet, otherwise you run. Odds come from fighting, a spear, sneaking
  // (quiet feet get you away), build and condition.
  const SNEAK_SHOT = 0.1;
  function boarOdds(s) {
    const m = mods(s), fit = 0.1 * s.injury + WEAK_COST * weak(s), sneak = Ch.levelOf(s.xp?.sneaking), fight = Ch.levelOf(s.xp?.fighting);
    return {
      fight: clamp(0.25 + 0.06 * fight + (s.spear ? 0.2 : 0) + m.work - fit, 0.05, 0.9),
      flee: clamp(0.45 + 0.04 * sneak + m.sneak - fit, 0.1, 0.9)
    };
  }

  // The kind of place an act needs you to stand at, when you are not there yet and the act could otherwise work. null = nothing to do.
  const NEEDS_AT = { stoke: "fire", fish: "water", drink: "drink", boil: "drink", chop: "forest", hunt: "game", forage: "forage" };
  function approach(s, world, act) {
    let kind = NEEDS_AT[act];
    if (kind === "drink" && waterAt(s, world, s.x, s.y)) return null; // already at a source (a swamp underfoot counts)
    if (act === "cook" && raw(s) > 0) kind = "fire";
    if (act === "signal" && s.inv.wood >= WOOD.signal && !s.signalDays.includes(dayNum(s.time))) kind = "rocks";
    return kind && !atKind(s, world, kind, s.x, s.y) ? kind : null;
  }

  // A clear midday sun on heavy clothes (or heavy clothes right beside a fire) with no shade: thirst and tiredness come faster.
  const overheating = s => clothes(s).warm >= HEAVY && !sheltered(s) && ((weatherOf(s) === "clear" && !isNight(s.time) && (s.time % DAY_LEN) >= 4 && (s.time % DAY_LEN) < 12) || fireNear(s));
  // How well a sleeper rests: shelters are floored with boughs, a bed makes the open ground tolerable, bare ground is the worst.
  const restQuality = s => sheltered(s) ? 1 : bedHere(s) ? 0.75 : RATE.sleepRough;
  // ---- Time ----
  const level2 = (s, k, d) => { s[k] = level(s[k] + d); };
  // Advance one tick. mode is "move", "work" or "sleep". Returns notes about what just happened (low needs, damage).
  function tick(s, mode, rng = Math.random) {
    const notes = [], before = { hunger: s.hunger, thirst: s.thirst, warmth: s.warmth, energy: s.energy }, wasHot = overheating(s);
    const sky = weatherOf(s);
    s.time++;
    const w = wx(s), turn = turnNote(sky, weatherOf(s));
    if (turn) notes.push(turn);
    // Wind and rain eat open fires faster; a shelter on the fire's tile keeps it burning.
    if (w.drain > 1) for (const f of s.fires || []) if (!(s.shelters || []).includes(f.x + "," + f.y)) f.until -= w.drain - 1;
    s.fires = (s.fires || []).filter(f => f.until > s.time);
    if (mode !== "sleep" && stokeFire(s, true)) notes.push("The fire is burning low, so you add a log.");
    const sleeping = mode === "sleep", cover = sheltered(s), warm = fireNear(s), sick = s.illness > 0 ? 1.25 : 1, m = mods(s), dress = clothes(s), hot = overheating(s);
    s.hunger -= RATE.hunger * m.hunger * (sleeping ? 0.5 : 1) * sick;
    s.thirst -= RATE.thirst * m.thirst * (sleeping ? 0.5 : 1) * sick * (hot ? 1.25 : 1);
    s.energy += sleeping ? RATE.sleepEnergy * restQuality(s) : -RATE.energy * m.tire * (mode === "move" ? 1.2 : 1) * (hot ? 1.2 : 1);
    let cold = WARM.night + (WARM.day - WARM.night) * daylight(s.time) + w.chill;
    if (cold < 0 && cover) cold *= WARM.shelterKeeps;
    if (cold < 0) cold *= m.cold * (1 - dress.warm); // clothes keep part of the cold out
    // Wet clothes pull heat away (a shelter keeps most of that off too); rain soaks you unless you are under cover or your clothes shed it, and fire, cover and clear air dry you.
    cold -= s.wet / WET.chill * (cover ? 0.5 : 1);
    s.warmth += cold + (warm ? WARM.fire : 0);
    if (w.wet && !cover) s.wet += w.wet * (1 - dress.rain);
    else s.wet -= warm ? WET.dryFire : cover ? WET.dryCover : w.name === "clear" ? WET.dryClear : WET.dryDamp;
    s.wet = clamp(s.wet, 0, MAX_NEED);
    for (const k of ["hunger", "thirst", "warmth", "energy"]) s[k] = clamp(s[k], 0, MAX_NEED);
    // Damage from empty needs and from untreated injury or illness.
    let dmg = (s.thirst <= 0 ? DMG.thirst : 0) + (s.hunger <= 0 ? DMG.hunger : 0) + (s.warmth <= 0 ? DMG.cold : 0)
      + (s.injury >= 2 ? DMG.bleed : 0) + (s.illness >= MAX_LEVEL ? DMG.sick : 0);
    if (dmg) { s.hp = Math.max(0, s.hp - dmg); }
    else if (s.hp < s.max && s.time % Math.round(REGEN_EVERY * m.heal) === 0 && s.injury === 0 && s.illness === 0 && s.hunger >= REGEN_AT && s.thirst >= REGEN_AT && s.warmth >= REGEN_AT) s.hp++;
    // Chills make you ill; rest in the warm and dry heals a mild illness or injury on its own.
    if (s.warmth < LOW && rng() < 0.06 + (s.wet >= 50 ? WET.sick : 0)) level2(s, "illness", 1);
    // The cold ground takes its toll on someone sleeping rough at night with no fire.
    if (sleeping && !cover && !bedHere(s) && !warm && isNight(s.time) && rng() < 0.05) { level2(s, "illness", 1); notes.push("The cold ground chills you to the bone."); }
    if (s.illness === 1 && sleeping && cover && s.warmth >= 50 && rng() < 0.1) level2(s, "illness", -1);
    if (s.injury === 1 && s.energy >= 50 && s.hunger >= REGEN_AT && rng() < 0.04) level2(s, "injury", -1);
    if (hot && !wasHot) notes.push("You are overheating in these heavy clothes.");
    for (const [k, label] of [["hunger", "You are starving."], ["thirst", "You are parched."], ["warmth", "You are freezing."], ["energy", "You can barely stay awake."]])
      if (before[k] >= LOW && s[k] < LOW) notes.push(label);
    if (s.hp <= 0) { s.over = true; s.cause = s.thirst <= 0 ? "died of thirst" : s.warmth <= 0 ? "froze to death" : s.hunger <= 0 ? "starved" : s.injury >= 2 ? "bled out" : "died of illness"; notes.push("You die: " + s.cause + "."); }
    return notes;
  }
  // Advance n ticks. Exhaustion makes you collapse and sleep rough for a few ticks. Returns notes.
  function advance(s, n, mode, rng = Math.random) {
    const notes = [];
    for (let i = 0; i < n && !s.over; i++) {
      notes.push(...tick(s, mode, rng));
      if (!s.over && s.energy <= 0 && mode !== "sleep") {
        notes.push("You collapse from exhaustion.");
        for (let j = 0; j < COLLAPSE_TICKS && !s.over; j++) notes.push(...tick(s, "sleep", rng));
      }
    }
    return notes;
  }

  // ---- Executing one act ----
  const bestFood = s => FOOD.find(f => s.inv[f] > 0) || null;
  const raw = s => s.inv.fish + s.inv.meat;
  // Which skills an act trains. A success teaches more than a failure; intelligence and traits set the speed.
  const TRAINS = { fight: ["fighting"], flee: ["sneaking"], forage: ["foraging"], fish: ["fishing"], hunt: ["hunting", "sneaking"], chop: ["building"], shelter: ["building"], fire: ["firemaking"], signal: ["firemaking"], spear: ["crafting"], cook: ["cooking"], boil: ["cooking"], treat: ["medicine"], bed: ["building"], make: ["crafting"] };
  const skill = (s, k) => Ch.levelOf(s.xp?.[k]);
  const knows = (s, topic) => Ch.knows(s.char, s.xp, s.lessons, topic);
  // A mistake teaches. Returns the note to show when it has just sunk in (null while still unsure or already known).
  function learn(s, topic) {
    if (knows(s, topic)) return null;
    s.lessons = { ...Ch.cleanLessons(s.lessons), [topic]: (s.lessons?.[topic] || 0) + 1 };
    return knows(s, topic) ? "Lesson learned: " + Ch.TOPICS[topic].replace(/^(\w+)s /, (_, v) => v + " ").toLowerCase() + "." : null;
  }
  function train(s, act, ok) {
    const notes = [];
    for (const k of TRAINS[act] || []) {
      const before = skill(s, k);
      s.xp = { ...s.xp, [k]: Math.min(Ch.xpFor(Ch.MAX_LEVEL), (s.xp?.[k] || 0) + Math.round((ok ? 6 : 3) * mods(s).learn * 10) / 10) };
      if (skill(s, k) > before) notes.push("Your " + k + " is now level " + skill(s, k) + ".");
    }
    return notes;
  }
  function doAct(s, world, act, rng = Math.random, opts = {}) {
    const t0 = s.time, ev = perform(s, world, act, rng, opts);
    if (s.time > t0 && !(s.over && !s.escaped)) { ev.gains = train(s, act, ev.ok); if (ev.enc) ev.gains.push(...train(s, ev.enc, ev.won)); }
    return ev;
  }
  // Put a garment on: it leaves the pack, and whatever it replaces goes back into it.
  function wearIt(s, name) {
    const slot = GARMENTS[name].slot, old = s.worn?.[slot];
    s.gear = (s.gear || []).filter(g => g !== name);
    if (old) s.gear = [...new Set([...s.gear, old])].slice(-8);
    s.worn = { ...s.worn, [slot]: name };
  }
  // Do one non-walking act. Mutates state, rolls with rng. Returns { act, ok, msg, notes }.
  // opts.item names the food to eat (otherwise the best one in the pack).
  function perform(s, world, act, rng, opts) {
    const a = ACTS[act], code = tile(world, s.x, s.y), r = (ok, msg, notes = []) => ({ act, ok, msg, notes });
    if (!a || act === "goto") return r(false, "Unknown action.");
    if (s.over) return r(false, "");
    const forest = code === "F", water = nearTile(world, s.x, s.y, "W"), inv = s.inv;
    // The roll itself carries the luck: the best slice of a success is a stroke of luck (+1 haul, a tick saved on a long job), the worst
    // slice of a failure a mishap (a tick lost). No extra random numbers are drawn.
    let luck = 0;
    const roll = () => {
      const p = chance(s, act, world, opts), u = rng(), ok = u < p;
      luck = ok ? (u < p * CRIT ? 1 : 0) : u > 1 - (1 - p) * CRIT ? -1 : 0;
      return ok;
    };
    const spend = () => { const t = ticksFor(s, act); return advance(s, t + (luck < 0 ? 1 : luck > 0 && t >= 3 ? -1 : 0), "work", rng); };
    const fate = ok => ok ? (luck > 0 ? " A stroke of luck." : "") : luck < 0 ? " Bad luck." : "";
    const f = plenty(s, act, world), bonus = () => luck > 0 ? 1 : 0;
    switch (act) {
      case "forage": {
        if (!atKind(s, world, "forage", s.x, s.y)) return r(false, "Nothing to forage here.");
        const ok = roll(), notes = spend();
        if (!ok) return r(false, "You find nothing edible." + fate(false), notes);
        const n = haul(1 + Math.floor(rng() * 3) + (skill(s, "foraging") >= 4 ? 1 : 0), f) + bonus(), herb = rng() < (code === "M" ? 0.4 : forest ? 0.2 : 0);
        const leaves = code === "F" ? 2 : code === "M" ? 0 : 1; // no dice: foraging among trees turns up more leaves
        inv.berries = Math.min(99, inv.berries + n); if (herb) inv.herbs = Math.min(99, inv.herbs + 1); inv.leaves = Math.min(99, inv.leaves + leaves);
        return r(true, "You gather " + n + " berries" + (herb ? " and a herb" : "") + (leaves ? ", plus " + leaves + " leaves" : "") + "." + fate(true), notes);
      }
      case "fish": {
        if (!water) return r(false, "There is no water next to you.");
        const ok = roll(), notes = spend();
        const n = haul(1, f) + bonus();
        if (ok) stock(s, "fish", n);
        return r(ok, (ok ? (n > 1 ? "You catch " + n + " fish." : "You catch a fish.") : "Nothing bites.") + fate(ok), notes);
      }
      case "hunt": {
        const prey = gameAt(world, s.x, s.y);
        if (!forest && !prey) return r(false, "There is nothing to hunt here.");
        const ok = roll(), notes = spend();
        if (ok) { stock(s, "meat", haul(prey ? 2 : 1, f) + bonus()); if (prey) inv.hides = Math.min(99, inv.hides + 1); return r(true, "You bring down " + (prey ? "a " + prey + " and keep the hide" : "small game") + "." + fate(true), notes); }
        if (prey === "boar") {
          if (rng() >= 0.6) return r(false, "The boar catches your scent and trots off.", notes);
          // It charges: fight if that is the better bet, otherwise run.
          const odds = boarOdds(s), enc = opts?.fight ? "fight" : opts?.flee ? "flee" : odds.fight > odds.flee ? "fight" : "flee", won = rng() < odds[enc], out = r(false, "", notes);
          Object.assign(out, { enc, won });
          if (won && enc === "fight") { stock(s, "meat", haul(3, f)); inv.hides = Math.min(99, inv.hides + 1); out.ok = true; out.msg = "The boar charges. You stand your ground, drive it off and butcher it, keeping the hide."; return out; }
          if (won) { out.msg = "The boar charges. You slip away through the trees."; return out; }
          if (s.injury < MAX_LEVEL) s.injury = level(s.injury + 1 + mods(s).hurt);
          out.msg = enc === "fight" ? "The boar charges. You lose the fight and are hurt." : "The boar charges. You cannot outrun it and are hurt.";
          return out;
        }
        if (rng() < 0.2 && s.injury < MAX_LEVEL) { s.injury = level(s.injury + 1 + mods(s).hurt); return r(false, "The hunt goes wrong and you are hurt.", notes); }
        return r(false, "The game escapes." + fate(false), notes);
      }
      case "chop": {
        if (!forest) return r(false, "You need a forest to gather wood.");
        const ok = roll(), notes = spend();
        const n = haul(2 + (skill(s, "building") >= 4 ? 1 : 0), f) + bonus();
        if (ok) inv.wood = Math.min(99, inv.wood + n);
        return r(ok, (ok ? "You gather " + n + " wood." : "You find no usable wood.") + fate(ok), notes);
      }
      case "drink":
      case "boil": {
        // A boil order (the boil act, or a drink with boil: true) is never swapped for a raw drink: no fire, no drink.
        const src = waterAt(s, world, s.x, s.y), boil = act === "boil" || opts?.boil === true;
        if (!src) return r(false, "There is no water next to you.");
        if (boil && !fireNear(s)) return r(false, "You need a fire next to you to boil water.");
        const boiled = fireNear(s), notes = spend();
        s.thirst = Math.min(MAX_NEED, s.thirst + DRINK);
        const sick = !boiled && rng() < waterRisk(s, src, boiled) && s.illness < MAX_LEVEL;
        if (sick) { s.illness++; const l = learn(s, "boil"); if (l) notes.push(l); }
        const what = boiled ? "You drink boiled " + (src.kind === "lake" ? "water" : src.name) + "." : src.kind === "lake" ? "You drink." : "You drink " + src.name + ".";
        return r(true, what + (sick ? " It makes you ill." : ""), notes);
      }
      case "eat": {
        const want = FOOD.includes(opts?.item) ? opts.item : null, f = want || bestFood(s);
        if (!f) return r(false, "You have nothing to eat.");
        if (inv[f] < 1) return r(false, "You have no " + (f === "cooked" ? "cooked food" : f) + ".");
        if (s.hunger >= MAX_NEED - 5) return r(false, "You are not hungry.");
        const risk = foodRisk(s, f), old = RAW.includes(f) && spoiled(s, f), notes = spend(), gain = EAT[f].gain;
        inv[f]--; s.hunger = Math.min(MAX_NEED, s.hunger + gain);
        const sick = rng() < risk && s.illness < MAX_LEVEL;
        if (sick) { s.illness++; const l = learn(s, "cook"); if (l) notes.push(l); }
        return r(true, "You eat " + (f === "cooked" ? "cooked food" : f === "berries" ? "berries" : (old ? "old raw " : "raw ") + f) + " (+" + gain + " hunger)." + (sick ? (old ? " It had turned and makes you ill." : " The raw food makes you ill.") : ""), notes);
      }
      case "cook": {
        if (!fireNear(s)) return r(false, "You need a fire next to you.");
        if (!raw(s)) return r(false, "You have nothing raw to cook.");
        const n = raw(s), notes = spend();
        inv.cooked = Math.min(99, inv.cooked + n); inv.fish = 0; inv.meat = 0;
        return r(true, "You cook " + n + " portion" + (n > 1 ? "s" : "") + ".", notes);
      }
      case "fire": {
        if (code === "W") return r(false, "You cannot light a fire on water.");
        if (fireNear(s)) return r(false, "A fire is already burning here.");
        if (weatherOf(s) === "storm" && !sheltered(s)) return r(false, "The storm snuffs out your tinder. Build a shelter first.", [learn(s, "storm")].filter(Boolean));
        if (inv.wood < WOOD.fire) return r(false, "You need " + WOOD.fire + " wood.");
        inv.wood -= WOOD.fire;
        const ok = roll(), notes = spend();
        if (!ok) { inv.wood += 1; return r(false, (dry(s) ? "The tinder will not catch. Some wood is wasted." : "The wet wood will not catch. Some wood is wasted.") + fate(false), notes); }
        s.fires = [...(s.fires || []), { x: s.x, y: s.y, until: s.time + FIRE_TICKS }].slice(-6);
        return r(true, "You light a campfire." + fate(true), notes);
      }
      case "stoke": {
        if (!fireNear(s)) return r(false, "There is no fire next to you.");
        if (inv.wood < WOOD.stoke) return r(false, "You need " + WOOD.stoke + " wood.");
        if (!stokeFire(s)) return r(false, "The fire is already burning well.");
        return r(true, "You feed the fire.", spend());
      }
      case "shelter": {
        if (sheltered(s)) return r(false, "You already have a shelter here.");
        if (code === "R") return r(false, "The rocks are too hard to build on.");
        if (code === "M") return r(false, "The swamp is too wet to build on.");
        if (inv.wood < WOOD.shelter) return r(false, "You need " + WOOD.shelter + " wood.");
        inv.wood -= WOOD.shelter;
        const notes = spend();
        s.shelters = [...(s.shelters || []), here(s)].slice(-6);
        return r(true, "You build a shelter.", notes);
      }
      case "sleep": {
        const bare = !sheltered(s) && !bedHere(s), notes = advance(s, a.ticks, "sleep", rng);
        if (bare && !s.over) { s.stiff = s.time + STIFF_TICKS; notes.push("You wake stiff and sore from the bare ground."); }
        return r(true, sheltered(s) ? "You sleep under your shelter." : bedHere(s) ? "You sleep on your bed of leaves." : "You sleep rough.", notes);
      }
      case "bed": {
        if (bedHere(s) || sheltered(s)) return r(false, sheltered(s) ? "Your shelter already has a floor of boughs." : "You already have a bed here.");
        if (code === "R") return r(false, "The rocks are too hard to make a bed on.");
        if (code === "M") return r(false, "The swamp is too wet for a bed.");
        if (code === "W") return r(false, "You cannot make a bed on water.");
        if (inv.leaves < BED.leaves) return r(false, "You need " + BED.leaves + " leaves.");
        inv.leaves -= BED.leaves;
        const notes = spend();
        s.beds = [...(s.beds || []), here(s)].slice(-6);
        return r(true, "You make a bed of leaves.", notes);
      }
      case "make": {
        const g = GARMENTS[opts?.item];
        if (!g || !g.make) return r(false, "You do not know what to make.");
        if (Object.entries(g.make).some(([m, n]) => inv[m] < n)) return r(false, "You need " + Object.entries(g.make).map(([m, n]) => n + " " + m).join(" and ") + " for a " + g.name + ".");
        if (s.worn?.[g.slot] === opts.item || (s.gear || []).includes(opts.item)) return r(false, "You already have a " + g.name + ".");
        for (const [m, n] of Object.entries(g.make)) inv[m] -= n;
        const notes = spend();
        s.gear = [...(s.gear || []), opts.item];
        const worse = GARMENTS[s.worn?.[g.slot]], put = !worse || g.warm + g.rain > worse.warm + worse.rain;
        if (put) { wearIt(s, opts.item); return r(true, "You make a " + g.name + " and put it on.", notes); }
        return r(true, "You make a " + g.name + " and keep it in your pack.", notes);
      }
      case "wear": {
        const g = GARMENTS[opts?.item];
        if (!g) return r(false, "You do not know what to wear.");
        if (s.worn?.[g.slot] === opts.item) return r(false, "You are already wearing the " + g.name + ".");
        if (!(s.gear || []).includes(opts.item)) return r(false, "You do not have a " + g.name + ".");
        const notes = spend();
        wearIt(s, opts.item);
        return r(true, "You put on the " + g.name + ".", notes);
      }
      case "strip": {
        const key = opts?.item, slot = SLOTS.includes(key) ? key : GARMENTS[key]?.slot || "body", name = s.worn?.[slot];
        if (!name || (GARMENTS[key] && name !== key)) return r(false, "You are not wearing that.");
        const notes = spend();
        s.gear = [...new Set([...(s.gear || []), name])].slice(-8); s.worn = { ...s.worn, [slot]: null };
        return r(true, "You take off the " + GARMENTS[name].name + ".", notes);
      }
      case "treat": {
        if (!inv.herbs) return r(false, "You have no herbs.");
        if (!s.injury && !s.illness) return r(false, "You need no treatment.");
        inv.herbs--;
        const notes = spend(), what = s.injury >= s.illness ? "injury" : "illness";
        s[what]--;
        return r(true, "You treat your " + what + ".", notes);
      }
      case "spear": {
        if (s.spear) return r(false, "You already have a spear.");
        if (inv.wood < WOOD.spear) return r(false, "You need " + WOOD.spear + " wood.");
        inv.wood -= WOOD.spear;
        const notes = spend();
        s.spear = true;
        return r(true, "You carve a wooden spear.", notes);
      }
      case "signal": {
        if (code !== "R") return r(false, "A signal fire needs high ground: go to the rocks.");
        if (s.signalDays.includes(dayNum(s.time))) return r(false, "You already lit a signal today.");
        if (inv.wood < WOOD.signal) return r(false, "You need " + WOOD.signal + " wood.");
        inv.wood -= WOOD.signal;
        const notes = spend();
        s.fires = [...(s.fires || []), { x: s.x, y: s.y, until: s.time + SIGNAL_TICKS }].slice(-6);
        s.signalDays = [...s.signalDays, dayNum(s.time)].slice(-ESCAPE_SIGNALS);
        if (s.signalDays.length >= ESCAPE_SIGNALS) { s.escaped = s.over = true; s.cause = "rescued"; return r(true, "A ship answers your third signal. You are rescued!", notes); }
        return r(true, "Your signal fire burns bright (" + s.signalDays.length + "/" + ESCAPE_SIGNALS + ").", notes);
      }
      default: { // wait
        return r(true, "You wait.", spend());
      }
    }
  }

  // ---- Plans ----
  // The AI returns { narration, route: [[x,y],...], steps: [{act, x?, y?}] }. Anything else is dropped. Numbers the AI invents
  // (hp, chances, results) never reach the state: the engine rolls everything itself.
  const MAX_ROUTE = 6, MAX_STEPS = 6, MAX_TICKS = 48, STOP_HP = 0.3;
  // "gather 6 wood" / "fish until I have 3": the act repeats until the pack holds enough (bounded by the time budget).
  const YIELDS = { chop: ["wood"], forage: ["berries", "herbs", "leaves"], fish: ["fish"], hunt: ["meat", "hides"] };
  const MAX_WANT = 30, MAX_REPEAT = 20;
  const wantOf = (act, w) => w && typeof w === "object" && (YIELDS[act] || []).includes(w.item) && isInt(w.n) && w.n >= 1 && w.n <= MAX_WANT ? { item: w.item, n: w.n, total: w.total === true } : null;
  const pt = (w, p) => {
    const x = Array.isArray(p) ? p[0] : p?.x, y = Array.isArray(p) ? p[1] : p?.y;
    return inside(w, x, y) ? [x, y] : null;
  };
  // Hunt stance: fight or flee decides what happens when a boar charges (fight wins if both are given), sneak adds to the shot.
  const huntStance = s => s && typeof s === "object" ? { ...(s.fight === true ? { fight: true } : s.flee === true ? { flee: true } : {}), ...(s.sneak === true ? { sneak: true } : {}) } : {};
  function sanitizePlan(raw, world) {
    const a = raw && typeof raw === "object" ? raw : {};
    const route = (Array.isArray(a.route) ? a.route : []).map(p => pt(world, p)).filter(Boolean).slice(0, MAX_ROUTE);
    const steps = [];
    for (const s of Array.isArray(a.steps) ? a.steps : []) {
      const act = String(typeof s === "string" ? s : s?.act || "").toLowerCase();
      if (!ACTS[act]) continue;
      if (act === "goto") {
        const kind = s && typeof s === "object" ? kindOf(s.to) : null, p = kind ? null : pt(world, s);
        if (kind) steps.push({ act, to: kind }); else if (p) steps.push({ act, x: p[0], y: p[1] });
      }
      else if (act === "eat" && s && typeof s === "object" && FOOD.includes(s.item)) steps.push({ act, item: s.item });
      else if (act === "make" || act === "wear") { const item = s && typeof s === "object" ? String(s.item || "").toLowerCase() : ""; if (GARMENTS[item] && (act === "wear" || GARMENTS[item].make)) steps.push({ act, item }); }
      else if (act === "strip") { const item = s && typeof s === "object" ? String(s.item || "").toLowerCase() : ""; steps.push(SLOTS.includes(item) || GARMENTS[item] ? { act, item } : { act }); }
      else if (act === "boil" || (act === "drink" && s && typeof s === "object" && s.boil === true)) steps.push({ act: "drink", boil: true }); // one meaning: boil, then drink
      else {
        const want = s && typeof s === "object" ? wantOf(act, s.want) : null;
        steps.push({ act, ...(want ? { want } : {}), ...(act === "hunt" ? huntStance(s) : {}) });
      }
      if (steps.length >= MAX_STEPS) break;
    }
    return { narration: typeof a.narration === "string" ? a.narration.trim().slice(0, 600) : "", route, steps };
  }

  // Walk to a tile one step at a time. Returns { ok, msg }. Stops early if you are badly hurt or the time budget runs out.
  function walkTo(s, world, x, y, ctx, events, rng, arrive) {
    const path = findPath(world, s.x, s.y, x, y);
    if (!path) { events.push({ act: "goto", ok: false, msg: "You cannot find a way there.", notes: [] }); return false; }
    const hp0 = s.hp;
    for (const [px, py] of path) {
      const cost = TERRAIN[tile(world, px, py)].cost;
      if (ctx.budget < cost) { events.push({ act: "goto", ok: false, msg: "You stop to get your bearings.", notes: [] }); return false; }
      s.x = px; s.y = py; ctx.budget -= cost; ctx.trail.push([px, py]);
      const notes = advance(s, cost, "move", rng);
      if (notes.length) events.push({ act: "goto", ok: !s.over, msg: "", notes });
      if (s.over) return false;
      discover(s, events);
      if (s.hp < hp0 && s.hp <= s.max * STOP_HP) { events.push({ act: "goto", ok: false, msg: "You stop, in no state to go on.", notes: [] }); return false; }
    }
    events.push({ act: "goto", ok: true, msg: arrive || "You arrive at " + TERRAIN[tile(world, x, y)].name + ".", notes: [] });
    return true;
  }
  // Walk to the nearest tile of a kind. quiet = an act is about to use the spot, so no "already there" line.
  function goKind(s, world, kind, ctx, events, rng, quiet) {
    if (atKind(s, world, kind, s.x, s.y)) { if (!quiet) events.push({ act: "goto", ok: true, msg: "You are already there.", notes: [] }); return true; }
    const t = findNear(world, s, kind);
    if (!t) { events.push({ act: "goto", ok: false, msg: "You find no " + (kind === "forage" ? "good ground" : kind) + " within reach.", notes: [] }); return false; }
    return walkTo(s, world, t[0], t[1], ctx, events, rng, KIND_TEXT[kind]);
  }

  // ---- Prerequisites ----
  // What has to happen before `act` can work: the next { act, why } to do first, or null when nothing is missing (or nothing can be done
  // about it). Called again after every step, so a failed catch or a burnt-out fire is simply planned for again.
  const nearKind = (s, w, kind) => !!findNear(w, s, kind);
  // Where the next meal should come from. After two empty tries at one source, the other is tried.
  function foodSource(s, w, tries, needRaw) {
    const opts = [];
    if (nearKind(s, w, "water")) opts.push("fish");
    if (nearKind(s, w, "game")) opts.push("hunt");
    if (!needRaw && nearKind(s, w, "forage")) {
      // Berries are the quick answer in daylight; in the dark or foul weather a fish is no worse a bet.
      if (!isNight(s.time) || !opts.length) opts.unshift("forage"); else opts.push("forage");
    }
    if (!opts.length) return null;
    return opts[Math.floor(tries / 2) % opts.length];
  }
  const stormy = s => weatherOf(s) === "storm" && !sheltered(s);
  // Walk back to cover you already own: the next step { act: "goto", x, y, why } when a shelter (or, with a second text, a bed) is close, else null.
  function homeGo(s, w, shelterWhy, bedWhy) {
    const t = !sheltered(s) && homeShelter(s, w), b = !t && bedWhy && !bedHere(s) && !sheltered(s) && homeBed(s, w), at = t || b;
    return at ? { act: "goto", x: at[0], y: at[1], why: t ? shelterWhy : bedWhy } : null;
  }
  function prerequisite(s, w, step, tries) {
    const act = step.act, inv = s.inv;
    const wood = (n, what) => inv.wood < n && nearKind(s, w, "forest") ? { act: "chop", why: "You need " + n + " wood for " + what + ", so you gather some first." } : null;
    const food = needRaw => {
      if (s.thirst < 35 && nearKind(s, w, "water")) return { act: "drink", why: "You are parched, so you drink before going on." };
      const src = foodSource(s, w, tries, needRaw), lead = needRaw ? "You have nothing to cook" : "You have nothing to eat";
      if (!src) return null;
      if (src === "forage") return { act: "forage", why: lead + ", so you look for berries." };
      if (!s.spear && (inv.wood >= WOOD.spear || nearKind(s, w, "forest"))) return wood(WOOD.spear, "a spear") || { act: "spear", why: lead + ". A spear will help, so you carve one." };
      return { act: src, why: lead + ", so you " + (src === "fish" ? "try to catch a fish." : "go hunting.") };
    };
    switch (act) {
      case "eat": {
        const f = bestFood(s);
        if (step.item || s.hunger >= MAX_NEED - 5) return null;
        if (!f) return food(false);
        // A cook by habit: raw fish or meat gets cooked first when the character knows better, unless he is starving.
        if ((f === "fish" || f === "meat") && s.hunger >= LOW - 5 && knows(s, "cook")) {
          const lead = "You know raw " + f + " can make you ill, so you ";
          if (nearKind(s, w, "fire")) return { act: "cook", why: lead + "cook it first." };
          if (stormy(s)) return null;
          return wood(WOOD.fire, "a fire") || (inv.wood >= WOOD.fire ? { act: "fire", why: lead + "light a fire to cook it." } : null);
        }
        return null;
      }
      case "drink": {
        // Boiling is asked for (boil: true: always) or done by habit when the character knows better, unless he is desperate for a drink or it is raining.
        if (fireNear(s)) return null;
        const insist = step.boil === true;
        if (!insist && (s.thirst < LOW - 5 || !knows(s, "boil") || raining(s))) return null; // rainwater is clean enough: no kettle by habit
        // A fire that already burns within reach, with water to boil beside it, is used rather than lighting another.
        const lit = findWhere(w, s, (x, y) => atKind(s, w, "fire", x, y) && !!waterAt(s, w, x, y), HOME_RANGE);
        if (lit) return { act: "goto", x: lit[0], y: lit[1], why: "A fire is already burning nearby, so you boil the water there." };
        if (stormy(s)) return !insist ? null : homeGo(s, w, "No fire will light in this storm, so you go back to your shelter first.") || wood(WOOD.shelter + WOOD.fire, "a shelter and a fire") || (inv.wood >= WOOD.shelter ? { act: "shelter", why: "No fire will light in this storm, so you build a shelter first." } : null);
        return wood(WOOD.fire, "a fire to boil water") || (inv.wood >= WOOD.fire ? { act: "fire", why: insist ? "You boil the water first, so you light a fire." : "You know lake water can make you ill, so you light a fire to boil it." } : null);
      }
      case "sleep": {
        // Anyone sleeps in the shelter (or on the bed) he already has when it is close, instead of lying down rough or building a second one.
        const home = homeGo(s, w, "You have a shelter close by, so you go back to it to sleep.", "You have a bed close by, so you go back to it to sleep.");
        if (home) return home;
        if (!knows(s, "bed")) return null;
        const code = tile(w, s.x, s.y);
        if (!sheltered(s) && !bedHere(s) && code !== "R" && code !== "M") return wood(WOOD.shelter, "a shelter") || (inv.wood >= WOOD.shelter ? { act: "shelter", why: "You know bare ground makes for poor rest, so you build a shelter first." } : inv.leaves >= BED.leaves && !bedHere(s) ? { act: "bed", why: "You know bare ground makes for poor rest, so you make a bed of leaves first." } : null);
        const cold = isNight(s.time) || weatherOf(s) !== "clear";
        // A fire that will not last the sleep is fed first (a sleeper cannot stoke it).
        if (cold && inv.wood >= WOOD.stoke && (s.fires || []).some(f => f.until > s.time && Math.abs(f.x - s.x) + Math.abs(f.y - s.y) <= 1 && f.until - s.time <= ACTS.sleep.ticks)) return { act: "stoke", why: "The fire will not last the night, so you feed it before sleeping." };
        return sheltered(s) && !fireNear(s) && cold && !stormy(s) && inv.wood >= WOOD.fire ? { act: "fire", why: "It is cold out, so you light a fire before sleeping." } : null;
      }
      case "wait": return stormy(s) && homeGo(s, w, "A storm is raging, so you go back to your shelter to wait it out.") || (stormy(s) && knows(s, "storm") ? wood(WOOD.shelter, "a shelter") || (inv.wood >= WOOD.shelter ? { act: "shelter", why: "You know better than to wait out a storm in the open, so you build a shelter." } : null) : null);
      case "treat": return !inv.herbs && (s.injury || s.illness) && knows(s, "treat") && nearKind(s, w, "forage") ? { act: "forage", why: "You know the right herbs help, so you look for some first." } : null;
      case "cook":
        if (!raw(s)) return inv.cooked ? null : food(true);
        if (nearKind(s, w, "fire")) return null;
        if (weatherOf(s) === "storm" && !sheltered(s)) return homeGo(s, w, "No fire will light in this storm, so you go back to your shelter first.") || wood(WOOD.shelter + WOOD.fire, "a shelter and a fire") || (inv.wood >= WOOD.shelter ? { act: "shelter", why: "No fire will light in this storm, so you build a shelter first." } : null);
        return wood(WOOD.fire, "a fire") || (inv.wood >= WOOD.fire ? { act: "fire", why: "You need a fire to cook on." } : null);
      case "bed": return inv.leaves < BED.leaves && nearKind(s, w, "forage") ? { act: "forage", why: "You need " + BED.leaves + " leaves for a bed, so you gather some first." } : null;
      case "make": {
        const g = GARMENTS[step.item], lack = g?.make && Object.entries(g.make).find(([m, n]) => inv[m] < n);
        if (!lack) return null;
        if (lack[0] === "leaves") return nearKind(s, w, "forage") ? { act: "forage", why: "You need " + lack[1] + " leaves for a " + g.name + ", so you gather some first." } : null;
        return nearKind(s, w, "game") ? { act: "hunt", why: "You need " + lack[1] + " hide" + (lack[1] > 1 ? "s" : "") + " for a " + g.name + ", so you go hunting." } : null;
      }
      case "stoke": return wood(WOOD.stoke, "the fire");
      case "fire": return fireNear(s) ? null : wood(WOOD.fire, "a fire");
      case "shelter": return sheltered(s) ? null : wood(WOOD.shelter, "a shelter");
      case "spear": return s.spear ? null : wood(WOOD.spear, "a spear");
      case "signal": return s.signalDays.includes(dayNum(s.time)) ? null : wood(WOOD.signal, "a signal fire");
      default: return null;
    }
  }
  const MAX_PREP = 10, PREP_TICKS = 18; // at most this much time is spent getting ready for one step

  const vitals = s => ({ hp: s.hp, hunger: s.hunger, thirst: s.thirst, warmth: s.warmth, energy: s.energy });
  // Execute a sanitized plan. Each event is stamped with t (the clock), at (index in the trail) and v (health and needs) as of the moment
  // it happened, so the UI can play the plan back over time. Mutates state. Returns { events, ticks, stopped, trail } where each event is { act, ok, msg, notes } and trail is the tiles walked, [[x, y], ...] from the start.
  // A failed walk ends the plan (the rest assumed you got there). A failed act only costs time. Plans also end on death, rescue,
  // low health or when the per-command time budget is used up.
  function runPlan(s, world, plan, rng = Math.random) {
    const events = [], start = s.time, ctx = { budget: MAX_TICKS, trail: [[s.x, s.y]] };
    let stopped = null;
    Object.defineProperty(events, "push", { value: ev => Array.prototype.push.call(events, Object.assign(ev, { t: s.time, at: ctx.trail.length - 1, v: vitals(s) })) });
    const todo = [...plan.route.map(([x, y]) => ({ act: "goto", x, y })), ...plan.steps];
    discover(s, events); // a camp right beside you from the start
    const q = {
      WOOD, BED, GARMENTS, fireNear, sheltered,
      hasNear: (s, kind) => !!findNear(world, s, kind),
      travels: (s, act) => !!approach(s, world, act)
    };
    const say = (ok, msg) => events.push({ act: "plan", ok, msg, notes: [] });
    // Carry out one step, doing whatever it needs first. needs = interrupt the work for hunger, thirst, cold or exhaustion.
    function achieve(st, needs) {
      // An explicit order to boil water is never swapped for a plain drink: if no fire can be made, the step is skipped instead.
      if (st.act === "drink" && st.boil && !fireNear(s) && s.inv.wood < WOOD.fire && !nearKind(s, world, "forest")) {
        say(false, "You have no wood and no way to make a fire, so you cannot boil water.");
        return;
      }
      // Do whatever the act needs first (find food, gather wood, light a fire), one engine-chosen step at a time.
      let said = null;
      let t0 = s.time, prep = 0, repeats = 0;
      const want = st.want, goal = want ? (want.total ? want.n : s.inv[want.item] + want.n) : 0;
      if (want && s.inv[want.item] >= goal) { say(true, "You already have " + s.inv[want.item] + " " + want.item + "."); return; }
      for (; !stopped && !s.over; prep++) {
        const tries = prep, pre = tries < MAX_PREP && s.time - t0 < PREP_TICKS ? prerequisite(s, world, st, tries) : null;
        const cur = pre ? { act: pre.act } : st;
        if (needs && pre?.act !== "goto") { const tm = s.time; if (!tend(cur.act, st.act)) break; if (s.time > tm) t0 += s.time - tm; }
        if (pre && pre.why !== said) { said = pre.why; say(true, pre.why); }
        // The next thing to do is to walk to something you already have (your shelter, a burning fire): go, then look again.
        if (pre && pre.act === "goto") {
          if (!walkTo(s, world, pre.x, pre.y, ctx, events, rng, "You arrive at " + (atKind(s, world, "shelter", pre.x, pre.y) ? "your shelter." : atKind(s, world, "bed", pre.x, pre.y) ? "your bed." : "the fire."))) stopped = s.over ? "over" : "walk";
          t0 = s.time; // the walk is not part of the time allowed for getting ready
          continue;
        }
        // Not at the right place for this act (the plan's route was off or missing): walk to the nearest right place first.
        const hold = pre && (st.act === "drink" && cur.act === "fire" && !raining(s) ? "water" : st.act === "treat" && cur.act === "forage" ? "forest" : null);
        const kind = approach(s, world, cur.act) || (hold && !atKind(s, world, hold, s.x, s.y) ? hold : null);
        if (kind && !goKind(s, world, kind, ctx, events, rng, true)) { stopped = s.over ? "over" : "walk"; break; }
        if (ctx.budget < ticksFor(s, cur.act)) { stopped = "time"; break; }
        const hp0 = s.hp, tm0 = s.time, ev = doAct(s, world, cur.act, rng, cur);
        ctx.budget -= s.time - tm0;
        events.push(ev);
        if (!s.over && s.hp < hp0 && s.hp <= s.max * STOP_HP) { stopped = "hurt"; break; }
        if (!pre) {
          if (!want || s.inv[want.item] >= goal || ++repeats >= MAX_REPEAT) break;
          prep = -1; t0 = s.time; // another go, with a fresh allowance for getting ready
        }
      }
      if (want && !s.over && s.inv[want.item] < goal) say(false, "You stop with " + s.inv[want.item] + " of " + goal + " " + want.item + ".");
    }
    // Deal with anything pressing before working on. false = the work has to be dropped.
    function tend(act, goal) {
      for (const need of Pl.pressing(s, act, goal, q)) {
        if (stopped || s.over || (need.key === "energy" && ctx.budget < ACTS.sleep.ticks)) continue;
        say(true, need.say);
        for (let i = 0; i < 3 && s[need.key] < need.enough && !stopped && !s.over; i++) {
          const before = s[need.key];
          achieve(need.step, false);
          if (s[need.key] <= before) break;
        }
        if (need.fail && s[need.key] < LOW && !stopped && !s.over) { say(false, need.fail); stopped = "needs"; }
      }
      return !stopped && !s.over;
    }
    // Gather what the rest of the plan will use up before walking off to use it. skip = steps that trip made unnecessary.
    const skip = new Set();
    function provision(from) {
      for (const { item, total, redundant } of Pl.shortfalls(s, todo.slice(from), q)) {
        if (stopped || s.over) return;
        say(true, "You need " + total + " " + item + " for what you have in mind, so you gather it before setting out.");
        achieve({ act: Pl.MATERIALS[item].act, want: { item, n: total, total: true } }, true);
        if (s.inv[item] >= total) redundant.forEach(st => skip.add(st));
      }
    }
    for (let i = 0; i < todo.length; i++) {
      const st = todo[i];
      if (s.over) break;
      if (i === 0 || st.act === "goto") provision(i);
      if (stopped === "over") stopped = null;
      if (stopped || s.over) break;
      if (skip.has(st)) continue;
      if (st.act === "goto") {
        const ok = st.to ? goKind(s, world, st.to, ctx, events, rng) : walkTo(s, world, st.x, st.y, ctx, events, rng);
        if (!ok) { stopped = s.over ? null : "walk"; break; }
        continue;
      }
      achieve(st, true);
      if (stopped === "over") stopped = null;
      if (stopped) break;
    }
    return { events, ticks: s.time - start, stopped, trail: ctx.trail };
  }

  // ---- Text for the prompt and the UI ----
  const needLabel = v => v >= 80 ? "fine" : v >= 50 ? "okay" : v >= LOW ? "low" : "critical";
  const levelLabel = n => ["none", "mild", "bad", "severe"][level(n)];
  const invText = inv => Object.entries(inv).filter(([, n]) => n > 0).map(([k, n]) => n + " " + k).join(", ") || "nothing";
  function statusText(s, world) {
    const code = tile(world, s.x, s.y), around = neighbours(world, s.x, s.y).map(([x, y]) => TERRAIN[tile(world, x, y)].name);
    return "DAY " + dayNum(s.time) + (isNight(s.time) ? " (night)" : " (day)") + ", weather: " + wx(s).name + ". POSITION " + s.x + "," + s.y + " on " + TERRAIN[code].name + ", next to " + [...new Set(around)].join(", ") + ". "
      + "HP " + s.hp + "/" + s.max + ". hunger " + needLabel(s.hunger) + ", thirst " + needLabel(s.thirst) + ", warmth " + needLabel(s.warmth) + ", energy " + needLabel(s.energy)
      + ". injury " + levelLabel(s.injury) + ", illness " + levelLabel(s.illness) + ". PACK: " + invText(s.inv) + ". "
      + "Wearing: " + (SLOTS.map(k => GARMENTS[s.worn?.[k]]?.name).filter(Boolean).join(", ") || "nothing") + (s.gear?.length ? " (also carrying: " + s.gear.map(g => GARMENTS[g].name).join(", ") + ")" : "") + ", " + wetLabel(s.wet) + (stiff(s) ? ", stiff from the ground" : "") + (overheating(s) ? ", overheating" : "") + ". " + (bedHere(s) ? "A bed of leaves is here. " : "")
      + (gameAt(world, s.x, s.y) ? "There are " + gameAt(world, s.x, s.y) + " tracks here. " : "") + (shoalNear(world, s.x, s.y) ? "Fish shoal in the water here. " : "")
      + (foundCamps(s).length ? "Old camps found (goto remains): " + foundCamps(s).map(c => c.who + "'s at " + c.x + "," + c.y).join("; ") + ". " : "") + (fireNear(s) ? "A fire burns here. " : "") + (sheltered(s) ? "You are in your shelter. " : "") + "Signals lit: " + s.signalDays.length + "/" + ESCAPE_SIGNALS + ".";
  }
  // Short map legend for the prompt: tile codes and where the lake, forests and rocks are (centres only, to keep it small).
  function mapText(world) {
    const { w, h } = size(world), where = code => {
      let n = 0, sx = 0, sy = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (world.rows[y][x] === code) { n++; sx += x; sy += y; }
      return n ? TERRAIN[code].name + " around " + Math.round(sx / n) + "," + Math.round(sy / n) : null;
    };
    return "MAP " + w + "x" + h + " (x right, y down): " + ["W", "F", "R", "S", "M", "H"].map(where).filter(Boolean).join("; ") + ".";
  }

  const api = {
    DAY_LEN, NIGHT_FROM, isNight, dayNum, WEATHER, weatherOfDay, weatherAt, weatherOf, turnNote, daylight, TURN, MAX_NEED, HP_MAX, LOW, RATE, WARM, DMG, MAX_LEVEL, COLLAPSE_TICKS, TERRAIN, FOOD,
    YIELDS, MAX_WANT, ESCAPE_SIGNALS, WOOD, FIRE_TICKS, SIGNAL_TICKS, STOKE_TICKS, FIRE_LOW, stokeFire, EAT, ACTS, ACT_NAMES, MAX_ROUTE, MAX_STEPS, MAX_TICKS, MAX_PATH,
    MAX_CAMPS, MIN_GAP, MAX_GAP, legacyGame, campOf, ageCamp, discover, foundCamps, seeded, animals, gameAt, shoalNear, genWorld, cleanWorld, tile, inside, walkable, nearTile, findPath, KINDS, atKind, findNear, findWhere, homeShelter, homeBed, HOME_RANGE, approach, newGame, cleanState, fireNear, sheltered,
    GARMENTS, SLOTS, BED, STIFF_TICKS, WET, clothes, wetLabel, bedHere, stiff, overheating, restQuality, wearIt, POLLUTION, RAW_RISK, SPOIL_RISK, SPOIL_AFTER, waterAt, waterRisk, sickRisk, foodRisk, stockAge, spoiled, stock, raining,
    vitals, knows, learn, skill, skillOf, ticksFor, FORTUNE, fortune, pace, plenty, strain, boarOdds, weak, dry, train, prerequisite, menuText, chance, tick, advance, doAct, sanitizePlan, runPlan, statusText, mapText, needLabel
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.Survival = api;
})();
