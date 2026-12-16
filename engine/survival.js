// Survival engine: the code owns every number and every roll. The AI only plans.
// One LLM call per player command returns a plan ({ route, steps }) built from ACTS; this module
// validates the plan (sanitizePlan), then executes it tick by tick (runPlan), rolling every chance.
// Loaded by index.html (global `Survival`) and by the tests (CommonJS). No DOM, no network.
(function () {
  "use strict";
  const Ch = typeof module !== "undefined" && module.exports ? require("./character.js") : globalThis.Character;
  const Act = typeof module !== "undefined" && module.exports ? require("./actions.js") : globalThis.Actions;
  const Items = typeof module !== "undefined" && module.exports ? require("./items.js") : globalThis.Items;
  const Cd = typeof module !== "undefined" && module.exports ? require("./conditions.js") : globalThis.Conditions;
  const Mood = typeof module !== "undefined" && module.exports ? require("./mood.js") : globalThis.Mood;
  const Dreams = typeof module !== "undefined" && module.exports ? require("./dreams.js") : globalThis.Dreams;
  const Pl = typeof module !== "undefined" && module.exports ? require("./planner.js") : globalThis.Planner;
  const Sites = typeof module !== "undefined" && module.exports ? require("./sites.js") : globalThis.Sites;
  const mods = s => Ch.mods(s.char);
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const isInt = Number.isInteger;

  // ---- Clock and seasons ----
  // One tick per move, action step or sleep hour. A day is 24 ticks; how many of them are night depends on the season.
  // Seasons are derived from the day count alone (30 days each, a 120-day year, day 1 in spring), so nothing is saved
  // and an old save simply finds itself in whatever season its day falls in. SEASONS is the one table every system
  // reads: nightFrom/dusk/dawn set the daylight length (spring is the old 16:00 night, so the first month plays as
  // before; summer nights are 7 ticks, winter nights 10, and predator exposure, warmth and dark work follow), odds
  // are the weather shares a fresh draw uses that season, temp is the season warmth baseline added to weather chill, garden/yield/forage/fish/hunt are haul and growth
  // multipliers, and eggs is the chance a nest holds eggs when foraged. All numbers are starting values.
  const DAY_LEN = 24, NIGHT_FROM = 16, SEASON_LEN = 30, YEAR_LEN = SEASON_LEN * 4;
  const dayNum = t => Math.floor((t || 0) / DAY_LEN) + 1;
  const SEASON_ORDER = ["spring", "summer", "autumn", "winter"];
  const SEASONS = {
    spring: { name: "spring", icon: "garden", temp: 0.5, nightFrom: 16, dusk: [14, 17], dawn: [21.5, 24], garden: 1, yield: 1, forage: 1, fish: 1, hunt: 1, eggs: 0.75,
      odds: [["clear", 0.48], ["calm", 0.18], ["fog", 0.06], ["rain", 0.12], ["heat", 0.04], ["cold", 0.03], ["storm", 0.04], ["thunder", 0.05]],
      turn: "The season turns: spring is here, and the island greens again." },
    summer: { name: "summer", icon: "sun", temp: 1.5, nightFrom: 17, dusk: [15, 18], dawn: [20.5, 23.5], garden: 1.3, yield: 1.2, forage: 1.15, fish: 1.1, hunt: 1, eggs: 0.55,
      odds: [["clear", 0.42], ["calm", 0.14], ["fog", 0.03], ["rain", 0.06], ["heat", 0.22], ["cold", 0], ["storm", 0.06], ["thunder", 0.07]],
      turn: "The season turns: summer is here, with long days and a hot sun." },
    autumn: { name: "autumn", icon: "leaf", temp: -0.5, nightFrom: 15, dusk: [13.5, 16.5], dawn: [21.75, 24], garden: 0.7, yield: 1, forage: 1.25, fish: 1, hunt: 1.05, eggs: 0.35,
      odds: [["clear", 0.30], ["calm", 0.06], ["fog", 0.16], ["rain", 0.26], ["heat", 0.01], ["cold", 0.10], ["storm", 0.07], ["thunder", 0.04]],
      turn: "The season turns: autumn is here, and winter is on its way. Time to put food by." },
    winter: { name: "winter", icon: "snow", temp: -2, nightFrom: 14, dusk: [13, 16], dawn: [22, 24], garden: 0.35, yield: 0.6, forage: 0.65, fish: 0.8, hunt: 0.85, eggs: 0.15,
      odds: [["clear", 0.30], ["calm", 0.08], ["fog", 0.08], ["rain", 0.14], ["heat", 0], ["cold", 0.26], ["storm", 0.12], ["thunder", 0.02]],
      turn: "The season turns: winter is here, with short days and long, cold nights." }
  };
  const seasonOfDay = day => SEASON_ORDER[Math.floor(((Math.max(1, isInt(day) ? day : 1) - 1) % YEAR_LEN) / SEASON_LEN)];
  const seasonDay = day => ((Math.max(1, isInt(day) ? day : 1) - 1) % SEASON_LEN) + 1; // 1..30 within the season
  const seasonAt = t => seasonOfDay(dayNum(t));
  const seasonOf = s => seasonAt(s?.time);
  const isNight = t => (((t || 0) % DAY_LEN) + DAY_LEN) % DAY_LEN >= SEASONS[seasonAt(t)].nightFrom;

  // Daylight 0 (dark) .. 1 (full day): dusk and dawn each fade over a few hours around the night boundaries,
  // and both move with the season, so a winter afternoon is already dim and a summer evening is still light.
  const ramp = (x, [a, b]) => clamp((x - a) / (b - a), 0, 1);
  function daylight(t) {
    const h = (((t || 0) % DAY_LEN) + DAY_LEN) % DAY_LEN, { dusk, dawn } = SEASONS[seasonAt(t)];
    return h < 12 ? ramp(h + DAY_LEN, dawn) : h < dawn[0] ? 1 - ramp(h, dusk) : ramp(h, dawn);
  }

  // ---- Weather ----
  // One weather per day, derived from the world seed and the day number (day 1 is always clear), so it needs no stored state and the same
  // world always has the same weather. Days come in spells: each day keeps yesterday's weather with chance STAY, else a fresh kind is drawn
  // from WEATHER_ODDS (that transition keeps WEATHER_ODDS as the long-run share of each kind, while spells run a few days). The chain is
  // restarted from the odds every SPELL_BLOCK days, so a day's weather costs at most that many seeded rolls, however far in it is.
  // WEATHER is the one effects table every system reads (through wx(), which blends the numbers over the evening turn):
  //  level  place on the clear -> storm ladder the sky climbs and descends in the turn   chill  warmth a tick on top of day or night
  //  drain  ticks an open fire burns down per tick   work  chance lost on outdoor jobs   wet  wetness a tick in the open
  //  thirst/dry/spoil/rest/pred  multipliers: thirst drain, drying (racks and wet clothes), how fast food ages, sleep energy in the open,
  //  night-predator risk   sight  extra chance lost on jobs that need eyes (forage, hunt, fish)   fire  chance added lighting a fire in
  //  dry weather   bolt  lightning injury chance a tick in the open. A shelter keeps most of it out, as before.
  const WEATHER = {
    clear: { name: "clear", icon: "sun", level: 0, chill: 0, drain: 1, work: 0, wet: 0, thirst: 1, dry: 1, spoil: 1, sight: 0, rest: 1, pred: 1, fire: 0, bolt: 0, start: "The sky clears.", sign: "A clean sunset and a steady breeze" },
    calm: { name: "calm clear", icon: "calm", level: 0, chill: 0.5, drain: 1, work: -0.05, wet: 0, thirst: 0.9, dry: 1.5, spoil: 0.9, sight: 0, rest: 1.15, pred: 1, fire: 0.03, bolt: 0, start: "A calm, golden stillness settles over the island.", sign: "Glass-flat water and birdsong at dusk" },
    overcast: { name: "overcast", icon: "cloud", level: 1, chill: 0, drain: 1, work: 0, wet: 0, thirst: 1, dry: 0.75, spoil: 1, sight: 0.02, rest: 0.95, pred: 1, fire: 0, bolt: 0, start: "Clouds gather.", ease: "The rain stops, but the sky stays grey.", sign: "A flat grey lid of cloud" },
    fog: { name: "fog", icon: "fog", level: 1, chill: -0.5, drain: 1, work: 0.04, wet: 2, thirst: 0.95, dry: 0.5, spoil: 1.05, sight: 0.12, rest: 0.9, pred: 1.5, fire: -0.05, bolt: 0, start: "Fog rolls in off the water and swallows the island.", ease: "The rain thins into fog.", sign: "Mist creeping over the water and sounds gone muffled" },
    drizzle: { name: "drizzle", icon: "drizzle", level: 2, chill: -0.5, drain: 1, work: 0.05, wet: 3, thirst: 1, dry: 0, spoil: 1.05, sight: 0.03, rest: 0.9, pred: 0.9, fire: -0.08, bolt: 0, start: "A light drizzle begins.", ease: "The rain thins to a drizzle.", sign: "A damp wind and low, hurrying cloud" },
    rain: { name: "rain", icon: "rain", level: 3, chill: -1, drain: 2, work: 0.1, wet: 8, thirst: 1, dry: 0, spoil: 1.1, sight: 0.04, rest: 0.85, pred: 0.75, fire: 0, bolt: 0, start: "Rain sets in.", ease: "The storm eases to steady rain.", sign: "Clouds piling up and the air smelling of rain" },
    heat: { name: "heatwave", icon: "heat", level: 0, chill: 1.5, drain: 1, work: 0.03, wet: 0, thirst: 1.5, dry: 2, spoil: 1.4, sight: 0.02, rest: 0.85, pred: 0.75, fire: 0.05, bolt: 0, start: "A heatwave settles over the island; the air shimmers.", sign: "Ants streaming uphill and heat still rising off the rocks at dusk" },
    cold: { name: "cold snap", icon: "snow", level: 0, chill: -2, drain: 1, work: 0, wet: 0, thirst: 0.9, dry: 0.5, spoil: 0.6, sight: 0, rest: 0.85, pred: 0.9, fire: -0.03, bolt: 0, start: "A bitter cold settles over the island.", sign: "A wind with teeth in it and hard, bright stars" },
    storm: { name: "storm", icon: "storm", level: 4, chill: -2, drain: 3, work: 0.2, wet: 14, thirst: 1, dry: 0, spoil: 1.1, sight: 0.06, rest: 0.7, pred: 0.5, fire: 0, bolt: 0, start: "A storm breaks over the island.", sign: "A falling hush, then wind worrying at the trees" },
    thunder: { name: "thunderstorm", icon: "thunder", level: 4, chill: -2, drain: 3, work: 0.22, wet: 14, thirst: 1, dry: 0, spoil: 1.1, sight: 0.08, rest: 0.65, pred: 0.5, fire: 0, bolt: 0.004, start: "Thunder cracks overhead and the sky opens.", sign: "Towering clouds, birds gone quiet and a charge in the air" }
  };
  // The kinds a whole day can have (overcast and drizzle are only the sky turning). WEATHER_ODDS is the spring
  // (mild) table; each season draws from its own shares in SEASONS.
  const WEATHER_DAILY = ["clear", "calm", "fog", "rain", "heat", "cold", "storm", "thunder"];
  const WEATHER_ODDS = SEASONS.spring.odds;
  const WEATHER_STAY = 0.35, SPELL_BLOCK = 30;
  const pickWeather = (r, day) => { let sum = 0; for (const [k, p] of SEASONS[seasonOfDay(day)].odds) { sum += p; if (r < sum) return k; } return "clear"; };
  const weatherCache = new Map(); // a day's weather is asked for constantly (every chance, pace and tick); it never changes
  function weatherOfDay(seed, day) {
    if (!isInt(day) || day <= 1) return "clear";
    const sd = isInt(seed) ? seed : 1, key = sd + ":" + day, hit = weatherCache.get(key);
    if (hit) return hit;
    const start = 2 + Math.floor((day - 2) / SPELL_BLOCK) * SPELL_BLOCK;
    let kind = pickWeather(seeded(sd * 7919 + start * 104729)(), start);
    for (let d = start + 1; d <= day; d++) { const rng = seeded(sd * 7919 + d * 104729); if (rng() >= WEATHER_STAY) kind = pickWeather(rng(), d); }
    if (weatherCache.size > 4096) weatherCache.clear();
    weatherCache.set(key, kind);
    return kind;
  }
  // Weather turns gradually: over the last TURN ticks of a day the sky moves toward tomorrow's weather, one step of the wet ladder at a
  // time. Kinds off the ladder (calm, heat, cold, fog, thunder) take over once they are half arrived and the ladder is at their level,
  // so a heatwave fades through overcast into rain and a thunderstorm builds through rain like a storm does.
  const TURN = 5, LADDER = ["clear", "overcast", "drizzle", "rain", "storm"], OFF_LADDER = ["calm", "heat", "cold", "fog", "thunder"];
  const turnShare = t => clamp((((t || 0) % DAY_LEN) - (DAY_LEN - TURN - 1)) / (TURN + 1), 0, 1);
  function weatherAt(seed, t) {
    const day = dayNum(t), a = weatherOfDay(seed, day), b = weatherOfDay(seed, day + 1), p = turnShare(t);
    if (p === 0 || a === b) return { code: a, chill: WEATHER[a].chill };
    const mix = (x, y) => x + (y - x) * p, level = Math.round(mix(WEATHER[a].level, WEATHER[b].level));
    const special = OFF_LADDER.find(k => WEATHER[k].level === level && mix(a === k ? 1 : 0, b === k ? 1 : 0) >= 0.5);
    return { code: special || LADDER[level], chill: mix(WEATHER[a].chill, WEATHER[b].chill) };
  }
  // The weather code now, and its effects row with every number blended over the turn, for a state s.
  const weatherOf = s => weatherAt(s.wseed, s.time).code;
  const WX_NUM = ["chill", "drain", "work", "wet", "thirst", "dry", "spoil", "sight", "rest", "pred", "fire", "bolt"];
  function wx(s) {
    const day = dayNum(s.time), a = weatherOfDay(s.wseed, day), b = weatherOfDay(s.wseed, day + 1), p = turnShare(s.time), row = { ...WEATHER[weatherOf(s)] };
    if (p > 0 && a !== b) for (const k of WX_NUM) row[k] = WEATHER[a][k] + (WEATHER[b][k] - WEATHER[a][k]) * p;
    row.chill += SEASONS[seasonAt(s.time)].temp; // the season's own warmth, under whatever weather
    return row;
  }
  // What to say when the sky changes from one code to the next.
  const turnNote = (from, to) => from === to ? null : WEATHER[to].level < WEATHER[from].level && WEATHER[to].ease ? WEATHER[to].ease : WEATHER[to].start;
  // Reading tomorrow's sky: the castaway's best guess, rolled once from the seed and the day (the same guess all day, right or wrong).
  // Intuition and an outdoors background make it likelier to be right; nobody is ever certain. The planner and HUD act on the guess,
  // never on the true tomorrow, and no LLM call is involved. Returns { code, name, icon, sure, accuracy, text }.
  function forecast(s) {
    const day = dayNum(s.time), tomorrow = weatherOfDay(s.wseed, day + 1);
    const outdoors = ["survivalist", "hunter"].includes(s.char?.bg) ? 0.1 : 0;
    const skyEdge = isInt(s.omens?.skyUntil) && s.omens.skyUntil > s.time ? 0.1 : 0; // a sky omen (birds, a red sky) sharpens the reading for a day
    const accuracy = clamp(0.45 + 0.09 * (((s.char?.intuition ?? 3)) - 1) + outdoors + skyEdge + ((s.lookouts || []).some(([x, y]) => x === s.x && y === s.y) ? 0.15 : 0), 0.45, 0.95); // a lookout platform reads the sky better
    const rng = seeded((isInt(s.wseed) ? s.wseed : 1) * 31337 + day * 99991 + 7);
    const code = rng() < accuracy ? tomorrow
      : WEATHER_DAILY[(WEATHER_DAILY.indexOf(tomorrow) + 1 + Math.floor(rng() * (WEATHER_DAILY.length - 1))) % WEATHER_DAILY.length];
    const w = WEATHER[code], sure = accuracy >= 0.75, season = seasonOfDay(day + 1), turns = season !== seasonOfDay(day);
    return { code, name: w.name, icon: w.icon, sure, accuracy, season, turns,
      text: w.sign + (sure ? ": tomorrow looks like " : ": tomorrow might bring ") + w.name + "." + (turns ? " The season turns tomorrow: " + season + " begins." : "") };
  }
  // Fallen branches after a storm or thunderstorm: chopping brings in more the day after (derived, nothing saved).
  const windfall = s => ["storm", "thunder"].includes(weatherOfDay(s.wseed, dayNum(s.time) - 1));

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
  // Spots where the island's animals live. Derived from the world (seed + tiles), so nothing is saved and old saves get them too.
  // One table per kind: homes (terrain it lives on), spots (how many on a full-size island), shore (only beside water),
  // hunt (chance added when hunted on its tile; absent = not hunted: crabs are foraged, fish are fished), meat (portions a
  // kill gives before haul and knife), hide/shell/feathers (what else a kill leaves), sign (what the status line reports
  // standing there) and note (the journal's line). Deer, boar and fish come first, so their spots are exactly where they
  // always were; no two animals share a tile.
  const ANIMALS = {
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
  function animals(world) {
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
  const animalAt = (world, x, y) => animals(world).find(a => a.x === x && a.y === y)?.kind || null;
  const gameAt = (world, x, y) => { const k = animalAt(world, x, y); return k && ANIMALS[k].hunt != null ? k : null; };
  const shoalNear = (world, x, y) => animals(world).some(a => a.kind === "fish" && Math.abs(a.x - x) + Math.abs(a.y - y) === 1);

  // ---- Depletion ----
  // Ground, trees, shoals and game run out. Each success takes one unit from that tile; a unit grows back every `back` ticks. Saved as
  // s.used = { "act:x,y": [units taken, time of the last take] }, so nothing needs updating per tick.
  const STOCKS = { forage: { cap: 4, back: 12 }, chop: { cap: 6, back: 16 }, fish: { cap: 6, back: 8 }, hunt: { cap: 3, back: 24 }, gather: { cap: 6, back: 48 }, dig: { cap: 6, back: 48 } };
  const MAX_USED = 200;
  const usedAt = (s, act, x, y) => {
    const u = s.used?.[act + ":" + x + "," + y];
    return u ? Math.max(0, u[0] - Math.max(0, s.time - u[1]) / STOCKS[act].back) : 0;
  };
  const spent = (s, act, x, y) => !!STOCKS[act] && usedAt(s, act, x, y) > STOCKS[act].cap - 1; // not a whole unit left
  // 0 while at least half is left, up to 0.5 as the last of it goes: thinner pickings before it runs out.
  const thinned = (s, act, x = s.x, y = s.y) => STOCKS[act] ? Math.max(0, usedAt(s, act, x, y) / STOCKS[act].cap - 0.5) : 0;
  function take(s, act, x = s.x, y = s.y) {
    if (!STOCKS[act]) return;
    const used = { ...s.used, [act + ":" + x + "," + y]: [usedAt(s, act, x, y) + 1, s.time] };
    const keys = Object.keys(used);
    if (keys.length > MAX_USED) for (const k of keys.sort((a, b) => used[a][1] - used[b][1]).slice(0, keys.length - MAX_USED)) delete used[k];
    s.used = used;
  }
  const cleanUsed = (v, time) => Object.fromEntries(Object.entries(v && typeof v === "object" ? v : {})
    .filter(([k, u]) => /^(forage|chop|fish|hunt|gather|dig):\d+,\d+$/.test(k) && Array.isArray(u) && Number.isFinite(u[0]) && u[0] > 0 && isInt(u[1]))
    .slice(-MAX_USED).map(([k, u]) => [k, [Math.min(u[0], 20), clamp(u[1], 0, time)]]));
  const SPENT_MSG = { forage: "This patch is picked clean.", chop: "There is no loose wood left here.", fish: "This stretch is fished out.", hunt: "The game has moved off from here.", gather: "There are no loose stones left here.", dig: "The clay here is dug out." };

  // ---- Targets by kind ----
  // The AI (or a tap) names a kind of place; the engine finds the nearest tile that fits, so nobody has to guess coordinates.
  // water = a land tile with water next to it (where you can fish and drink); fire = next to a burning fire; forage = grass or forest.
  const KIND_TEXT = {
    water: "You make your way to the water's edge.", forest: "You head into the trees.", rocks: "You climb up to the rocks.",
    sand: "You head to the sand.", grass: "You head to open grass.", fire: "You go back to the fire.", shelter: "You return to your shelter.", remains: "You make your way to the old camp.", rack: "You go to the drying rack.",
    swamp: "You wade into the swamp.", hills: "You climb into the hills.",
    fishing: "You look for a place to fish.", forage: "You look for a place to forage.", game: "You follow the tracks.", drink: "You make your way to the water's edge.", bed: "You go back to your bed of leaves.", stones: "You look for loose stones.",
    crabs: "You make your way to where the crabs scuttle.", nest: "You look for a bird's nest.", turtle: "You follow the turtle's trail in the sand.",
    trap: "You go to check your trap.", snare: "You look for a good place for a snare.", fishtrap: "You look for a good place for a fish trap.",
    wreck: "You make your way to the wreck.", cave: "You make your way to the cave.", spring: "You make your way to the spring.", site: "You make your way there.",
    hut: "You return to your hut.", storage: "You go to the storage pit.", firepit: "You go to the stone firepit.", lookout: "You go to the lookout platform.", garden: "You go to the garden plot.", bench: "You go to your workbench.", clay: "You look for clay to dig.",
    upgradable: "You return to your shelter.", storageroom: "You go to the storage pit.", storagefull: "You go to the storage pit.", gardenempty: "You go to the garden plot.", gardenripe: "You go to the garden plot.", shore: "You make your way to the shore.", raft: "You go to your raft.", dog: "You go to the dog."
  };
  const KINDS = ["water", "forest", "rocks", "sand", "grass", "swamp", "hills", "fire", "shelter", "remains", "rack", "trap", "wreck", "cave", "spring", "hut", "storage", "firepit", "lookout", "garden", "bench", "raft", "dog"]; // what a plan may ask for (forage, game, the trap spots and any site are internal)
  const KIND_ALIAS = { lake: "water", shore: "water", river: "water", pond: "water", woods: "forest", trees: "forest", rock: "rocks", beach: "sand", camp: "shelter", ruins: "remains", grave: "remains", "old camp": "remains", campfire: "fire", marsh: "swamp", bog: "swamp", hill: "hills", "drying rack": "rack", traps: "trap", snare: "trap", fishtrap: "trap", "fish trap": "trap", shipwreck: "wreck", boat: "wreck", cavern: "cave", "storage pit": "storage", chest: "storage", storehouse: "storage", pit: "storage", "fire pit": "firepit", hearth: "firepit", platform: "lookout", tower: "lookout", plot: "garden", "garden plot": "garden", workbench: "bench", "work bench": "bench", "my raft": "raft", puppy: "dog", companion: "dog" };
  const kindOf = v => { const k = String(v || "").trim().toLowerCase(); return KINDS.includes(k) ? k : KIND_ALIAS[k] || null; };
  // Sites (sites.js) are placed by the seed; the state only remembers seen and looted. A site he has
  // not found yet is not a place he can be sent to, so the kinds below ask for seen first: nobody
  // beelines to a wreck he has never laid eyes on. Standing on one is another matter (waterAt,
  // sheltered): he is there, found or not.
  const siteState = (s, k) => s.sites?.[k] || {};
  const seenSite = (s, k) => siteState(s, k).seen === true;
  const atSite = (w, kind, x, y) => { const p = Sites.siteOf(w, kind); return !!p && p.x === x && p.y === y; };
  // Does tile (x, y) meet the kind, for state s?
  function atKind(s, w, kind, x, y) {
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
  const homeShelter = (s, w, ok) => findWhere(w, s, (x, y) => atKind(s, w, "hut", x, y) && (!ok || ok(x, y)), HOME_RANGE) || findWhere(w, s, (x, y) => atKind(s, w, "shelter", x, y) && (!ok || ok(x, y)), HOME_RANGE); // a hut is home first
  const homeBed = (s, w) => findNear(w, s, "bed", HOME_RANGE);

  // ---- Clothing, wetness and beds ----
  // A garment fills one slot and has warm (the share of cold it keeps out) and rain (the share of rain it sheds). Heavy warm clothes
  // make a hot, clear midday uncomfortable. Everyone starts in what their background wears; the rest is made from leaves and hides.
  // life is wear in ticks (s.wear[k] counts down while worn, faster at work and in foul weather): at a quarter left or less it keeps
  // only half the cold and rain out, and it never falls apart to nothing, so he is never left naked mid-storm. Repair restores it.
  const GARMENTS = {
    shirt: { name: "shirt", slot: "body", warm: 0.08, rain: 0.05, life: 480 },
    suit: { name: "office suit", slot: "body", warm: 0.12, rain: 0.05, life: 480 },
    scrubs: { name: "scrubs", slot: "body", warm: 0.06, rain: 0.02, life: 384 },
    jacket: { name: "jacket", slot: "body", warm: 0.25, rain: 0.4, life: 960 },
    oilskin: { name: "oilskin coat", slot: "body", warm: 0.18, rain: 0.7, life: 960 },
    leafcloak: { name: "leaf cloak", slot: "body", warm: 0.15, rain: 0.35, life: 336, make: { leaves: 6 } },
    feathercloak: { name: "feather cloak", slot: "body", warm: 0.22, rain: 0.45, life: 720, make: { feathers: 6, leaves: 2 } },
    hidecoat: { name: "hide coat", slot: "body", warm: 0.35, rain: 0.55, life: 960, make: { hides: 3 } },
    hidecap: { name: "hide cap", slot: "head", warm: 0.1, rain: 0.2, life: 720, make: { hides: 1 } }
  };
  const SLOTS = ["body", "head"], MAX_WARM = 0.6, MAX_RAIN = 0.8, HEAVY = 0.3;
  const BED = { leaves: 4 }, STIFF_TICKS = 12, SNUG = 1.15, HUT_REST = 1.3; // SNUG: a bed inside a shelter; a bed in a hut (HUT_REST) is the best rest there is
  const WET = { dryFire: 12, dryCover: 5, dryClear: 5, dryDamp: 2, chill: 100, sick: 0.04 }; // wetness per tick; WET.chill = wetness per point of chill
  // How much of its protection a garment still gives: full until a quarter of its wear is left, then half (never none).
  // No wear recorded (a state built by hand, an old save before cleanState fills it) counts as unworn.
  const wearFactor = (s, k) => GARMENTS[k] && isInt(s.wear?.[k]) && s.wear[k] <= GARMENTS[k].life / 4 ? 0.5 : 1;
  const clothes = s => {
    let warm = 0, rain = 0;
    for (const slot of SLOTS) { const k = s.worn?.[slot], g = GARMENTS[k]; if (g) { const f = wearFactor(s, k); warm += g.warm * f; rain += g.rain * f; } }
    return { warm: Math.min(MAX_WARM, warm), rain: Math.min(MAX_RAIN, rain) };
  };
  // ---- Tools ----
  // s.tools[k] is uses left: null = never had one, 0 = broken (he knows the tool, so the planner remakes it), above 0 = in hand.
  // A use is one attempt at the job the tool helps with, win or lose, so the bonus is there for the last use and gone after it.
  // repair costs about half the recipe and restores full uses, but only before it breaks; a broken tool is made again.
  // bench: making (and mending) it needs a workbench to stand at (expansion F). The four old tools and the
  // sewing kit are hand work anywhere, so the early game is unchanged; the advanced tools are bench work.
  const TOOLS = {
    spear: { name: "spear", icon: "spear", uses: 20, make: { wood: 1 }, repair: { leaves: 1 }, info: "better fishing and hunting, and a boar fight" }, // mended with a leaf binding, cheaper than a new shaft
    axe: { name: "stone axe", icon: "axe", uses: 30, make: { stones: 2, wood: 1 }, repair: { stones: 1 }, info: "chop brings in one more wood" },
    knife: { name: "stone knife", icon: "knife", uses: 40, make: { stones: 2 }, repair: { stones: 1 }, info: "a kill gives one more meat, and a deer or boar one more hide" },
    line: { name: "fishing line", icon: "line", uses: 15, make: { leaves: 4, wood: 1 }, repair: { leaves: 2 }, info: "fishing is 15% likelier to catch" },
    hammer: { name: "hammer", icon: "hammer", uses: 30, make: { wood: 2, stones: 1 }, repair: { wood: 1 }, bench: true, info: "building work goes two ticks faster" },
    saw: { name: "saw", icon: "saw", uses: 25, make: { wood: 1, stones: 2 }, repair: { stones: 1 }, bench: true, info: "chop also saws 2 planks and one more wood" },
    shovel: { name: "shovel", icon: "shovel", uses: 30, make: { wood: 2, stones: 1 }, repair: { wood: 1 }, bench: true, info: "dig clay twice as fast and twice as much; a storage pit or garden is dug two ticks faster" },
    rod: { name: "fishing rod", icon: "rod", uses: 20, make: { wood: 2, leaves: 2 }, repair: { leaves: 1 }, bench: true, info: "fishing is 25% likelier to catch, better than a line" },
    bow: { name: "bow", icon: "bow", uses: 25, make: { wood: 2, leaves: 2 }, repair: { leaves: 1 }, bench: true, info: "hunt from a distance with arrows: likelier, and nothing charges or bites" },
    needle: { name: "sewing kit", icon: "needle", uses: 25, make: { feathers: 1, leaves: 2 }, repair: { leaves: 1 }, info: "garments cost half to sew and half to mend" },
    mortar: { name: "mortar", icon: "mortar", uses: 20, make: { stones: 2, wood: 1 }, repair: { stones: 1 }, bench: true, info: "grind 2 herbs into medicine that treats injury and illness together" }
  };
  const emptyTools = () => Object.fromEntries(Object.keys(TOOLS).map(k => [k, null]));
  const BUILD_ACTS = ["shelter", "rack", "hut", "storage", "firepit", "lookout", "garden", "bench"]; // the jobs a hammer speeds (and wears on)
  const TOOL_FOR = { fish: ["spear", "line", "rod"], hunt: ["spear", "knife", "bow"], chop: ["axe", "saw"], dig: ["shovel"],
    ...Object.fromEntries(BUILD_ACTS.map(a => [a, a === "storage" || a === "garden" ? ["hammer", "shovel"] : ["hammer"]])) }; // the jobs each tool is used (and worn) on
  const toolUses = (s, k) => isInt(s.tools?.[k]) ? clamp(s.tools[k], 0, TOOLS[k].uses) : k === "spear" && s.spear === true ? TOOLS.spear.uses : null;
  const hasTool = (s, k) => toolUses(s, k) > 0;
  const toolKnown = (s, k) => toolUses(s, k) !== null;
  const toolNearly = (s, k) => { const u = toolUses(s, k); return u > 0 && u <= Math.ceil(TOOLS[k].uses / 4); };
  // Spend one use. Returns a note when it breaks or crosses into nearly worn out, else null.
  function useTool(s, k) {
    if (!hasTool(s, k)) return null;
    s.tools = { ...emptyTools(), ...s.tools, [k]: toolUses(s, k) - 1 };
    delete s.spear;
    const left = s.tools[k];
    return left === 0 ? "Your " + TOOLS[k].name + " breaks." : left === Math.ceil(TOOLS[k].uses / 4) ? "Your " + TOOLS[k].name + " is nearly worn out." : null;
  }
  // What mending a tool or garment costs, or null when there is nothing to mend. Garments: half the sewing, or leaves to patch
  // clothes he did not make. A broken tool (0 uses) cannot be mended; it is made again at full recipe cost.
  // What sewing a garment costs this castaway: a sewing kit in hand halves every material (never below one).
  const garmentMake = (s, k) => { const g = GARMENTS[k]; if (!g?.make) return null;
    return hasTool(s, "needle") ? Object.fromEntries(Object.entries(g.make).map(([m, n]) => [m, Math.max(1, Math.ceil(n / 2))])) : { ...g.make }; };
  function repairCost(s, item) {
    if (TOOLS[item]) { const u = toolUses(s, item); return u > 0 && u < TOOLS[item].uses ? TOOLS[item].repair : null; }
    const g = GARMENTS[item];
    if (!g || !(s.worn?.[g.slot] === item || (s.gear || []).includes(item)) || !isInt(s.wear?.[item]) || s.wear[item] >= g.life) return null;
    const cost = g.make ? Object.fromEntries(Object.entries(g.make).map(([m, n]) => [m, Math.ceil(n / 2)])) : { leaves: 2 };
    return hasTool(s, "needle") ? Object.fromEntries(Object.entries(cost).map(([m, n]) => [m, Math.max(1, Math.ceil(n / 2))])) : cost; // the kit halves mending too
  }
  // The tool work a job needs first: [{ tool, step }] for a known tool that is broken (remake) or nearly worn out (repair).
  // A tool he has never had is not made unasked here; the spear has its own learning rule (wantsSpear).
  const toolWork = (s, act) => (TOOL_FOR[act] || []).filter(k =>
    !(act === "fish" && k === "line" && toolKnown(s, "rod")) && // a rod replaces the line, broken or not
    !(act === "hunt" && k === "spear" && hasTool(s, "bow") && s.inv?.arrows > 0)).flatMap(k => // bow shots do not wear the spear
    toolUses(s, k) === 0 ? [{ tool: k, name: TOOLS[k].name, step: k === "spear" ? { act: "spear" } : { act: "make", item: k }, cost: TOOLS[k].make }]
      : toolNearly(s, k) ? [{ tool: k, name: TOOLS[k].name, step: { act: "repair", item: k }, cost: TOOLS[k].repair }] : []);
  const wetLabel = w => w >= 60 ? "soaked" : w >= 25 ? "wet" : w >= 8 ? "damp" : "dry";
  // Beds sit on a tile like shelters do.
  const bedHere = s => (s.beds || []).includes(s.x + "," + s.y);

  // ---- Buildings (expansion E) ----
  // One table drives recipes, caps, ground and craft text. A hut is an upgraded shelter (its tile stays in
  // shelters, and also in huts); the rest stand on a tile like a rack. Saved additively (huts, stores,
  // firepits, lookouts, gardens), so an old save simply has none. All numbers are starting values.
  const BUILDINGS = {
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
  const FIRE_LEVELS = [
    { name: "campfire", ticks: 20, drainShare: 1, stoke: 10 },
    { name: "stone firepit", ticks: 30, drainShare: 0.5, stoke: 12 },
    { name: "clay hearth", ticks: 45, drainShare: 0.25, stoke: 15, make: { clay: 4, bricks: 2 } },
    { name: "stone fireplace", ticks: 65, drainShare: 0, stoke: 20, make: { bricks: 4, stones: 4, planks: 2 } }
  ];
  const fireLevelAt = (s, x, y) => { const p = (s.firepits || []).find(([a, b]) => a === x && b === y); return p ? clamp(isInt(p[2]) ? p[2] : 1, 1, 3) : 0; };
  // Worked materials pay a building's shares: planks stand in for wood, clay bricks for stones, rope lashes
  // where leaves would bind, each spent first.
  const buildHave = (inv, m) => (inv[m] || 0) + (m === "wood" ? inv.planks || 0 : m === "stones" ? inv.bricks || 0 : m === "leaves" ? inv.rope || 0 : 0);
  const canPayBuild = (inv, recipe) => Object.entries(recipe).every(([m, n]) => buildHave(inv, m) >= n);
  function payBuild(inv, recipe) {
    for (const [m, n] of Object.entries(recipe)) {
      let left = n;
      if (m === "wood" || m === "stones" || m === "leaves") { const sub = m === "wood" ? "planks" : m === "stones" ? "bricks" : "rope", take = Math.min(left, inv[sub] || 0); inv[sub] -= take; left -= take; }
      inv[m] -= left;
    }
  }
  const STORE_CAP = 12, STORE_RATE = 0.5; // portions a pit holds; stored food ages at this share of the pack rate
  const GROW_TICKS = 72, GARDEN_YIELD = 5, PLANT_BERRIES = 2, OVERRIPE = 96; // plant to ripe, berries back, ticks ripe before the crop rots
  const hutHere = s => (s.huts || []).includes(s.x + "," + s.y);
  const storeAt = (s, x, y) => (s.stores || []).find(t => t.x === x && t.y === y) || null;
  const firepitAt = (s, x, y) => (s.firepits || []).some(([a, b]) => a === x && b === y);
  const lookoutAt = (s, x, y) => (s.lookouts || []).some(([a, b]) => a === x && b === y);
  const lookoutHere = s => lookoutAt(s, s.x, s.y);
  const gardenAt = (s, x, y) => (s.gardens || []).find(t => t.x === x && t.y === y) || null;
  const storedCount = t => Object.values(t?.food || {}).reduce((n, list) => n + list.reduce((m, b) => m + b[0], 0), 0);
  const storedFood = s => (s.stores || []).reduce((n, t) => n + storedCount(t), 0);
  const gardenRipe = (s, t) => !!t && t.planted != null && s.time >= t.done;
  const gardenYield = s => Math.max(1, Math.round(GARDEN_YIELD * SEASONS[seasonOf(s)].yield)); // a summer crop gives more, a winter one less
  const benchAt = (s, x, y) => (s.benches || []).some(([a, b]) => a === x && b === y);
  const benchHere = s => benchAt(s, s.x, s.y);
  // A lit torch is carried fire: s.torchUntil is when it burns out (0 = none lit). It lights the dark like a
  // small fire and keeps predators at a quarter of their risk, but rain and sleep put it out (tick()).
  const TORCH_TICKS = 10;
  const torchLit = s => isInt(s.torchUntil) && s.torchUntil > s.time;
  // The raft (expansion H): three bench-made parts assembled on the shore, hull 0..100. Launching is the
  // alternate ending: the odds ride on the sea (weather) and the supplies aboard, a sound hull helps, and
  // failure is usually a washing-back; only foul weather makes being lost at sea likely. Signal fires stay
  // the safe road: slower, dearer in wood, but nobody drowns lighting one.
  const RAFT_PARTS = 3, RAFT_SEA = { calm: 0.5, clear: 0.45, overcast: 0.4, heat: 0.4, cold: 0.35, fog: 0.3, drizzle: 0.3, rain: 0.18, storm: 0.05, thunder: 0.05 };
  const RAFT_LOST = { storm: 0.35, thunder: 0.35, rain: 0.2, drizzle: 0.12, fog: 0.12 };
  const raftHere = s => !!s.raft && s.raft.x === s.x && s.raft.y === s.y;
  // Food and clean water he would take aboard, capped: each portion or drink steadies the odds a little.
  const raftSupplies = s => Math.min(4, FOOD.filter(k => !Items[k].eat.cooksTo).reduce((n, k) => n + (s.inv?.[k] || 0), 0)) + Math.min(4, carried(s).clean);
  function raftOdds(s) {
    if (!s.raft) return 0;
    const sea = RAFT_SEA[weatherOf(s)] ?? 0.4;
    return clamp((sea + 0.03 * raftSupplies(s)) * (0.5 + 0.5 * clamp(s.raft.hull, 0, 100) / 100), 0.02, 0.85);
  }
  const raftLostOdds = s => clamp((RAFT_LOST[weatherOf(s)] ?? 0.08) - 0.01 * raftSupplies(s), 0.02, 0.5);

  // ---- State ----
  // Everything about items comes from items.js.
  const FOOD = Object.keys(Items).filter(k => Items[k].eat).sort((a, b) => Items[a].eat.order - Items[b].eat.order);
  const emptyInv = () => Object.fromEntries(Object.keys(Items).map(k => [k, 0]));
  const RAW = Object.keys(Items).filter(k => Items[k].eat?.cooksTo);
  // Food that rots is kept in batches: batches[k] = [[count, time stocked], ...] oldest first, at most MAX_BATCHES (the two oldest merge,
  // keeping the older time, so a new catch never inherits an old stock's age and an old one is never freshened by topping up).
  // inv[k] stays the total; stock() and unstock() below keep the two in step.
  const PERISH = Object.keys(Items).filter(k => Items[k].life);
  // Combined-ingredient recipes (brainstorm 3), cooked by the `cook` act with the recipe named
  // ({"act":"cook","item":"stew"}); plain cook still cooks all raw food. One entry per meal item in
  // items.js (gain, life, thirst/warmth/care/wellFed live there): needs are pack ingredients, spent
  // oldest-batch-first; alt is a choice of ingredient sets (the one he can most nearly make is used);
  // water is drinks of water (carried dirty counts: it boils in the pot; else a source underfoot);
  // vessel needs a pot or bamboo flask to boil in (a clay pot is the proper tool: soup and tea will
  // not brew in a shell, and dirty water is made safe by the cooking). Trail mix needs no fire.
  const RECIPES = {
    stew: { name: "stew", needs: { meat: 1, berries: 1 }, fire: true, info: "1 meat and 1 berries at a fire; +62 hunger and a long well-fed feeling" },
    soup: { name: "soup", alt: [{ fish: 1, herbs: 1 }, { crab: 1, herbs: 1 }], water: 1, fire: true, vessel: true, info: "1 fish or crab, 1 herbs and water, boiled in a pot or flask at a fire; +52 hunger, +20 thirst, and kind to the ill" },
    jam: { name: "berry jam", needs: { berries: 2, salt: 1 }, fire: true, info: "2 berries and 1 salt at a fire; keeps about fifteen days" },
    trailmix: { name: "trail mix", needs: { dried: 1, berries: 1 }, fire: false, info: "1 dried food and 1 berries mixed in the pack, no fire; +46 hunger, keeps about ten days" },
    tea: { name: "herb tea", needs: { herbs: 1 }, water: 1, fire: true, vessel: true, info: "1 herbs and water, boiled in a pot or flask at a fire; +30 thirst and a remedy for illness" }
  };
  // The ingredient set a recipe would use from this pack: for alt recipes, a set he can make, else
  // the one he is closest to (most ingredients in hand, first wins ties).
  function recipeNeeds(s, k) {
    const d = RECIPES[k]; if (!d) return null;
    if (d.needs) return d.needs;
    const score = set => Object.entries(set).reduce((n, [m, c]) => n + Math.min(s.inv?.[m] || 0, c), 0);
    return [...d.alt].sort((a, b) => score(b) - score(a))[0];
  }
  // What a recipe still lacks from the pack alone (water and fire are the act's own checks):
  // [{ item, n }] missing, empty when the ingredients are all in hand.
  const recipeMissing = (s, k) => Object.entries(recipeNeeds(s, k) || {})
    .filter(([m, c]) => (s.inv?.[m] || 0) < c).map(([item, c]) => ({ item, n: c - (s.inv?.[item] || 0) }));
  const canRecipe = (s, k) => !!RECIPES[k] && !recipeMissing(s, k).length;
  const MAX_BATCHES = 4, MAX_RACKS = 3, DRY_TICKS = 24, SMOKE_TICKS = 8;
  const emptyBatches = () => Object.fromEntries(PERISH.map(k => [k, []]));
  const startWear = c => ({ body: Ch.BACKGROUNDS[c.bg]?.wear in GARMENTS ? Ch.BACKGROUNDS[c.bg].wear : "shirt", head: null });
  // Night predators (below, by boarOdds): sign is the day the warning tracks were found (0 = not yet), met whether one has
  // closed in, last the tick of the latest encounter (the painter's eyes). A save from before predators has seen no sign.
  const emptyPredators = () => ({ sign: 0, met: false, last: null });
  const cleanPredators = (v, time) => ({
    sign: isInt(v?.sign) && v.sign > 0 ? Math.min(v.sign, dayNum(time)) : 0,
    met: v?.met === true,
    last: isInt(v?.last) && v.last >= 0 ? Math.min(v.last, time) : null
  });
  function newGame(world, char) {
    const [x, y] = world.start, c = Ch.clean(char), max = HP_MAX + Ch.mods(c).hp, worn = startWear(c);
    return {
      v: 1, x, y, time: 0, hp: max, max, char: c, xp: Ch.startXp(c), lessons: Ch.cleanLessons(), wseed: isInt(world.seed) ? world.seed : 1,
      hunger: 80, thirst: 80, warmth: 80, energy: 90, injury: 0, illness: 0, sick: Cd.emptySick(),
      inv: emptyInv(), batches: emptyBatches(), water: { clean: 0, dirty: 0, risk: 0 }, tools: emptyTools(), fires: [], shelters: [], beds: [], racks: [], drying: [], traps: [], huts: [], stores: [], firepits: [], lookouts: [], gardens: [], benches: [], sites: Sites.emptySites(), predators: emptyPredators(), signalDays: [], mirrorDay: 0, legacyGift: null, camps: [], used: {}, torchUntil: 0, raft: null, dog: emptyDog(world.seed),
      debt: Cd.emptyDebt(), mood: Mood.START, effects: [], meals: [], lastRest: null, milestones: [], omens: Dreams.emptyOmens(), wet: 0, worn, wear: { [worn.body]: GARMENTS[worn.body].life }, gear: [], stiff: 0, campTry: 0, dressTry: 0, healTry: 0,
      over: false, escaped: false, cause: null
    };
  }
  // Tools from a save or a camp's loot: uses left per tool, validated. A pre-tools save (or loot) has spear: true, which
  // becomes a spear at full uses; anything else unreadable is a tool never had.
  const cleanTools = v => Object.fromEntries(Object.keys(TOOLS).map(k =>
    [k, isInt(v?.tools?.[k]) ? clamp(v.tools[k], 0, TOOLS[k].uses) : k === "spear" && v?.spear === true ? TOOLS.spear.uses : null]));
  // Garment wear from a save or loot, for the garments actually owned: clamped to the garment's life, full when unrecorded.
  const cleanWear = (v, owned) => Object.fromEntries(owned.filter(k => GARMENTS[k]).map(k =>
    [k, isInt(v?.[k]) ? clamp(v[k], 0, GARMENTS[k].life) : GARMENTS[k].life]));
  // ---- Remains of earlier castaways (permadeath with legacy) ----
  // When a permadeath castaway dies, a later one can wash up on the same island days to months afterwards. The dead one's camp is still out
  // there: fires are long dead, beds have rotted, shelters have mostly come down (each leaves a little wood), food has spoiled, but hides,
  // clothes, tools and some dry wood survive. A camp is found by walking next to it; its journal and remains come with it.
  const MAX_CAMPS = 4, MIN_GAP = 3, MAX_GAP = 150, SHELTER_LIFE = 60, WOOD_LIFE = 150;
  const cleanLoot = v => {
    const gear = [...new Set(Array.isArray(v?.gear) ? v.gear : [])].filter(g => typeof g === "string" && Object.hasOwn(GARMENTS, g)).slice(0, 8);
    return {
      inv: Object.fromEntries(Object.keys(emptyInv()).map(k => [k, isInt(v?.inv?.[k]) ? clamp(v.inv[k], 0, 99) : 0]).filter(([, n]) => n > 0)),
      gear, wear: cleanWear(v?.wear, gear), tools: cleanTools(v)
    };
  };
  // A predecessor's strongest skill (their journal's lesson at the grave), and what a new castaway
  // inherits of it: a quarter of the top two skills' xp, capped at level 3, never below the new
  // background's own start. Bounded on purpose: a head start, not a second life at full strength.
  const bestSkill = xp => Ch.SKILLS.map(k => [k, Number.isFinite(xp?.[k]) ? xp[k] : 0]).sort((a, b) => b[1] - a[1])[0][0];
  const INHERIT_SHARE = 0.25, INHERIT_CAP = 90; // xpFor(3)
  function inheritedSkills(prev) {
    return Ch.SKILLS.map(k => [k, Math.min(INHERIT_CAP, Math.floor((Number.isFinite(prev?.xp?.[k]) ? prev.xp[k] : 0) * INHERIT_SHARE))])
      .filter(([, xp]) => xp >= 10).sort((a, b) => b[1] - a[1]).slice(0, 2)
      .map(([skill, xp]) => ({ skill, xp, level: Ch.levelOf(xp) }));
  }
  const cleanLegacyGift = v => {
    if (!v || typeof v !== "object") return null;
    const skills = Object.fromEntries(Object.entries(v.skills && typeof v.skills === "object" ? v.skills : {})
      .filter(([k, xp]) => Ch.SKILLS.includes(k) && Number.isFinite(xp)).slice(0, 2).map(([k, xp]) => [k, clamp(Math.floor(xp), 0, INHERIT_CAP)]));
    const camp = Object.fromEntries(["shelters", "huts", "lookouts", "benches", "firepits", "stores", "gardens", "racks", "traps"]
      .map(k => [k, isInt(v.camp?.[k]) ? clamp(v.camp[k], 0, 12) : 0]));
    camp.raftHull = isInt(v.camp?.raftHull) ? clamp(v.camp.raftHull, 0, 100) : 0;
    camp.dog = v.camp?.dog === true;
    return { who: typeof v.who === "string" ? v.who.trim().slice(0, 30) || "A castaway" : "A castaway", skills, camp };
  };
  function cleanCamps(v, world) {
    const text = (t, n) => typeof t === "string" ? t.trim().slice(0, n) : "";
    return (Array.isArray(v) ? v : []).filter(c => c && typeof c === "object" && inside(world, c.x, c.y) && walkable(world, c.x, c.y)).slice(-MAX_CAMPS).map(c => ({
      x: c.x, y: c.y, who: text(c.who, 30) || "A castaway", bg: Object.hasOwn(Ch.BACKGROUNDS, c.bg) ? c.bg : "castaway", days: isInt(c.days) && c.days > 0 ? Math.min(c.days, 99999) : 1,
      cause: text(c.cause, 60) || "died", died: isInt(c.died) && c.died >= 0 ? c.died : 0, journal: (Array.isArray(c.journal) ? c.journal : []).map(l => text(l, 160)).filter(Boolean).slice(0, 6),
      found: c.found === true, loot: c.found === true ? cleanLoot(null) : cleanLoot(c.loot), spoiled: c.found === true ? 0 : isInt(c.spoiled) ? clamp(c.spoiled, 0, 999) : 0,
      skill: Ch.SKILLS.includes(c.skill) ? c.skill : bestSkill(Ch.startXp({ bg: Object.hasOwn(Ch.BACKGROUNDS, c.bg) ? c.bg : "castaway" })),
      respectsDay: isInt(c.respectsDay) && c.respectsDay > 0 ? c.respectsDay : 0
    }));
  }
  // The camp a dead castaway leaves: where they fell, what they carried and wore, and the journal.
  function campOf(s, journal) {
    const gear = [...new Set([...(s.gear || []), ...SLOTS.map(k => s.worn?.[k]).filter(Boolean)])].slice(0, 8);
    return {
      x: s.x, y: s.y, who: s.char?.name || "A castaway", bg: s.char?.bg || "castaway", days: dayNum(s.time), cause: s.cause || "died", died: s.time,
      journal: (journal || []).slice(0, 6), found: false, skill: bestSkill(s.xp), respectsDay: 0, loot: cleanLoot({ inv: s.inv, gear, wear: s.wear, tools: s.tools, spear: s.spear }), spoiled: 0
    };
  }
  // Time passes over a camp that has not been found: food rots, dry wood slowly goes, hides keep.
  function ageCamp(c, gap) {
    if (c.found) return c;
    const inv = {}; let spoiled = c.spoiled || 0;
    for (const [k, n] of Object.entries(c.loot.inv)) {
      if (Items[k].ages === "keep") inv[k] = n;
      else if (Items[k].ages === "decay") { const keep = Math.floor(n * Math.max(0.3, 1 - gap / DAY_LEN / WOOD_LIFE)); if (keep) inv[k] = keep; }
      else spoiled += n;
    }
    return { ...c, spoiled: Math.min(999, spoiled), loot: { ...c.loot, inv } };
  }
  // A new castaway on the same island, `gapDays` after the last one died (clamped to MIN_GAP..MAX_GAP), at the start of that day. Needs
  // and skills are the new character's own; the old camp, aged, waits somewhere out there. prev is the dead castaway's final state.
  function legacyGame(world, char, prev, gapDays, journal) {
    const days = clamp(isInt(gapDays) ? gapDays : 30, MIN_GAP, MAX_GAP), g = newGame(world, char);
    g.time = (Math.floor(prev.time / DAY_LEN) + days) * DAY_LEN;
    const gap = g.time - prev.time, rng = seeded((isInt(world.seed) ? world.seed : 1) + prev.time), camp = campOf(prev, journal);
    const keep = clamp(1 - gap / DAY_LEN / SHELTER_LIFE, 0, 1), old = prev.shelters || [];
    g.shelters = old.filter(() => rng() < keep).slice(-6); // the rest came down (their wood lies about the camp); beds rotted, fires are long out
    // Drying racks weather like shelters. What hung on one that still stands has long since dried, unless it hung so long it rotted too.
    g.racks = (prev.racks || []).filter(() => rng() < keep).slice(-MAX_RACKS);
    g.drying = (prev.drying || []).filter(d => g.racks.some(([x, y]) => x === d.x && y === d.y) && d.done + Items.dried.life.gone > g.time);
    camp.spoiled = Math.min(999, camp.spoiled + (prev.drying || []).filter(d => !g.drying.includes(d)).reduce((n, d) => n + d.n, 0));
    // Traps weather like racks, and lose a use for every month left out; what is left stands sprung and empty, set afresh from the day he lands.
    g.traps = (prev.traps || []).filter(() => rng() < keep)
      .map(t => ({ ...t, set: g.time, checked: g.time, uses: t.uses - Math.floor(days / 30) })).filter(t => t.uses > 0).slice(-MAX_TRAPS);
    // The island keeps its sites: what the wreck held is gone if he took it, but the new castaway
    // has found none of them yet, whatever the old one knew.
    g.sites = Sites.cleanSites(Object.fromEntries(Sites.KINDS.map(k => [k, { looted: prev.sites?.[k]?.looted === true }])));
    // Buildings weather like shelters and racks. A hut stands only where its shelter stands (sturdier, so
    // no second roll); a stone firepit simply remains; stored food ages at the pit's half rate over the gap
    // and what is past its life is spoiled; a planted crop ripens and, left long enough, rots where it grew.
    g.huts = (prev.huts || []).filter(h => g.shelters.includes(h));
    g.firepits = (prev.firepits || []).slice(-BUILDINGS.firepit.max);
    g.lookouts = (prev.lookouts || []).filter(() => rng() < keep).slice(-BUILDINGS.lookout.max);
    g.benches = (prev.benches || []).filter(() => rng() < keep).slice(-BUILDINGS.bench.max); // a workbench weathers like a lookout
    // A raft left on the shore weathers over the gap: sound lashings slacken, a battered hull gives up.
    g.raft = prev.raft && prev.raft.hull - Math.floor(days / 2) > 0 ? { x: prev.raft.x, y: prev.raft.y, hull: prev.raft.hull - Math.floor(days / 2) } : null;
    // A tamed dog outlives his castaway at the camp, if the gap is not too long: he waits there, wary
    // of the stranger (trust reset, following off), and must be won over again with food. A gap over
    // ninety days is too long: the old dog is gone, and a wild one may come to the new camp instead.
    { const pd = dogOf(prev);
      if (pd.state === "tamed" && pd.hp > 0 && days <= 90)
        g.dog = { ...pd, state: "taming", trust: 25, hunger: 60, hp: Math.max(6, pd.hp), injury: 0, following: false, x: prev.x, y: prev.y, seen: true, fedDay: 0, feeds: 0, goneAt: null };
    }
    g.stores = [];
    for (const t of prev.stores || []) {
      if (!(rng() < keep)) { camp.spoiled = Math.min(999, camp.spoiled + storedCount(t)); continue; }
      const food = {};
      for (const [k, list] of Object.entries(t.food || {})) for (const [n, stamp, at] of list) {
        const age = (at - stamp) + (g.time - at) * STORE_RATE;
        if (Items[k]?.life && age < Items[k].life.gone) (food[k] ||= []).push([n, stamp, at]);
        else camp.spoiled = Math.min(999, camp.spoiled + n);
      }
      g.stores.push({ x: t.x, y: t.y, food });
    }
    g.gardens = [];
    for (const t of prev.gardens || []) {
      if (!(rng() < keep)) continue;
      if (t.planted == null) g.gardens.push({ x: t.x, y: t.y, planted: null, done: null });
      else if (g.time <= t.done + OVERRIPE) g.gardens.push({ x: t.x, y: t.y, planted: t.planted, done: Math.min(t.done, g.time) });
      else { g.gardens.push({ x: t.x, y: t.y, planted: null, done: null }); camp.spoiled = Math.min(999, camp.spoiled + GARDEN_YIELD); }
    }
    const fell = old.length - g.shelters.length;
    if (fell) camp.loot.inv.wood = Math.min(99, (camp.loot.inv.wood || 0) + fell);
    g.camps = [...(prev.camps || []).map(c => ageCamp(c, gap)), ageCamp(camp, gap)].slice(-MAX_CAMPS);
    // Inherited skills: a quarter of the predecessor's top two, capped (inheritedSkills), on top of
    // whatever the new background already knows. The gift is recorded so the journal can name it.
    const gift = inheritedSkills(prev);
    for (const { skill, xp } of gift) g.xp[skill] = Math.max(g.xp[skill] || 0, xp);
    g.legacyGift = { who: prev.char?.name || "A castaway", skills: Object.fromEntries(gift.map(({ skill, xp }) => [skill, xp])),
      camp: { shelters: g.shelters.length, huts: g.huts.length, lookouts: g.lookouts.length, benches: g.benches.length,
        firepits: g.firepits.length, stores: g.stores.length, gardens: g.gardens.length, racks: g.racks.length,
        traps: g.traps.length, raftHull: g.raft?.hull || 0, dog: dogOf(g).state === "taming" } };
    return g;
  }
  const foundCamps = s => (s.camps || []).filter(c => c.found);
  const listOf = a => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1];
  // Walking next to an unfound camp finds it: you read the journal and take what is left. Events go through `events` so they play back and log.
  function discover(s, events, world) {
    // A site is found by walking next to it, like a camp: seen from then on, shown on the map, and
    // its lead goes into the story memory (story.js), with no AI call of its own.
    const reach = weatherOf(s) === "fog" ? 0 : lookoutHere(s) ? 2 : 1; // in fog a place is only found by standing on it; a lookout spots it further off
    if (world) for (const p of Sites.sites(world)) {
      if (seenSite(s, p.kind) || Math.abs(p.x - s.x) + Math.abs(p.y - s.y) > reach) continue;
      s.sites = { ...Sites.cleanSites(s.sites), [p.kind]: { ...siteState(s, p.kind), seen: true } };
      events.push({ act: "find", ok: true, site: p.kind, msg: Sites.SITES[p.kind].found, notes: [...Mood.grant(s, "inspired"), ...milestoneNotes(s, ["site"])], gains: [] });
    }
    for (const c of s.camps || []) {
      if (c.found || Math.abs(c.x - s.x) + Math.abs(c.y - s.y) > reach) continue;
      const got = [], inv = c.loot.inv;
      for (const [k, n] of Object.entries(inv)) { const had = s.inv[k]; stock(s, k, n); if (s.inv[k] > had) got.push((s.inv[k] - had) + " " + k); }
      const gear = c.loot.gear.filter(g => !(s.gear || []).includes(g) && s.worn?.[GARMENTS[g].slot] !== g);
      s.gear = [...new Set([...(s.gear || []), ...gear])].slice(0, 8);
      s.wear = { ...s.wear, ...cleanWear(c.loot.wear, gear) }; // clothes keep the wear they were left with
      for (const g of gear) got.push("a " + GARMENTS[g].name);
      for (const k of Object.keys(TOOLS)) { // a tool with uses left, taken when it beats the one in hand (or the broken one)
        const left = c.loot.tools?.[k];
        if (left > 0 && left > (toolUses(s, k) || 0)) { s.tools = { ...emptyTools(), ...s.tools, [k]: left }; delete s.spear; got.push("a " + TOOLS[k].name); }
      }
      const cause = /^(died|starved|froze|bled)/.test(c.cause) ? c.cause : "died";
      c.found = true; c.loot = cleanLoot(null);
      const lost = c.spoiled; c.spoiled = 0;
      const inspired = Mood.grant(s, "inspired");
      events.push({ act: "find", ok: true, camp: { who: c.who, days: c.days, cause }, notes: inspired, msg: "You find the ruins of an old camp. " + c.who + " " + cause + " here after " + c.days + " day" + (c.days > 1 ? "s" : "") + ". A cairn marks the grave, its cross carved: \"" + c.who + " — " + c.days + " day" + (c.days > 1 ? "s" : "") + ", " + cause + ".\" Pay respects here and their " + (c.skill || "foraging") + " lesson is yours for the day.", gains: [] });
      for (const l of c.journal) events.push({ act: "journal", ok: true, msg: "Journal: " + l, notes: [], gains: [] });
      events.push({ act: "find", ok: true, msg: (got.length ? "You take " + listOf(got) + " from what is left." : "Nothing useful is left.") + (lost ? " The food has long since rotted." : ""), notes: [], gains: [] });
    }
  }

  const here = s => s.x + "," + s.y;
  const fireNear = s => (s.fires || []).some(f => f.until > s.time && Math.abs(f.x - s.x) + Math.abs(f.y - s.y) <= 1);
  // Cover: a shelter he built, or the cave, which shelters whoever stands in it. The cave is placed
  // by the seed, so knowing he is in it takes the world; callers without one only see built shelters.
  const caveHere = (s, world) => !!world && atSite(world, "cave", s.x, s.y);
  const sheltered = (s, world) => (s.shelters || []).includes(here(s)) || caveHere(s, world);
  // Put one wood on the burning fire next to you that has the least left. Returns that fire, or null (no fire, no wood, or it burns well enough).
  // low = only a fire with FIRE_LOW ticks or fewer left (the automatic top-up); without it any fire with fewer than FIRE_TICKS - 5 left takes wood.
  function stokeFire(s, low) {
    if ((s.inv?.wood || 0) < WOOD.stoke) return null;
    const capOf = f => FIRE_LEVELS[fireLevelAt(s, f.x, f.y)].ticks;
    const burning = (s.fires || []).filter(f => f.until > s.time && Math.abs(f.x - s.x) + Math.abs(f.y - s.y) <= 1 && f.until - s.time < (low ? FIRE_LOW + 1 : capOf(f) - 5)); // not worth a log when it would mostly spill over the cap
    const f = burning.sort((a, b) => a.until - b.until)[0];
    if (!f) return null;
    s.inv.wood -= WOOD.stoke;
    f.until = s.time + Math.min(capOf(f), f.until - s.time + FIRE_LEVELS[fireLevelAt(s, f.x, f.y)].stoke);
    return f;
  }
  const level = n => clamp(isInt(n) ? n : 0, 0, MAX_LEVEL);
  // Fall (or sink) ill from a named cause: the one door illness comes through, so the record in
  // s.sick (since, cause, care, last change) is always kept. Returns true when the level rose.
  function sicken(s, cause) {
    const cur = Cd.cleanSick(s.sick, s.time, s.illness);
    if (s.illness >= MAX_LEVEL) { s.sick = cur; return false; }
    s.illness = level(s.illness + 1);
    s.sick = { ...cur, since: cur.since ?? s.time, cause: Cd.CAUSES.includes(cause) ? cause : "unknown", changed: s.time };
    return true;
  }
  const num = (n, d) => Number.isFinite(n) ? clamp(Math.round(n), 0, MAX_NEED) : d;
  // Batches from a save, reconciled with inv (the total): counts are kept oldest first and trimmed or topped up (fresh) to match it.
  // A pre-batches save has only fresh[k] (when the raw stock began): that plus inv[k] becomes one batch; no stamp at all counts as fresh.
  function cleanBatches(s, out) {
    const batches = emptyBatches();
    for (const k of PERISH) {
      let list = (Array.isArray(s.batches?.[k]) ? s.batches[k] : [])
        .filter(b => Array.isArray(b) && isInt(b[0]) && b[0] > 0 && isInt(b[1]))
        .map(b => [Math.min(b[0], 99), clamp(b[1], 0, out.time)]).sort((a, b) => a[1] - b[1]);
      if (!list.length && out.inv[k] > 0) list = [[out.inv[k], isInt(s.fresh?.[k]) ? clamp(s.fresh[k], 0, out.time) : out.time]];
      while (list.length > MAX_BATCHES) { list[0][0] += list[1][0]; list.splice(1, 1); } // merge the oldest, keeping its time, as stock() does
      let total = list.reduce((n, b) => n + b[0], 0);
      while (total > out.inv[k] && list.length) { const take = Math.min(list[0][0], total - out.inv[k]); list[0][0] -= take; total -= take; if (!list[0][0]) list.shift(); }
      if (total < out.inv[k]) list.push([out.inv[k] - total, out.time]);
      while (list.length > MAX_BATCHES) { list[0][0] += list[1][0]; list.splice(1, 1); }
      batches[k] = list;
    }
    return batches;
  }
  const cleanRacks = (v, world) => [...new Map((Array.isArray(v) ? v : [])
    .filter(p => Array.isArray(p) && inside(world, p[0], p[1]) && walkable(world, p[0], p[1]))
    .map(p => [p[0] + "," + p[1], [p[0], p[1]]])).values()].slice(-MAX_RACKS);
  // Food on a rack: only where a rack stands, raw kinds only, done no further off than a fresh hang (rain only ever holds it there).
  const cleanDrying = (v, racks, time) => (Array.isArray(v) ? v : [])
    .filter(d => d && RAW.includes(d.kind) && isInt(d.n) && d.n > 0 && isInt(d.done) && racks.some(([x, y]) => x === d.x && y === d.y))
    .map(d => ({ x: d.x, y: d.y, kind: d.kind, n: Math.min(d.n, 99), done: Math.min(d.done, time + DRY_TICKS) })).slice(-12);
  // Traps from a save: a known kind on a tile it could be set on, one to a tile, at most MAX_TRAPS. A save from before traps has none.
  const cleanTraps = (v, world, time) => [...new Map((Array.isArray(v) ? v : [])
    .filter(t => t && TRAPS[t.kind] && inside(world, t.x, t.y) && isInt(t.set) && isInt(t.uses) && t.uses > 0
      && (t.kind === "snare" ? ["F", "G"].includes(tile(world, t.x, t.y)) : walkable(world, t.x, t.y) && nearTile(world, t.x, t.y, "W")))
    .map(t => { const set = clamp(t.set, 0, time); return [t.x + "," + t.y, { x: t.x, y: t.y, kind: t.kind, set, checked: isInt(t.checked) ? clamp(t.checked, 0, set) : set, uses: clamp(t.uses, 1, TRAPS[t.kind].uses) }]; })).values()].slice(-MAX_TRAPS);
  // Buildings from a save: only where they could stand, one to a tile, capped. A save from before
  // buildings has none of these fields and simply starts with none (no SAVE_V bump, like traps).
  const cleanPairs = (v, world, max, ground) => [...new Map((Array.isArray(v) ? v : [])
    .filter(p => Array.isArray(p) && inside(world, p[0], p[1]) && walkable(world, p[0], p[1]) && (!ground || ground.includes(tile(world, p[0], p[1]))))
    .map(p => [p[0] + "," + p[1], [p[0], p[1]]])).values()].slice(-max);
  // Stored food: known perishable kinds, batches [count, stocked, put-in] with stocked <= put-in <= now,
  // trimmed to the pit's capacity from the newest end so the oldest (most urgent) is never silently dropped.
  function cleanStores(v, world, time) {
    const out = [], seen = new Set();
    for (const t of Array.isArray(v) ? v : []) {
      if (!t || !inside(world, t.x, t.y) || !BUILDINGS.storage.ground.includes(tile(world, t.x, t.y)) || seen.has(t.x + "," + t.y)) continue;
      seen.add(t.x + "," + t.y);
      const food = {}; let total = 0;
      for (const k of PERISH) {
        const list = (Array.isArray(t.food?.[k]) ? t.food[k] : [])
          .filter(b => Array.isArray(b) && isInt(b[0]) && b[0] > 0 && isInt(b[1]) && isInt(b[2]))
          .map(b => { const at = clamp(b[2], 0, time); return [Math.min(b[0], STORE_CAP), clamp(b[1], 0, at), at]; })
          .sort((a, b) => a[1] - b[1]);
        while (list.length > MAX_BATCHES) { list[0][0] += list[1][0]; list.splice(1, 1); }
        if (list.length) { food[k] = list; total += list.reduce((n, b) => n + b[0], 0); }
      }
      while (total > STORE_CAP) { // trim the newest batch across kinds
        let newest = null;
        for (const [k, list] of Object.entries(food)) for (const b of list) if (!newest || b[1] > newest.b[1]) newest = { k, b };
        const take = Math.min(newest.b[0], total - STORE_CAP); newest.b[0] -= take; total -= take;
        if (!newest.b[0]) { food[newest.k] = food[newest.k].filter(b => b !== newest.b); if (!food[newest.k].length) delete food[newest.k]; }
      }
      out.push({ x: t.x, y: t.y, food });
      if (out.length >= BUILDINGS.storage.max) break;
    }
    return out;
  }
  const cleanGardens = (v, world, time) => [...new Map((Array.isArray(v) ? v : [])
    .filter(t => t && inside(world, t.x, t.y) && BUILDINGS.garden.ground.includes(tile(world, t.x, t.y)))
    .map(t => {
      const planted = isInt(t.planted) ? clamp(t.planted, 0, time) : null;
      const done = planted == null ? null : Number.isFinite(t.done) ? clamp(t.done, planted, time + GROW_TICKS) : planted + GROW_TICKS;
      return [t.x + "," + t.y, { x: t.x, y: t.y, planted, done }];
    })).values()].slice(-BUILDINGS.garden.max);
  // Validate stored state against the world (also used when loading a save).
  function cleanState(v, world) {
    const s = v && typeof v === "object" ? v : {};
    const out = newGame(world, s.char);
    if (inside(world, s.x, s.y) && walkable(world, s.x, s.y)) { out.x = s.x; out.y = s.y; }
    out.time = isInt(s.time) && s.time >= 0 ? s.time : 0;
    out.hp = isInt(s.hp) ? clamp(s.hp, 0, out.max) : out.max;
    for (const k of ["hunger", "thirst", "warmth", "energy"]) out[k] = num(s[k], out[k]);
    out.injury = level(s.injury); out.illness = level(s.illness); out.sick = Cd.cleanSick(s.sick, out.time, out.illness); // additive: an old save's illness starts its clock now, cause unknown
    for (const k of Object.keys(out.inv)) out.inv[k] = isInt(s.inv?.[k]) ? clamp(s.inv[k], 0, 99) : 0;
    out.fires = (Array.isArray(s.fires) ? s.fires : []).filter(f => f && inside(world, f.x, f.y) && isInt(f.until)).map(f => f.signal === true ? { x: f.x, y: f.y, until: f.until, signal: true } : { x: f.x, y: f.y, until: f.until }).slice(-6); // signal is additive: an old save's fires load as campfires
    out.shelters = (Array.isArray(s.shelters) ? s.shelters : []).filter(p => typeof p === "string" && /^\d+,\d+$/.test(p)).slice(-6);
    out.signalDays = (Array.isArray(s.signalDays) ? s.signalDays : []).filter(isInt).slice(-ESCAPE_SIGNALS);
    out.mirrorDay = isInt(s.mirrorDay) && s.mirrorDay > 0 ? s.mirrorDay : 0; // additive: an old save has flashed no mirror
    out.legacyGift = cleanLegacyGift(s.legacyGift); // additive: an old save inherited nothing recorded
    out.tools = cleanTools(s); // a pre-tools save's spear: true becomes full uses; no tools at all is none had
    out.beds = (Array.isArray(s.beds) ? s.beds : []).filter(p => typeof p === "string" && /^\d+,\d+$/.test(p)).slice(-6);
    out.campTry = isInt(s.campTry) && s.campTry > 0 ? s.campTry : 0; out.dressTry = isInt(s.dressTry) && s.dressTry > 0 ? s.dressTry : 0; out.healTry = isInt(s.healTry) && s.healTry > 0 ? s.healTry : 0; out.debt = Cd.cleanDebt(s.debt); out.wet = num(s.wet, 0); out.stiff = isInt(s.stiff) && s.stiff > 0 ? s.stiff : 0;
    out.gear = [...new Set(Array.isArray(s.gear) ? s.gear : [])].filter(g => typeof g === "string" && Object.hasOwn(GARMENTS, g)).slice(0, 8);
    if (s.worn && typeof s.worn === "object") for (const slot of SLOTS) out.worn[slot] = GARMENTS[s.worn[slot]]?.slot === slot ? s.worn[slot] : s.worn[slot] === null ? null : out.worn[slot]; // old saves keep their background's clothes
    out.wear = cleanWear(s.wear, [...new Set([...SLOTS.map(k => out.worn[k]).filter(Boolean), ...out.gear])]); // old saves: clothes unworn
    out.batches = cleanBatches(s, out);
    out.water = cleanWater(s.water, waterCap(out));
    out.huts = [...new Set((Array.isArray(s.huts) ? s.huts : []).filter(p => out.shelters.includes(p)))].slice(-BUILDINGS.hut.max);
    out.stores = cleanStores(s.stores, world, out.time);
    out.firepits = cleanPairs(s.firepits, world, BUILDINGS.firepit.max, BUILDINGS.firepit.ground)
      .map(([x, y]) => { const old = (Array.isArray(s.firepits) ? s.firepits : []).find(p => Array.isArray(p) && p[0] === x && p[1] === y); const lv = clamp(isInt(old?.[2]) ? old[2] : 1, 1, 3); return lv > 1 ? [x, y, lv] : [x, y]; });
    out.lookouts = cleanPairs(s.lookouts, world, BUILDINGS.lookout.max, BUILDINGS.lookout.ground);
    out.gardens = cleanGardens(s.gardens, world, out.time);
    out.benches = cleanPairs(s.benches, world, BUILDINGS.bench.max, BUILDINGS.bench.ground); // a save from before workbenches has none
    out.torchUntil = isInt(s.torchUntil) && s.torchUntil > out.time ? Math.min(s.torchUntil, out.time + TORCH_TICKS) : 0; // a save from before torches has none lit
    out.raft = s.raft && inside(world, s.raft.x, s.raft.y) && walkable(world, s.raft.x, s.raft.y) && isInt(s.raft.hull) && s.raft.hull > 0
      ? { x: s.raft.x, y: s.raft.y, hull: clamp(s.raft.hull, 1, 100) } : null; // additive: an old save has no raft
    out.racks = cleanRacks(s.racks, world);
    out.drying = cleanDrying(s.drying, out.racks, out.time);
    out.traps = cleanTraps(s.traps, world, out.time);
    out.sites = Sites.cleanSites(s.sites); // a save from before sites has found none of them
    out.predators = cleanPredators(s.predators, out.time); // a save from before predators has seen no sign of them
    out.dog = cleanDog(s.dog, world, out.time, out.wseed); // additive: a save from before the dog has a wild one still to come
    out.mood = Mood.cleanMood(s.mood); out.effects = Mood.cleanEffects(s.effects, out.time); out.meals = Mood.cleanMeals(s.meals, out.time, FOOD); out.lastRest = Number.isFinite(s.lastRest) ? clamp(s.lastRest, 0, HUT_REST) : null; // additive: an old save starts steady, no effects, no meals remembered
    out.omens = Dreams.cleanOmens(s.omens, out.time, dayNum(out.time)); // additive: an old save has dreamed nothing recorded and seen no omen
    out.milestones = Dreams.cleanMilestones(s.milestones, dayNum(out.time));
    if (!Array.isArray(s.milestones)) { // a save from before milestones: mark what the standing state proves, silently (no mood, no log), thresholds at their own day
      const day = dayNum(out.time);
      Dreams.checkMilestones(out, { ...milestoneFacts(out, world), winter: day >= 91 }, day, { day7: 7, day30: 30, day100: 100, winter: 91 }); // past day 91 he has seen a winter, whatever season the save sits in
    }
    out.xp = Ch.cleanXp(s.xp, out.char); out.lessons = Ch.cleanLessons(s.lessons);
    out.camps = cleanCamps(s.camps, world);
    out.used = cleanUsed(s.used, out.time);
    out.escaped = s.escaped === true;
    out.over = s.over === true || out.hp <= 0 || out.escaped;
    out.cause = out.over && typeof s.cause === "string" ? s.cause.slice(0, 60) : out.hp <= 0 ? "died" : null;
    return out;
  }

  // ---- Actions the AI may pick from ----
  // `ticks` is the time the step costs, `base` its base chance (null = always works). The engine checks the requirement first.
  const ESCAPE_SIGNALS = 3; // signal fires lit on three different days bring a rescue (the optional ending)
  const WOOD = { fire: 2, shelter: 4, signal: 10, spear: 1, stoke: 1, rack: 4 };
  // Ships pass about one day in three (from the world seed, never on days 1-2). A signal only counts on such a day, and only in dry weather.
  const SHIP_ODDS = 0.35, SAIL_NOTE = "A sail shows far out on the horizon.";
  const shipDay = (seed, day) => day > 2 && seeded((isInt(seed) ? seed : 1) * 3571 + day * 92821 + 5)() < SHIP_ODDS;
  const shipToday = s => shipDay(s.wseed, dayNum(s.time));
  // The passing-ship schedule, legible: the true next ship day is seeded (shipDay), and the castaway's
  // reading of it is only as good as his intuition (a lookout platform sharpens it to exact). The
  // estimate is rolled once from the seed and the day, so it holds still all day, like the forecast.
  const nextShipIn = (seed, day, within = 21) => { for (let d = 0; d <= within; d++) if (shipDay(seed, day + d)) return d; return null; };
  function shipHint(s) {
    const day = dayNum(s.time), truth = nextShipIn(s.wseed, day);
    if (truth === 0) return { today: true, inDays: 0, sure: true, text: "A sail is in sight today: a ship is passing." };
    const sharp = (s.char?.intuition ?? 3) >= 5 || lookoutHere(s), spread = sharp ? 0 : (s.char?.intuition ?? 3) >= 3 ? 1 : 2;
    const err = spread ? Math.floor(seeded((isInt(s.wseed) ? s.wseed : 1) * 7919 + day * 104729 + 3)() * (2 * spread + 1)) - spread : 0;
    const inDays = truth == null ? null : Math.max(1, truth + err);
    return { today: false, inDays, sure: sharp, truth,
      text: inDays == null ? "No sail is expected for a good while."
        : "A ship is expected in ~" + inDays + " day" + (inDays > 1 ? "s" : "") + (sharp ? " (read from the horizon signs)." : ", give or take " + spread + ".") };
  }
  // The signal mirror: sun flashed at a passing ship from high ground. Clear daytime only, one
  // attempt a day, and a seen flash counts like a seen signal fire (the same signalDays). The odds
  // are its own: weather first, a lookout and a craftsman's polish help; bounded well under certain.
  const MIRROR_SKY = { heat: 0.6, clear: 0.55, calm: 0.5 };
  const mirrorSky = s => Object.hasOwn(MIRROR_SKY, weatherOf(s)) && !isNight(s.time);
  const mirrorOdds = s => mirrorSky(s)
    ? clamp(MIRROR_SKY[weatherOf(s)] + (lookoutHere(s) ? 0.15 : 0) + 0.02 * Ch.levelOf(s.xp?.crafting), 0.1, 0.85) : 0;
  const FIRE_TICKS = 20, FIRE_TICKS_PIT = 30, SIGNAL_TICKS = 30, DRINK = 60; // a fire in a stone pit holds half again as much
  // Stoking: one wood on a fire adds STOKE_TICKS of burning (a fire never holds more than FIRE_TICKS). A fire next to you with FIRE_LOW ticks or
  // fewer left is stoked by the engine on its own when you carry wood and are awake, with no command and no AI call.
  const STOKE_TICKS = 10, FIRE_LOW = 6;
  // What one portion of each food gives, and the chance that eating it raw makes you ill.
  const RAW_RISK = 0.4;
  const EAT = Object.fromEntries(FOOD.map(k => [k, { gain: Items[k].eat.gain, risk: Items[k].eat.cooksTo ? Items[k].eat.risk ?? RAW_RISK : 0 }]));
  // ---- Water and food safety ----
  // Every water source has a pollution level: the chance that a drink from it makes you ill before traits and health. Rainwater is cleanest, lake
  // water is so-so and standing swamp water is bad. Boiling (a fire next to you) makes any of it safe. Raw food carries RAW_RISK (crab a little more, eggs less: items.js `eat.risk`),
  // plus SPOIL_RISK once the oldest portion passes its risky age (items.js `life`); cooked food turns risky the same way, later.
  // Cooking skill makes a cleaner job of raw food.
  const POLLUTION = { spring: 0, rain: 0.08, lake: 0.25, swamp: 0.55 };
  const WATER_NAME = { spring: "spring water", rain: "rainwater", lake: "lake water", swamp: "swamp water" };
  const SPOIL_RISK = 0.25, SPOIL_AFTER = DAY_LEN, MAX_SICK = 0.9;
  const raining = s => ["rain", "storm", "thunder"].includes(weatherOf(s));
  // The water you could drink at tile (x, y): rain (anywhere, cleanest), the lake when water is next to the tile, or swamp water on a swamp tile.
  // { kind, name, pollution } or null.
  function waterAt(s, world, x, y) {
    const mk = kind => ({ kind, name: WATER_NAME[kind], pollution: POLLUTION[kind] });
    if (!walkable(world, x, y)) return null;
    if (atSite(world, "spring", x, y)) return mk("spring"); // clean and unlimited, rain or shine
    if (raining(s)) return mk("rain");
    if (nearTile(world, x, y, "W")) return mk("lake");
    return tile(world, x, y) === "M" ? mk("swamp") : null;
  }
  // Chance that something with this base risk makes the character ill: his stomach (iron gut, weak stomach) and being run down both count.
  const sickRisk = (s, base) => clamp(base * mods(s).sick * Cd.effects(s).sick * (s.hp < s.max * 0.5 ? 1.25 : 1), 0, MAX_SICK);
  const waterRisk = (s, src, boiled) => boiled || !src ? 0 : sickRisk(s, src.pollution);
  // Carried water: s.water = { clean, dirty, risk } drinks. Rain caught in a container counts clean; lake and swamp water is dirty until
  // boiled, and `risk` is the worst pollution in the dirty share (topping up with cleaner water never dilutes it). Capacity is whatever
  // the containers in the pack hold (items.js `holds`); one flask and one pot can be made, loot may add more.
  const waterCap = s => Object.entries(Items).reduce((n, [k, it]) => n + (it.holds ? (s.inv?.[k] || 0) * it.holds : 0), 0);
  const canBoil = s => Object.entries(Items).some(([k, it]) => it.boils && s.inv?.[k] > 0);
  const carried = s => ({ clean: isInt(s.water?.clean) && s.water.clean > 0 ? s.water.clean : 0, dirty: isInt(s.water?.dirty) && s.water.dirty > 0 ? s.water.dirty : 0, risk: Number.isFinite(s.water?.risk) ? clamp(s.water.risk, 0, MAX_SICK) : 0 });
  const waterCarried = s => { const w = carried(s); return w.clean + w.dirty; };
  function setWater(s, clean, dirty, risk) { s.water = { clean, dirty, risk: dirty > 0 ? clamp(risk || 0, 0, MAX_SICK) : 0 }; return s.water; }
  // Carried water from a save, reconciled with the containers owned: over capacity, the dirty share goes first; dirty water with no
  // recorded risk counts as lake water. A save from before containers has no water at all and starts empty.
  function cleanWater(v, cap) {
    let clean = isInt(v?.clean) ? clamp(v.clean, 0, cap) : 0, dirty = isInt(v?.dirty) ? clamp(v.dirty, 0, cap) : 0;
    if (clean + dirty > cap) { dirty = Math.max(0, cap - clean); clean = Math.min(clean, cap); }
    const risk = dirty > 0 ? (Number.isFinite(v?.risk) && v.risk > 0 ? clamp(v.risk, 0, MAX_SICK) : POLLUTION.lake) : 0;
    return { clean, dirty, risk };
  }
  // Age of the oldest portion carried (0 when there is none, or none batched), and whether it has turned risky.
  const stockAge = (s, k) => { const b = s.batches?.[k]?.[0]; return b ? Math.max(0, s.time - b[1]) : 0; };
  const spoiled = (s, k) => Items[k]?.life?.risky != null && stockAge(s, k) >= Items[k].life.risky / wx(s).spoil; // heat turns food sooner, a cold snap keeps it
  // The pack warns when the oldest portion is risky, or within half a day of rotting away.
  const goingOff = (s, k) => !!Items[k]?.life && s.inv[k] > 0 && (spoiled(s, k) || stockAge(s, k) >= Items[k].life.gone / wx(s).spoil - DAY_LEN / 2);
  const foodRisk = (s, k) => {
    const base = (RAW.includes(k) ? Items[k].eat.risk ?? RAW_RISK : 0) + (spoiled(s, k) ? SPOIL_RISK : 0);
    return base ? sickRisk(s, base * Math.max(0.4, 1 - 0.06 * Ch.levelOf(s.xp?.cooking))) : 0;
  };
  // Add portions to the pack, stamped as their own batch (perishables only; the rest is just a count). Portions past the 99 cap are lost.
  // `at` is when the food was got, when that is not now: a trap's catch is stamped when it was caught, so it ages in the trap, not from the check.
  function stock(s, k, n, at = s.time) {
    const add = Math.max(0, Math.min(n, 99 - s.inv[k]));
    s.inv[k] += add;
    if (!add || !PERISH.includes(k)) return;
    if (!s.batches) s.batches = emptyBatches();
    const list = s.batches[k] = (s.batches[k] || []).map(b => [...b]), same = list.find(b => b[1] === at);
    if (same) same[0] += add; else { list.push([add, at]); list.sort((a, b) => a[1] - b[1]); } // oldest first, even when the catch is older than the pack
    while (list.length > MAX_BATCHES) { list[0][0] += list[1][0]; list.splice(1, 1); }
  }
  // Take portions out, oldest first. Returns how many were taken (fewer only when the pack holds fewer).
  function unstock(s, k, n) {
    const take = Math.max(0, Math.min(n, s.inv[k]));
    s.inv[k] -= take;
    let left = take;
    const list = s.batches?.[k] ? s.batches[k] = s.batches[k].map(b => [...b]) : null;
    while (left > 0 && list?.length) { const got = Math.min(list[0][0], left); list[0][0] -= got; left -= got; if (!list[0][0]) list.shift(); }
    return take;
  }
  const rackAt = (s, x, y) => (s.racks || []).some(([a, b]) => a === x && b === y);
  // A burning fire beside a rack smokes what hangs on it, rain or not.
  const smoking = s => (s.racks || []).some(([x, y]) => (s.fires || []).some(f => f.until > s.time && Math.abs(f.x - x) + Math.abs(f.y - y) <= 1));
  // ---- Traps ----
  // A trap is set on a tile and left: s.traps = [{ x, y, kind, set, checked, uses }], at most MAX_TRAPS, one to a tile. `set` is when it was
  // last set (checking resets it), `checked` when it was last checked, `uses` how many more checks it will stand, like a tool's uses: the
  // last check still counts, then it breaks. A catch is rolled on check from the world seed, the tile and the set time alone, so the same
  // trap checked at the same moment always gives the same result and no roll is drawn from the turn's rng. Each of the first TRAP_CAP ticks
  // after setting has its own small chance (`rate`, lifted by cover, tracks or a shoal, thinned as the tile is hunted or fished out), so the
  // chance grows with time left and stops growing after a day. A catch left in the trap is robbed: likelier the longer past a day it sits,
  // certain after three. A catch (or a robbed one) takes a unit from the tile's stock, like a hunt or a catch by hand.
  const TRAPS = {
    snare: { name: "snare", icon: "snare", make: { wood: 2, leaves: 2 }, uses: 6, rate: 0.03, food: "meat", stock: "hunt", info: "set in forest or grass; catches meat while you are away" },
    fishtrap: { name: "fish trap", icon: "fishtrap", make: { wood: 3, leaves: 3 }, uses: 6, rate: 0.035, food: "fish", stock: "fish", info: "set beside water; catches fish while you are away" }
  };
  const MAX_TRAPS = 4, TRAP_CAP = 24, ROBBED_FROM = 24, ROBBED_BY = 72;
  const trapAt = (s, x, y) => (s.traps || []).find(t => t.x === x && t.y === y) || null;
  // What a trap holds at time `at`: { kind: "caught", catchAt } | { kind: "robbed", catchAt } | { kind: "empty" }, with the elapsed ticks.
  // The catch is what lives on the tile: a snare on a bird's nest takes meat and feathers, a fish trap among the crabs takes a crab
  // (out of the forage stock, as gathering them by hand does); anything else is the trap's usual food.
  function trapOutcome(s, world, trap, at = s.time) {
    const d = TRAPS[trap.kind], elapsed = Math.max(0, at - trap.set), prey = animalAt(world, trap.x, trap.y);
    const food = trap.kind === "fishtrap" && prey === "crab" ? "crab" : d.food, stock = food === "crab" ? "forage" : d.stock;
    const extra = trap.kind === "snare" && prey === "bird" ? { feathers: ANIMALS.bird.feathers } : null;
    const place = trap.kind === "snare" ? (tile(world, trap.x, trap.y) === "F" ? 1.25 : 1) * (gameAt(world, trap.x, trap.y) ? 1.4 : 1)
      : shoalNear(world, trap.x, trap.y) || prey === "crab" ? 1.4 : 1;
    const p = d.rate * place * (1 - 0.6 * thinned(s, stock, trap.x, trap.y));
    const base = ((isInt(s.wseed) ? s.wseed : 1) * 1000003 ^ trap.x * 73856093 ^ trap.y * 19349663 ^ trap.set * 83492791 ^ (trap.kind === "snare" ? 97 : 193)) >>> 0;
    let catchAt = null;
    for (let i = 1; i <= Math.min(elapsed, TRAP_CAP); i++) if (seeded((base + i * 40503) >>> 0)() < p) { catchAt = trap.set + i; break; }
    if (catchAt === null) return { kind: "empty", elapsed, food, stock, prey };
    const age = at - catchAt;
    if (age > ROBBED_FROM && seeded((base ^ 0x9e3779b9) >>> 0)() < Math.min(1, (age - ROBBED_FROM) / (ROBBED_BY - ROBBED_FROM))) return { kind: "robbed", catchAt, elapsed, food, stock, prey };
    return { kind: "caught", catchAt, elapsed, food, stock, prey, extra };
  }
  // The registry of actions lives in actions.js.
  const ACTS = Act.create({ WOOD, BED, GARMENTS, TOOLS, TRAPS, BUILDINGS, repairCost, FIRE_TICKS, FIRE_TICKS_PIT, KINDS, Items });
  const ACT_NAMES = Object.keys(ACTS);
  // Menu text for the prompt: what the AI may choose from.
  const menuText = () => ACT_NAMES.map(a => a + " - " + ACTS[a].info + " [needs " + ACTS[a].needs + "]").join("\n");

  // Which skill each act draws on. Each level adds SKILL_STEP to the chance and takes SKILL_FAST off the time (never below half).
  const ACT_SKILL = Object.fromEntries(Object.entries(ACTS).filter(([, a]) => a.skill).map(([k, a]) => [k, a.skill]));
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
  const strain = s => (0.1 * s.injury + Cd.effects(s).penalty + (stiff(s) ? WEAK_COST : 0) + (s.warmth < LOW ? WEAK_COST : 0)) * mods(s).grit; // illness bends odds/pace through its stage penalty (conditions.js), once
  const gloom = s => fireNear(s) || torchLit(s) ? 0 : 1 - daylight(s.time); // working in the dark without a fire
  const WORKY = Object.keys(ACTS).filter(k => ACTS[k].worky);
  // How long an act drags on: 1 is the usual pace. Strain, dark and bad weather slow it; good hands speed it.
  function pace(s, act, world) {
    if (!WORKY.includes(act)) return 1;
    return clamp((1 + 2 * strain(s) + 0.15 * gloom(s) + (sheltered(s, world) ? 0 : 2 * wx(s).work) - 0.8 * mods(s).work) * Mood.modifiers(s).pace, 0.7, 2); // mood and effects bend the pace, bounded in mood.js
  }
  // How much an act brings in: 1 is the usual haul. Place, tools and skill raise it; strain, dark and weather cut it; a good day lifts it a little.
  function plenty(s, act, world) {
    if (!["forage", "fish", "hunt", "chop", "gather"].includes(act)) return 1;
    const place = act === "fish" ? (shoalNear(world, s.x, s.y) ? 0.25 : 0) : act === "hunt" ? (gameAt(world, s.x, s.y) ? 0.15 : 0) + (dogWith(s) ? 0.05 : 0) : act === "forage" ? (animalAt(world, s.x, s.y) === "crab" ? 0.15 : tile(world, s.x, s.y) === "F" ? 0.1 : 0) : 0;
    const tool = (hasTool(s, "spear") ? (act === "fish" ? 0.15 : act === "hunt" ? 0.1 : 0) : 0) + (act === "fish" && hasTool(s, "rod") ? 0.1 : 0); // axe, knife and saw add flat amounts in their acts, line and bow help the chance
    const season = SEASONS[seasonOf(s)][act] ?? 1; // autumn berries, summer shoals, winter scarcity (SEASONS)
    return clamp(season + place + tool + (act === "chop" && windfall(s) ? 0.25 : 0) + 0.03 * skillOf(s, act) + 0.5 * mods(s).work - strain(s) - 0.2 * gloom(s) - (sheltered(s, world) ? 0 : 1.5 * wx(s).work) + 0.1 * fortune(s) + Cd.effects(s).haul + (act === "chop" || act === "hunt" ? mods(s).haul : 0) - 0.6 * thinned(s, act), 0.5, 1.6);
  }
  const haul = (base, f) => Math.max(1, Math.round(base * f));
  // Time an act takes for this character, as expected before any luck: skilled hands are quicker, strain and weather slow it.
  const ticksFor = (s, act, world) => {
    const t = ACTS[act].ticks;
    if (t < 1) return t;
    const f = (1 - SKILL_FAST * skillOf(s, act)) * pace(s, act, world);
    let n = t === 1 ? (f >= 1.5 ? 2 : 1) : clamp(Math.round(t * f), Math.ceil(t / 2), t * 2);
    // A hammer speeds building by two ticks, a shovel digging a pit or plot by two more (three off at most, never under three);
    // digging clay by hand, with no shovel, takes twice as long.
    if (BUILD_ACTS.includes(act)) n = Math.max(3, n - Math.min(3, (hasTool(s, "hammer") ? 2 : 0) + (hasTool(s, "shovel") && (act === "storage" || act === "garden") ? 2 : 0)));
    if (act === "dig" && !hasTool(s, "shovel")) n += 2;
    return n;
  };
  // Tired, hungry or thirsty (each below LOW) all make work harder.
  const stiff = s => (s.stiff || 0) > s.time; // a night on the bare ground
  const weak = s => (s.energy < LOW) + (s.hunger < LOW) + (s.thirst < LOW);
  // Wood stays dry under cover or in dry weather; rain and storm soak it.
  const dry = (s, world) => sheltered(s, world) || !["rain", "storm", "thunder"].includes(weatherOf(s));

  // Chance of an act working right now: base, plus terrain, tools, skill and traits, minus injury, illness, weakness, unlit night work
  // and bad weather (a shelter keeps weather out), kept within 5%..95%. Fire is about dry tinder, not light or sky: it ignores night and weather
  // work penalties and loses 20% on wet wood instead.
  // opts.sneak on a hunt (moving quietly, "hunt quietly") adds 10 points to the shot.
  function chance(s, act, world, opts) {
    const a = ACTS[act];
    if (!a || a.base == null) return 1;
    const code = tile(world, s.x, s.y);
    const prey = gameAt(world, s.x, s.y);
    const bonus = (act === "forage" ? (animalAt(world, s.x, s.y) === "crab" ? 0.15 : code === "F" ? 0.15 : 0) : 0) + (act === "hunt" && prey ? ANIMALS[prey].hunt : 0) + (act === "hunt" && dogWith(s) ? DOG.hunt : 0) // the dog finds the tracks and flushes game + (act === "fish" && shoalNear(world, s.x, s.y) ? 0.2 : 0);
    const tool = (hasTool(s, "spear") ? (act === "fish" ? 0.2 : act === "hunt" ? 0.15 : 0) : 0)
      + (act === "fish" ? hasTool(s, "rod") ? 0.25 : hasTool(s, "line") ? 0.15 : 0 : 0) // a rod beats a line; the two do not stack
      + (act === "hunt" && hasTool(s, "bow") && s.inv?.arrows > 0 ? 0.15 : 0) + (act === "dig" && !hasTool(s, "shovel") ? -0.2 : 0);
    const m = mods(s), hurt = strain(s);
    let p = a.base + bonus + tool + m.work + SKILL_STEP * skillOf(s, act) - hurt + Mood.modifiers(s).odds + FORTUNE * fortune(s) + (["forage", "fish", "hunt"].includes(act) ? m.sense : 0) - 0.3 * thinned(s, act);
    if (act === "fire" || act === "light") p += (dry(s, world) || firepitAt(s, s.x, s.y) ? (sheltered(s, world) ? 0 : wx(s).fire) : -0.2) + (sheltered(s, world) ? 0.05 : 0) + (act === "fire" && firepitAt(s, s.x, s.y) ? 0.1 : 0); // a stone pit shelters the tinder; a torch head catches the same spark
    else p += (act === "hunt" ? m.sneak + SKILL_STEP * 0.75 * Ch.levelOf(s.xp?.sneaking) + (opts?.sneak ? SNEAK_SHOT : 0) : 0) - (fireNear(s) || torchLit(s) ? 0 : 0.15 * (1 - daylight(s.time))) - (sheltered(s, world) ? 0 : wx(s).work + (["forage", "hunt", "fish"].includes(act) ? wx(s).sight : 0)) + (lookoutHere(s) && ["forage", "hunt", "fish"].includes(act) ? 0.05 : 0); // sight jobs from the platform
    return clamp(p, 0.05, 0.95);
  }

  // A boar that has noticed you charges. You fight if that is the better bet, otherwise you run. Odds come from fighting, a spear, sneaking
  // (quiet feet get you away), build and condition.
  const SNEAK_SHOT = 0.1;
  function boarOdds(s) {
    const m = mods(s), fit = 0.1 * s.injury + Cd.effects(s).penalty - Mood.modifiers(s).odds, sneak = Ch.levelOf(s.xp?.sneaking), fight = Ch.levelOf(s.xp?.fighting); // mood moves the fight and the flight alike
    return {
      fight: clamp(0.25 + 0.06 * fight + (dogWith(s) ? 0.05 : 0) + (hasTool(s, "spear") ? 0.2 : 0) + (hasTool(s, "bow") && s.inv?.arrows > 0 ? 0.15 : 0) + m.work + m.fight - fit, 0.05, 0.9), // a bow keeps it at arrow's length
      flee: clamp(0.45 + 0.04 * sneak + (dogWith(s) ? 0.03 : 0) + m.sneak + m.sense - fit, 0.1, 0.9)
    };
  }

  // ---- Night predators ----
  // Something hunts after dark from day 3 on (the first two nights are his to learn the island). Each night tick away from a
  // fire rolls once: forest and swamp are its ground, open ground is safer, a shelter (or the cave) cuts the chance by
  // three quarters, and raw fish or meat in the pack draws it. A burning fire beside him blocks it outright, which is the
  // counterplay the planner and the HUD point at. An encounter resolves like a boar charge (boarOdds: fight with fighting
  // and a spear, or flee on sneaking), except a sleeper first gets one chance to wake and failing that is mauled asleep.
  // Failure is injury, never direct damage: one night cannot kill a healthy castaway, only wounds left to bleed can.
  const PREDATORS = { fromDay: 3, rough: 0.04, calm: 0.01, shelter: 0.25, raw: 1.5, wake: 0.6 };
  // The chance one night tick here brings an encounter, as things stand now (the planner and HUD ask at dusk, before dark).
  function predatorRisk(s, world) {
    if (dayNum(s.time) < PREDATORS.fromDay || fireNear(s)) return 0;
    const code = world ? tile(world, s.x, s.y) : null;
    let p = code === "F" || code === "M" ? PREDATORS.rough : PREDATORS.calm;
    if (hutHere(s)) p *= PREDATORS.shelter / 2.5; else if (sheltered(s, world)) p *= PREDATORS.shelter; // a hut's walls keep it further out than a lean-to
    if (torchLit(s)) p *= PREDATORS.shelter; // a carried flame is a small fire: it keeps them off, but not wholly
    if (lookoutHere(s)) p *= 0.5; // seen coming from the platform
    if (RAW.some(k => s.inv?.[k] > 0)) p *= PREDATORS.raw; // the smell of raw food carries
    if (dogWith(s)) p *= DOG.pred; // a dog on watch makes it think twice
    return p * wx(s).pred; // fog hides it, a storm keeps it denned up

  }
  const predatorsKnown = s => s.predators?.sign > 0 || s.predators?.met === true;
  // One night tick's predator roll, appending any log lines to notes. The first at-risk night only shows the sign (tracks
  // and a howl, once) and nothing closes in that night, so first contact is never unannounced.
  function predatorTick(s, mode, rng, world, notes) {
    if (!isNight(s.time) || s.hp <= 0 || s.over) return;
    // From a lookout the sign is spotted a night early: tracks seen on day 2, before anything hunts (day 3).
    if (dayNum(s.time) === PREDATORS.fromDay - 1 && (lookoutHere(s) || dogWith(s)) && !s.predators?.sign && !s.predators?.met) {
      s.predators = { ...emptyPredators(), ...s.predators, sign: dayNum(s.time) };
      notes.push(lookoutHere(s) ? "From the lookout you spot fresh tracks circling close below. Whatever hunts here, a fire would keep it away."
        : dogOf(s).name + " stiffens and growls at fresh tracks circling close. Whatever hunts here, a fire would keep it away.");
      return;
    }
    const p = predatorRisk(s, world);
    if (!p) return;
    s.predators = { ...emptyPredators(), ...s.predators };
    if (!s.predators.sign && !s.predators.met) {
      s.predators.sign = dayNum(s.time);
      notes.push((mode === "sleep" ? "You wake in the dark to fresh tracks circling close" : "In the dark you find fresh tracks circling close")
        + ", and something howls far off. Whatever hunts here, a fire would keep it away.");
      return;
    }
    if (s.predators.sign === dayNum(s.time) && !s.predators.met) return; // the sign's own night: warned, not yet hunted
    if (rng() >= p) return;
    s.predators.met = true; s.predators.last = s.time;
    const mauled = line => { if (s.injury < MAX_LEVEL) s.injury = level(s.injury + 1 + mods(s).hurt); notes.push(line); };
    if (mode === "sleep" && rng() >= clamp(PREDATORS.wake + mods(s).sense + Mood.modifiers(s).wake + Cd.effects(s).wake + (dogWith(s) ? DOG.wake : 0), 0.35, 0.9)) { // rested and hopeful wake easier; feverish sleeps through it; the dog barks you awake
      mauled("Something lunges out of the dark and mauls you before you can wake. You drive it off, hurt.");
      notes.push(...dogHurt(s, rng, 0.5, "throwing himself at the predator"));
      return;
    }
    const odds = boarOdds(s), enc = odds.fight > odds.flee ? "fight" : "flee", won = rng() < odds[enc];
    const woke = mode === "sleep" ? "You wake to eyes in the dark. " : "Eyes shine in the dark, close. ";
    if (enc === "fight") { // a bow and an arrow if he has them, else a spear spent on the fight, win or lose
      if (hasTool(s, "bow") && s.inv.arrows > 0) { s.inv.arrows--; const note = useTool(s, "bow"); if (note) notes.push(note); }
      else { const note = useTool(s, "spear"); if (note) notes.push(note); }
    }
    if (won) notes.push(woke + (enc === "fight" ? "You stand your ground and drive the predator off." : "You slip away from the predator through the dark."));
    else mauled(woke + (enc === "fight" ? "You fight the predator off, but it hurts you first." : "You run from the predator, but it catches you and hurts you."));
    notes.push(...dogHurt(s, rng, won ? 0.15 : 0.45, "in the fight with the predator"));
    notes.push(...train(s, enc, won)); // fighting and fleeing train, as with a boar
  }

  // ---- Companion dog (brainstorm 2) ----
  // One wild dog per island. He is drawn to the camp from day 3 by firelight and the smell of food
  // (by day 6 hunger brings him anyway), so arrival is deterministic and discoverable without a map
  // hunt. Feeding wins trust — the first portion of a day counts most, so taming takes days, not a
  // spam of portions — and at trust 90 he is tamed, named from the world seed, and follows unless
  // told to stay. Saved additively as s.dog { state, trust, hunger, hp, injury, name, following,
  // x, y, seen, fedDay, feeds, goneAt }; hunger is fullness like the castaway's (100 = full). An old
  // save has a wild dog still to come; no SAVE_V bump. Benefits are bounded and only while he is
  // with you, fed and not badly hurt (dogWith): hunt odds, a retrieved portion now and then,
  // predator warning (earlier sign, easier waking, a little less risk), and company (mood.js: a
  // companion driver, days alone and the lonely effect suppressed). He can be hurt in boar and
  // predator fights and by storm exposure, treated with herbs or medicine, and can die; starved of
  // food and trust he leaves, and may come back days later to a camp that smells of food again.
  // A dog told to stay scavenges around the camp, so his hunger never falls below a floor while he
  // waits there. All numbers are starting values.
  const DOG = { fromDay: 3, byDay: 6, tameAt: 90, leaveAt: 30, hp: 10, hunt: 0.08, retrieve: 0.2, wake: 0.15, pred: 0.75, returnAfter: 72 };
  const DOG_NAMES = ["Bracken", "Pip", "Sorrel", "Tarn", "Moss", "Juniper", "Flint", "Wren", "Alder", "Briar", "Clover", "Rowan"];
  const dogName = seed => DOG_NAMES[Math.floor(seeded((isInt(seed) ? seed : 1) * 104729 + 977)() * DOG_NAMES.length) % DOG_NAMES.length];
  const emptyDog = seed => ({ state: "wild", trust: 0, hunger: 55, hp: DOG.hp, injury: 0, name: dogName(seed), following: false, x: null, y: null, seen: false, fedDay: 0, feeds: 0, goneAt: null });
  const DOG_STATES = ["wild", "taming", "tamed", "gone", "dead"];
  function cleanDog(v, world, time, seed) {
    const d = emptyDog(seed);
    if (!v || typeof v !== "object") return d;
    d.state = DOG_STATES.includes(v.state) ? v.state : "wild";
    d.trust = Number.isFinite(v.trust) ? clamp(Math.round(v.trust), 0, 100) : 0;
    d.hunger = Number.isFinite(v.hunger) ? clamp(Math.round(v.hunger), 0, 100) : 55;
    d.hp = Number.isFinite(v.hp) ? clamp(Math.round(v.hp), 0, DOG.hp) : DOG.hp;
    d.injury = level(v.injury);
    d.name = typeof v.name === "string" && v.name.trim() ? v.name.trim().slice(0, 24) : d.name;
    d.seen = v.seen === true || d.state !== "wild";
    d.following = v.following === true && d.state === "tamed";
    if (isInt(v.x) && isInt(v.y) && (!world || inside(world, v.x, v.y) && walkable(world, v.x, v.y))) { d.x = v.x; d.y = v.y; }
    d.fedDay = isInt(v.fedDay) && v.fedDay > 0 ? Math.min(v.fedDay, dayNum(time)) : 0;
    d.feeds = isInt(v.feeds) ? clamp(v.feeds, 0, 99) : 0;
    d.goneAt = isInt(v.goneAt) && v.goneAt >= 0 ? Math.min(v.goneAt, time) : null;
    if (d.hp <= 0 && d.state !== "wild") { d.state = "dead"; d.following = false; }
    if (d.state === "dead" || d.state === "gone") d.following = false;
    if (d.state === "tamed" && d.trust < DOG.leaveAt) d.trust = DOG.leaveAt; // a tamed dog in a save keeps the bond he had
    return d;
  }
  // The dog as things stand, defaults filled, without mutating a hand-built state.
  const dogOf = s => cleanDog(s?.dog, null, s?.time || 0, s?.wseed);
  const dogPresent = s => { const d = dogOf(s); return d.seen && ["wild", "taming", "tamed"].includes(d.state) && d.hp > 0; };
  const dogTamed = s => dogOf(s).state === "tamed" && dogOf(s).hp > 0;
  const dogDist = s => { const d = dogOf(s); return d.x == null ? Infinity : Math.abs(d.x - s.x) + Math.abs(d.y - s.y); };
  const dogNear = s => dogPresent(s) && dogDist(s) <= 1;
  // With you and fit to help: the gate on every benefit, so a starved or badly hurt dog helps nobody.
  const dogWith = s => { const d = dogOf(s); return d.state === "tamed" && d.hp > 0 && d.following && d.hunger >= 15 && d.injury < 2; };
  const dogPos = s => { const d = dogOf(s); return dogPresent(s) && d.x != null ? { x: d.x, y: d.y } : null; };
  const dogLabel = s => { const d = dogOf(s);
    return d.state === "dead" ? d.name + " (dead)" : d.state === "gone" ? d.name + " (gone)"
      : d.state === "wild" ? "a wild dog" : d.name + " (" + d.state + ", trust " + Math.round(d.trust) + ", " + (d.hunger < 20 ? "hungry" : d.hunger < 45 ? "peckish" : "fed") + (d.injury ? ", hurt" : "") + (d.state === "tamed" ? d.following ? ", following" : ", staying" : "") + ")"; };
  // What a portion does for the dog: belly and trust. Scraps first (raw meat and fish are his
  // favourites and the castaway's least safe food), berries last and least convincing.
  const DOG_FOOD = { meat: { gain: 55, trust: 34 }, fish: { gain: 45, trust: 28 }, crab: { gain: 35, trust: 24 }, eggs: { gain: 35, trust: 22 }, cooked: { gain: 55, trust: 32 }, stew: { gain: 60, trust: 34 }, soup: { gain: 45, trust: 26 }, trailmix: { gain: 50, trust: 28 }, dried: { gain: 50, trust: 28 }, salted: { gain: 50, trust: 28 }, jam: { gain: 25, trust: 16 }, berries: { gain: 20, trust: 14 } };
  const DOG_PREF = Object.keys(DOG_FOOD);
  const dogFood = (s, want) => DOG_FOOD[want] && s.inv?.[want] > 0 ? want : DOG_PREF.find(k => s.inv?.[k] > 0) || null;
  const foodName = k => Items[k]?.name ? Items[k].name.toLowerCase() : k;
  // Feed one portion (already chosen and in the pack). Mutates state; returns the log line.
  function feedDog(s, item) {
    const d = s.dog = dogOf(s), f = DOG_FOOD[item], day = dayNum(s.time);
    const today = d.fedDay === day ? d.feeds : 0;
    const gain = today === 0 ? f.trust : today === 1 ? Math.ceil(f.trust / 3) : 5; // the first portion of the day wins him; more mostly fills him
    d.fedDay = day; d.feeds = today + 1;
    d.hunger = clamp(d.hunger + f.gain, 0, 100);
    d.trust = clamp(d.trust + gain, 0, 100);
    if (d.state === "wild") d.state = "taming";
    const who = d.state === "tamed" ? d.name : "The dog";
    if (d.state === "taming" && d.trust >= DOG.tameAt) {
      d.state = "tamed"; d.following = true;
      return "You feed the dog " + foodName(item) + ". He eats from your hand, then presses against your leg and stays. He is yours now: you call him " + d.name + ".";
    }
    return "You feed " + who.toLowerCase() + " " + foodName(item) + ". " + (d.state === "tamed"
      ? d.name + " wags his whole body and licks your hand clean."
      : d.trust >= 60 ? "He takes it gently now, and does not back away."
      : d.trust >= 30 ? "He snatches it and eats a few paces off, watching you."
      : "He grabs it and bolts a little way off to eat, eyes on you.");
  }
  // The dog is hurt in a fight he threw himself into. Only a dog who is with you risks it.
  function dogHurt(s, rng, p, cause) {
    const d = dogOf(s);
    if (!dogWith(s) || rng() >= p) return [];
    s.dog = d;
    d.injury = level(d.injury + 1); d.hp = Math.max(0, d.hp - 3);
    if (d.hp <= 0) { d.state = "dead"; d.following = false; return [d.name + " is killed " + cause + ". You bury him where he fell."]; }
    return [d.name + " is hurt " + cause + " (injury " + d.injury + "). Herbs or medicine would help him (treat the dog)."];
  }
  const dogBeside = (s, world) => { // a walkable tile beside the castaway, deterministic in the seed
    const rot = Math.abs(isInt(s.wseed) ? s.wseed : 1) % 4;
    for (let n = 0; n < 4; n++) { const [dx, dy] = DIRS[(n + rot) % 4]; if (walkable(world, s.x + dx, s.y + dy)) return [s.x + dx, s.y + dy]; }
    return [s.x, s.y];
  };
  // One tick of the dog: arrival, hunger and trust, weather, wounds, and trotting after you.
  // He never blocks a path and draws no rolls while wild, so early-game dice are untouched.
  function dogTick(s, mode, rng, world, notes) {
    if (!world || s.hp <= 0 || s.over) return;
    const d = s.dog = dogOf(s), day = dayNum(s.time);
    const drawn = fireNear(s) || FOOD.some(k => s.inv?.[k] > 0) || sheltered(s, world);
    if (!d.seen && d.state === "wild" && day >= DOG.fromDay && (drawn || day >= DOG.byDay)) {
      [d.x, d.y] = dogBeside(s, world); d.seen = true;
      notes.push("A lean wild dog has come to the edge of your camp, drawn by " + (fireNear(s) ? "the firelight" : "the smell of food") + ". He watches you, hungry and wary. Feeding him might win him over (feed the dog).");
      return;
    }
    if (d.state === "gone" && d.goneAt != null && s.time - d.goneAt >= DOG.returnAfter && drawn) {
      [d.x, d.y] = dogBeside(s, world); d.seen = true; d.hunger = 45; d.trust = Math.min(d.trust, 45);
      d.state = d.trust > 0 ? "taming" : "wild"; d.goneAt = null;
      notes.push(d.name + " comes back to the edge of camp, thin and wary, drawn by the smell of food. Feeding him might win him over again.");
      return;
    }
    if (!dogPresent(s)) return;
    const before = d.hunger, dist = dogDist(s), waiting = d.state === "tamed" && !d.following && dist > 3;
    const cover = (d.following || dist <= 1) && sheltered(s, world);
    const foul = ["storm", "thunder", "cold", "rain"].includes(weatherOf(s));
    let drain = mode === "sleep" ? 0.4 : d.following ? 0.8 : 0.55;
    if (foul && !cover) drain += 0.4; // weather and season bite an unsheltered dog; sharing your cover spares him
    if (seasonOf(s) === "winter" && isNight(s.time) && !cover) drain += 0.2;
    d.hunger = clamp(d.hunger - drain, waiting ? 30 : d.state === "wild" ? 30 : 0, 100); // a waiting or wild dog scavenges; a fed bond must be kept up
    if (d.state !== "wild") {
      if (s.time % DAY_LEN === 0 && d.hunger >= 30) d.trust = clamp(d.trust + 2, 0, 100); // days together, fed, build trust too
      if (d.hunger < 20 && !waiting) d.trust = clamp(d.trust - (d.hunger <= 0 ? 0.6 : 0.3), 0, 100);
      for (const [at, line] of [[30, d.name + " is hungry. He needs feeding (feed the dog)."], [15, d.name + " is very hungry and whining at your heels."], [0, d.name + " is starving."]])
        if (before > at && d.hunger <= at) notes.push(line);
      if (d.state === "tamed" && d.trust < DOG.leaveAt && !waiting) {
        d.state = "gone"; d.following = false; d.goneAt = s.time;
        notes.push(d.name + " slips away in the night, too hungry and too little trusted to stay.");
        notes.push(...Mood.grant(s, "homesick"));
        return;
      }
      if (d.state === "taming" && d.trust <= 0 && d.hunger <= 0) {
        d.state = "gone"; d.goneAt = s.time;
        notes.push("The dog gives up on you and melts back into the trees.");
        return;
      }
    }
    // Wounds: a bad one bleeds, a mild one mends on a full belly; storm exposure can hurt him.
    if (d.injury >= 2 && s.time % 6 === 0) d.hp = Math.max(0, d.hp - 1);
    else if (d.injury === 1 && d.hunger > 50 && rng() < 0.03) { d.injury = 0; notes.push(d.name + "'s wound has healed over."); }
    if (d.injury < 2 && d.hunger > 50 && d.hp < DOG.hp && s.time % 12 === 0) d.hp++;
    if (foul && !cover && ["storm", "thunder"].includes(weatherOf(s)) && d.state !== "wild" && rng() < 0.01) {
      d.injury = level(d.injury + 1); d.hp = Math.max(0, d.hp - 2);
      notes.push(d.name + " is hurt out in the storm. Sharing shelter would spare him.");
    }
    if (d.hp <= 0) {
      d.state = "dead"; d.following = false;
      notes.push(d.name + " dies of his wounds. You bury him by the camp.");
      notes.push(...Mood.grant(s, "homesick"));
      return;
    }
    if (d.state === "tamed") s.effects = (s.effects || []).filter(e => e.kind !== "lonely"); // company, quietly
    // Trotting after you: a tile a tick, two when left well behind. Greedy and deterministic;
    // if no step closes the gap he waits where he is rather than blocking anything.
    if (d.following && d.x != null) {
      for (let step = 0, steps = dogDist(s) > 5 ? 2 : 1; step < steps && dogDist(s) > 1; step++) {
        const here = dogDist(s), next = neighbours(world, d.x, d.y).filter(([a, b]) => walkable(world, a, b))
          .sort((p, q) => Math.abs(p[0] - s.x) + Math.abs(p[1] - s.y) - (Math.abs(q[0] - s.x) + Math.abs(q[1] - s.y)))[0];
        if (!next || Math.abs(next[0] - s.x) + Math.abs(next[1] - s.y) >= here) break;
        [d.x, d.y] = next;
      }
    }
  }

  // The kind of place an act needs you to stand at, when you are not there yet and the act could otherwise work. null = nothing to do.
  const NEEDS_AT = Object.fromEntries(Object.entries(ACTS).filter(([, a]) => a.at).map(([k, a]) => [k, a.at]));
  function approach(s, world, act, step) {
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
    if (act === "hut") return atKind(s, world, "upgradable", s.x, s.y) || hutHere(s) ? null : findNear(world, s, "upgradable") ? "upgradable" : null;
    if (act === "stash") return atKind(s, world, "storageroom", s.x, s.y) ? null : findNear(world, s, "storageroom") ? "storageroom" : "storage";
    if (act === "retrieve") return atKind(s, world, "storagefull", s.x, s.y) ? null : findNear(world, s, "storagefull") ? "storagefull" : "storage";
    if (act === "plant") return atKind(s, world, "gardenempty", s.x, s.y) ? null : findNear(world, s, "gardenempty") ? "gardenempty" : "garden";
    if (act === "harvest") return atKind(s, world, "gardenripe", s.x, s.y) ? null : findNear(world, s, "gardenripe") ? "gardenripe" : "garden";
    if (act === "raft" && s.raft) return raftHere(s) ? null : "raft"; // mending (or refusing) happens at the raft, not any shore
    if (act === "feed" || act === "stay" || (act === "treat" && step?.item === "dog"))
      return dogPresent(s) && dogDist(s) > 1 ? "dog" : null; // walk to the dog first; an unseen or gone dog is refused in place
    if (act === "cook" && (RECIPES[step?.item] ? RECIPES[step.item].fire : raw(s) > 0)) kind = "fire";
    if (act === "signal" && s.inv.wood >= WOOD.signal && !s.signalDays.includes(dayNum(s.time)) && !raining(s)) kind = "rocks";
    if (act === "flash") return !s.inv.mirror || !mirrorSky(s) || s.mirrorDay === dayNum(s.time) || s.signalDays.includes(dayNum(s.time)) ? null // refused in place, not after a walk
      : lookoutHere(s) || atKind(s, world, "rocks", s.x, s.y) ? null : "rocks"; // high ground: the rocks, or his own platform
    if (act === "respects") return atKind(s, world, "remains", s.x, s.y) ? null : foundCamps(s).some(c => c.respectsDay !== dayNum(s.time)) ? "remains" : null;
    return kind && !atKind(s, world, kind, s.x, s.y) ? kind : null;
  }

  // A clear midday sun on heavy clothes (or heavy clothes right beside a fire) with no shade: thirst and tiredness come faster.
  const overheating = (s, world) => !sheltered(s, world) && ((weatherOf(s) === "heat" && !isNight(s.time) && (s.time % DAY_LEN) >= 2 && (s.time % DAY_LEN) < SEASONS[seasonOf(s)].nightFrom && clothes(s).warm >= 0.15)
    || (clothes(s).warm >= HEAVY && ((["clear", "calm"].includes(weatherOf(s)) && !isNight(s.time) && (s.time % DAY_LEN) >= 4 && (s.time % DAY_LEN) < 12) || fireNear(s))));
  // How well a sleeper rests: shelters are floored with boughs, a bed makes the open ground tolerable, bare ground is the worst.
  const restQuality = (s, world) => hutHere(s) ? (bedHere(s) ? HUT_REST : SNUG) : sheltered(s, world) ? (bedHere(s) ? SNUG : 1) : bedHere(s) ? 0.75 : RATE.sleepRough; // the cave rests like a shelter; a hut alone rests like a bed under a roof
  // What mood.js needs to know about the world, in one place: weather, cover, discoveries, signal
  // progress, how the last sleep went, and willpower (grit damps the bad drivers).
  const moodContext = (s, world) => ({ weather: weatherOf(s), sheltered: sheltered(s, world), hut: hutHere(s), bed: bedHere(s), fire: fireNear(s),
    discoveries: Sites.KINDS.filter(k => seenSite(s, k)).length + foundCamps(s).length, signals: (s.signalDays || []).length,
    raft: s.raft ? 1 : Math.min(1, (s.inv?.raftpart || 0) / RAFT_PARTS),
    dog: dogTamed(s) && (dogOf(s).following || dogDist(s) <= 1), dogName: dogOf(s).name,
    restQ: Number.isFinite(s.lastRest) ? s.lastRest : undefined, grit: mods(s).grit });
  // ---- Dreams, omens, milestones (brainstorm 4; tables and selection in dreams.js) ----
  // The standing facts a milestone can be read off, for the clock thresholds and the silent
  // old-save backfill in cleanState. Day thresholds read off the clock; winter is the first
  // winter season (from day 91, then every 120).
  function milestoneFacts(s, world) {
    const day = dayNum(s.time);
    return {
      fire: (s.fires || []).some(f => f.until > s.time) || (s.signalDays || []).length > 0,
      shelter: (s.shelters || []).length > 0,
      hut: (s.huts || []).length > 0,
      dog: dogTamed(s),
      site: Sites.KINDS.some(k => seenSite(s, k)),
      signal: (s.signalDays || []).length > 0,
      raftpart: (s.inv?.raftpart || 0) > 0 || !!s.raft,
      raft: !!s.raft,
      day7: day >= 7, day30: day >= 30, day100: day >= 100,
      winter: seasonOf(s) === "winter"
    };
  }
  const bumpMood = (s, n) => { if (n) s.mood = clamp(Mood.moodOf(s) + n, 0, 100); };
  // Mark the named milestones (the transitions the caller just saw: an act finished, a place
  // found, a day threshold crossed in tick) and apply their morale: a bounded mood lift and an
  // effect through Mood.grant (opposites and the cap still apply). Returns log notes. Standing
  // facts alone never award: an inherited hut or a camp found standing is not his first, and an
  // old save's proven firsts are backfilled silently in cleanState. Never for the dead or the
  // rescued: the tale is over, and a threshold crossed dying is not a morale event.
  function milestoneNotes(s, kinds) {
    if (s.over || s.hp <= 0) return [];
    const notes = [];
    for (const kind of kinds) {
      const r = Dreams.award(s, kind, dayNum(s.time));
      if (!r) continue;
      bumpMood(s, r.mood);
      notes.push(r.line, ...(r.effect ? Mood.grant(s, r.effect, r.effectDur) : []));
    }
    return notes;
  }
  // The clock thresholds tick watches: a week, a month, a hundred days, the first winter day.
  const thresholdKinds = s => { const f = milestoneFacts(s); return ["day7", "day30", "day100", "winter"].filter(k => f[k]); };
  // The dream on waking from a sleep, once a day: seeded from the world and the wake day, so
  // the same night always dreams the same and no turn dice are spent. State bends the weights
  // (dreams.js); a prophetic dream hints at the true tomorrow with intuition-bound reliability.
  function dreamNotes(s, world) {
    const day = dayNum(s.time), om = s.omens = Dreams.omensOf(s, day);
    if (s.over || s.hp <= 0 || om.dreamDay === day) return [];
    const dog = dogOf(s), recent = Dreams.milestoneList(s).some(m => ["site", "signal"].includes(m.kind) && day - m.day <= 2)
      || (s.signalDays || []).some(d => day - d <= 1);
    const rng = seeded((isInt(s.wseed) ? s.wseed : 1) * 6151 + day * 31337 + 11);
    const dream = Dreams.pickDream({ mood: Mood.moodOf(s), hunger: s.hunger, thirst: s.thirst, illness: s.illness, injury: s.injury,
      dog: dog.state, dogName: dog.name, season: seasonOf(s), homesick: Mood.has(s, "homesick"), lonely: Mood.has(s, "lonely"),
      recentDiscovery: recent, signals: (s.signalDays || []).length, predatorKnown: predatorsKnown(s), intuition: s.char?.intuition }, rng);
    om.dreamDay = day; om.dreamKind = dream.kind;
    let line = dream.line;
    if (dream.kind === "omen") {
      const tomorrow = weatherOfDay(s.wseed, day + 1);
      line = Dreams.prophecy({ intuition: s.char?.intuition, weatherCode: tomorrow, weatherName: WEATHER[tomorrow].name,
        foul: ["rain", "storm", "thunder", "cold", "fog", "heat"].includes(tomorrow),
        shipIn: (() => { const n = nextShipIn(s.wseed, day + 1, 1); return n == null ? null : n + 1; })(),
        predator: day >= PREDATORS.fromDay - 1 && predatorRisk({ ...s, fires: [], torchUntil: 0 }, world) > 0,
        weatherNames: WEATHER_DAILY.map(k => WEATHER[k].name) }, rng).text;
    }
    bumpMood(s, dream.mood);
    if (dream.clear) s.effects = (s.effects || []).filter(e => e.kind !== dream.clear);
    return [line, ...(dream.effect ? Mood.grant(s, dream.effect, dream.effectDur || undefined) : [])].filter(Boolean);
  }
  // A rare omen while awake, seeded from the world and the tick (no turn dice spent), at most
  // one in three days and none on day 1. Strange tracks feed the one predator-sign state: they
  // warn a day early like the lookout's, and that night nothing closes in (predatorTick).
  const OMEN_P = 0.008, OMEN_GAP = 3;
  function omenNotes(s, mode, world) {
    const day = dayNum(s.time), om = s.omens = Dreams.omensOf(s, day);
    if (mode === "sleep" || s.over || s.hp <= 0 || day < 2 || day - om.omenDay < OMEN_GAP) return [];
    if (seeded((isInt(s.wseed) ? s.wseed : 1) * 97 + s.time * 131 + 17)() >= OMEN_P) return [];
    const code = world ? tile(world, s.x, s.y) : null, tomorrow = weatherOfDay(s.wseed, day + 1);
    const omen = Dreams.pickOmen({ hour: s.time % DAY_LEN, weather: weatherOf(s), code,
      nearWater: code === "S" || (world ? nearTile(world, s.x, s.y, "W") : false),
      signKnown: predatorsKnown(s), shipSoon: (nextShipIn(s.wseed, day, 1) ?? 99) <= 1,
      tomorrowFoul: ["rain", "storm", "thunder", "cold", "fog", "heat"].includes(tomorrow) },
      seeded((isInt(s.wseed) ? s.wseed : 1) * 271 + s.time * 17 + 3));
    if (!omen) return [];
    om.omenDay = day; om.omenKind = omen.kind;
    if (omen.sky) om.skyUntil = s.time + DAY_LEN;
    if (omen.sign && !predatorsKnown(s)) s.predators = { ...emptyPredators(), ...s.predators, sign: day };
    bumpMood(s, omen.mood);
    return [omen.line, ...(omen.effect ? Mood.grant(s, omen.effect, omen.effectDur || undefined) : [])];
  }
  // ---- Time ----
  const level2 = (s, k, d) => { s[k] = level(s[k] + d); };
  // Advance one tick. mode is "move", "work" or "sleep". Returns notes about what just happened (low needs, damage).
  // world is only for what stands on a tile (a rack in the sun); without it drying still works, just never faster.
  function tick(s, mode, rng = Math.random, world) {
    const notes = [], before = { hunger: s.hunger, thirst: s.thirst, warmth: s.warmth, energy: s.energy }, wasHot = overheating(s, world);
    const sky = weatherOf(s);
    s.time++;
    const w = wx(s), turn = turnNote(sky, weatherOf(s));
    if (turn) notes.push(turn);
    if (s.time % DAY_LEN === 0 && shipToday(s)) notes.push(SAIL_NOTE);
    if (s.time % DAY_LEN === 0 && seasonOfDay(dayNum(s.time)) !== seasonOfDay(dayNum(s.time) - 1)) notes.push(SEASONS[seasonOf(s)].turn);
    // Wind and rain eat open fires faster; a shelter on the fire's tile keeps it burning.
    if (w.drain > 1) for (const f of s.fires || []) if (!(s.shelters || []).includes(f.x + "," + f.y)) f.until -= Math.floor((w.drain - 1) * FIRE_LEVELS[fireLevelAt(s, f.x, f.y)].drainShare); // walls blunt wind and rain; a chimney shrugs both off
    s.fires = (s.fires || []).filter(f => f.until > s.time);
    // A carried torch burns down, and rain, storm or sleep put it out (a shelter keeps the rain off it).
    if (s.torchUntil > 0) {
      if (mode === "sleep") { s.torchUntil = 0; notes.push("Your torch goes out as you settle to sleep."); }
      else if (["rain", "storm", "thunder"].includes(weatherOf(s)) && !sheltered(s, world)) { s.torchUntil = 0; notes.push("The rain kills your torch."); }
      else if (s.torchUntil <= s.time) { s.torchUntil = 0; notes.push("Your torch burns out."); }
    }
    if (mode !== "sleep" && stokeFire(s, true)) notes.push("The fire is burning low, so you add a log.");
    // Worn clothes wear out: a tick of wear awake, more at work and out in rain or a storm. At a quarter left they keep only
    // half the cold and rain out (clothes()), but they never fall apart to nothing; repair brings them back.
    if (mode !== "sleep") {
      const rate = 1 + (mode === "work" ? 1 : 0) + (!sheltered(s, world) ? (w.wet >= 14 ? 2 : w.wet >= 8 ? 1 : 0) : 0);
      for (const slot of SLOTS) {
        const k = s.worn?.[slot], g = GARMENTS[k];
        if (!g) continue;
        if (!isInt(s.wear?.[k])) s.wear = { ...s.wear, [k]: g.life };
        const before = s.wear[k];
        s.wear[k] = Math.max(0, before - rate);
        if (before > g.life / 4 && s.wear[k] <= g.life / 4) notes.push("Your " + g.name + " is wearing thin; it keeps only half the cold and rain out now.");
      }
    }
    // Food past its life rots away, oldest batches first; one note however much goes.
    const rotted = [];
    for (const k of PERISH) {
      const list = s.batches?.[k];
      if (!list?.length) continue;
      const keep = list.filter(b => s.time - b[1] < Items[k].life.gone / w.spoil), lost = list.reduce((n, b) => n + b[0], 0) - keep.reduce((n, b) => n + b[0], 0);
      if (lost) { s.batches[k] = keep; s.inv[k] = Math.max(0, s.inv[k] - lost); rotted.push(k); }
    }
    if (rotted.length) notes.push("Some of your " + rotted.map(k => k === "cooked" ? "cooked food" : k === "dried" ? "dried food" : k).join(" and ") + (rotted.length > 1 || rotted[0] === "berries" ? " have" : " has") + " rotted.");
    // Stored food ages at STORE_RATE: a batch's effective age is what it had when put in, plus half the
    // time since. Past its life (weather still counts) it rots in the pit, one note however much goes.
    if (s.stores?.length) {
      let lost = false;
      for (const t of s.stores) for (const k of Object.keys(t.food || {})) {
        const keep = t.food[k].filter(b => (b[2] - b[1]) + (s.time - b[2]) * STORE_RATE < Items[k].life.gone / w.spoil);
        if (keep.length !== t.food[k].length) lost = true;
        if (keep.length) t.food[k] = keep; else delete t.food[k];
      }
      if (lost) notes.push("Some food in your storage pit has rotted.");
    }
    // Garden growth: rain and summer hurry it, a calm clear spell helps, cold, fog, storm and winter slow it. Ripe is
    // announced once; left OVERRIPE ticks past ripe the crop rots where it grew.
    if (s.gardens?.length) {
      const rate = ({ rain: 1.5, drizzle: 1.4, clear: 1.15, calm: 1.25, heat: 0.8, overcast: 1, fog: 0.75, cold: 0.5, storm: 0.5, thunder: 0.5 }[weatherOf(s)] ?? 1) * SEASONS[seasonOf(s)].garden;
      for (const t of s.gardens) {
        if (t.planted == null) continue;
        if (s.time >= t.done + OVERRIPE) { t.planted = null; t.done = null; notes.push("The berries in your garden plot have rotted on the bush."); continue; }
        const was = s.time - 1 < t.done;
        if (s.time < t.done) t.done -= rate - 1;
        if (was && s.time >= t.done) notes.push("Berries are ripe in your garden plot.");
      }
    }
    // What hangs on a rack dries: done is when it will be ready, and each tick moves it by the weather's dry rate (rain and drizzle
    // pause it, heat and a calm spell hurry it, fog and cold slow it), sun on sand doubles the pace, and a fire beside the rack
    // smokes it three times as fast, rain or not.
    // Once ready it keeps for dried food's life, then rots on the rack.
    if (s.drying?.length) {
      const sunny = ["clear", "calm", "heat"].includes(weatherOf(s));
      s.drying = s.drying.filter(d => {
        if (s.time >= d.done + Items.dried.life.gone / w.spoil) { notes.push("The dried " + d.kind + " on the rack has rotted."); return false; }
        const was = s.time - 1 < d.done; // not ready before this tick
        if (s.time < d.done) {
          const smokeFire = (s.fires || []).find(f => f.until > s.time && Math.abs(f.x - d.x) + Math.abs(f.y - d.y) <= 1);
          const rate = smokeFire ? DRY_TICKS / SMOKE_TICKS * (firepitAt(s, smokeFire.x, smokeFire.y) ? 1.5 : 1) : Math.min(2.5, w.dry * (sunny && world && tile(world, d.x, d.y) === "S" ? 2 : 1)); // a pit fire smokes half again as fast
          d.done -= rate - 1;
        }
        if (was && s.time >= d.done) notes.push("The " + d.kind + " on the rack has dried.");
        return true;
      });
    }
    const sleeping = mode === "sleep", ill = Cd.effects(s), had = Cd.labels(s), cover = sheltered(s, world), warm = fireNear(s), sick = ill.drain, m = mods(s), dress = clothes(s), hot = overheating(s, world), fx = Mood.modifiers(s), hurt0 = s.injury; // sick: the illness stage drain (conditions.js)
    s.hunger -= RATE.hunger * m.hunger * (sleeping ? 0.5 : fx.drain) * sick; // mood and effects bend the drain while awake, bounded in mood.js
    s.thirst -= RATE.thirst * m.thirst * (sleeping ? 0.5 : fx.drain) * sick * (hot ? 1.25 : 1) * (cover ? 1 + (w.thirst - 1) / 2 : w.thirst);
    s.energy += sleeping ? RATE.sleepEnergy * restQuality(s, world) * fx.rest * ill.rest * (cover ? 1 : w.rest) : -RATE.energy * m.tire * ill.tire * fx.drain * (mode === "move" ? 1.2 : 1) * (hot ? 1.2 : 1);
    let cold = WARM.night + (WARM.day - WARM.night) * daylight(s.time) + w.chill;
    if (cold < 0 && cover) cold *= hutHere(s) ? WARM.shelterKeeps / 2 : WARM.shelterKeeps; // hut walls keep twice the cold out
    if (cold < 0) cold *= m.cold * ill.cold * (1 - dress.warm); // clothes keep part of the cold out
    // Wet clothes pull heat away (a shelter keeps most of that off too); rain soaks you unless you are under cover or your clothes shed it, and fire, cover and clear air dry you.
    cold -= s.wet / WET.chill * (hutHere(s) ? 0.25 : cover ? 0.5 : 1);
    s.warmth += cold + (warm ? WARM.fire : torchLit(s) ? 1 : 0); // a torch is a little warmth in the hand
    if (w.wet && !cover) s.wet += w.wet * (1 - dress.rain);
    else s.wet -= warm ? WET.dryFire : cover ? WET.dryCover : WET.dryClear * w.dry;
    s.wet = clamp(s.wet, 0, MAX_NEED);
    for (const k of ["hunger", "thirst", "warmth", "energy"]) s[k] = clamp(s[k], 0, MAX_NEED);
    // Damage from empty needs and from untreated injury or illness.
    let dmg = (s.thirst <= 0 ? DMG.thirst : 0) + (s.hunger <= 0 ? DMG.hunger : 0) + (s.warmth <= 0 ? DMG.cold : 0)
      + (s.injury >= 2 ? DMG.bleed : 0) + (s.illness >= MAX_LEVEL ? DMG.sick : 0);
    if (dmg) { s.hp = Math.max(0, s.hp - dmg); }
    else if (s.hp < s.max - ill.maxHp && s.time % Math.round(REGEN_EVERY * m.heal * ill.heal) === 0 && s.injury === 0 && s.illness === 0 && s.hunger >= REGEN_AT && s.thirst >= REGEN_AT && s.warmth >= REGEN_AT) s.hp++;
    // Going without adds up. A wasted body cannot hold as much health.
    Cd.age(s, sleeping, m);
    s.hp = Math.min(s.hp, s.max - Cd.effects(s).maxHp);
    for (const label of Cd.labels(s)) if (!had.includes(label)) notes.push("You are " + label + ".");
    // Chills make you ill; the cold ground takes its toll on someone sleeping rough at night with no fire.
    if (s.warmth < LOW && rng() < 0.06 + (s.wet >= 50 ? WET.sick : 0)) sicken(s, "exposure");
    if (sleeping && !cover && !bedHere(s) && !warm && isNight(s.time) && rng() < 0.05) { sicken(s, "exposure"); notes.push("The cold ground chills you to the bone."); }
    // The illness itself, stage by stage (conditions.js ILLNESS): it sinks when he is cold, wet,
    // hungry, thirsty or working through it, and lifts with rest under cover (a hut best), warmth,
    // food and drink in him, and remedy care (tea, broth, herbs, medicine: s.sick.careUntil).
    // A stage holds at least a few ticks before it can sink further, so one bad hour never cascades.
    if (s.illness > 0 && s.hp > 0) {
      s.sick = Cd.cleanSick(s.sick, s.time, s.illness);
      const stage = Cd.illnessStage(s), care = s.sick.careUntil > s.time;
      if (!sleeping && stage.vomit && s.time - s.sick.lastVomit >= 6 && rng() < stage.vomit) {
        s.sick.lastVomit = s.time; s.thirst = clamp(s.thirst - 8, 0, MAX_NEED); s.hunger = clamp(s.hunger - 5, 0, MAX_NEED); s.energy = clamp(s.energy - 3, 0, MAX_NEED);
        notes.push("You are sick where you stand, and feel wrung out.");
      }
      const hardship = (s.warmth < 35 ? 1 : 0) + (s.wet >= 60 ? 1 : 0) + (s.hunger < LOW ? 1 : 0) + (s.thirst < LOW ? 1 : 0) + (!sleeping && mode === "work" && s.illness >= 2 ? 1 : 0);
      const resting = sleeping ? (hutHere(s) ? 2 : cover ? 1.6 : bedHere(s) || warm ? 1.1 : 0.4) : warm || cover ? 0.35 : 0.15;
      const fed = s.hunger >= 40 && s.thirst >= 40 && s.warmth >= 40 ? 1.3 : s.hunger < LOW || s.thirst < LOW ? 0.5 : 1;
      // Recovery is rest's work: sleeping, or awake only under remedy care by cover or fire.
      const recover = s.time > s.sick.changed ? [0, 0.09, 0.045, 0.018][s.illness] * resting * fed * (care ? 2.2 : 1) * (sleeping || care && (cover || warm) ? 1 : 0) : 0; // a stage just gained holds the tick
      const sink = s.illness < MAX_LEVEL && s.time - s.sick.changed >= 6 && hardship > 0 && !care
        ? 0.008 * hardship * (sleeping && cover ? 0.3 : 1) : 0;
      if (rng() < recover) {
        s.illness--; s.sick.changed = s.time;
        if (!s.illness) { s.sick = Cd.emptySick(); notes.push("The illness lifts. You feel yourself again."); }
        else notes.push("The illness eases: you are only " + Cd.illnessLabel(s) + " now.");
      } else if (rng() < sink) {
        sicken(s, s.sick.cause);
        notes.push("The illness deepens: you are " + Cd.illnessLabel(s) + " now. " + Cd.illnessStage(s).hint.replace(/^./, c => c.toUpperCase()) + ".");
      }
    }
    if (s.injury === 1 && s.energy >= 50 && s.hunger >= REGEN_AT && rng() < 0.04) level2(s, "injury", -1);
    predatorTick(s, mode, rng, world, notes); // after the tick's own damage: a wound from tonight bleeds from the next tick
    dogTick(s, mode, rng, world, notes); // the dog arrives, hungers, heals, leaves, or trots after you
    // Lightning in a thunderstorm: a small chance a tick in the open, twice on high ground; cover is safe. Injury, never death outright.
    if (w.bolt > 0 && !cover && s.hp > 0 && !s.over && rng() < w.bolt * (world && ["R", "H"].includes(tile(world, s.x, s.y)) ? 2 : 1)) {
      if (s.injury < MAX_LEVEL) s.injury = level(s.injury + 1);
      notes.push("Lightning strikes close enough to throw you down, stunned and hurt.");
    }
    if (hot && !wasHot) notes.push("You are overheating in these heavy clothes.");
    // Mood drifts toward its target and effects run out (mood.js); a fresh injury leaves him sore, and a
    // storm night in the open leaves him homesick. Gain and expiry lines only, never the drift itself.
    if (s.hp > 0) {
      if (s.injury > hurt0) notes.push(...Mood.grant(s, "sore"));
      if (sleeping && !cover && isNight(s.time) && ["storm", "thunder"].includes(weatherOf(s))) notes.push(...Mood.grant(s, "homesick"), ...Mood.grant(s, "chilled"));
      notes.push(...Mood.age(s, moodContext(s, world)));
      notes.push(...omenNotes(s, mode, world)); // a rare sign while awake (dreams.js), seeded, days apart
      notes.push(...milestoneNotes(s, thresholdKinds(s))); // day thresholds and the first winter day land here, mid-plan if need be
    }
    for (const [k, label] of [["hunger", "You are starving."], ["thirst", "You are parched."], ["warmth", "You are freezing."], ["energy", "You can barely stay awake."]])
      if (before[k] >= LOW && s[k] < LOW) notes.push(label);
    for (const k of ["hunger", "thirst"]) if (before[k] >= LOW / 2 && s[k] < LOW / 2) { const l = learn(s, k); if (l) notes.push(l); }
    if (s.hp <= 0) { s.over = true; s.cause = s.thirst <= 0 ? "died of thirst" : s.warmth <= 0 ? "froze to death" : s.hunger <= 0 ? "starved" : s.injury >= 2 ? "bled out" : "died of illness"; notes.push("You die: " + s.cause + "."); }
    return notes;
  }
  // Advance n ticks. Exhaustion makes you collapse and sleep rough for a few ticks. Returns notes.
  function advance(s, n, mode, rng = Math.random, world) {
    const notes = [];
    for (let i = 0; i < n && !s.over; i++) {
      notes.push(...tick(s, mode, rng, world));
      if (!s.over && s.energy <= 0 && mode !== "sleep") {
        notes.push("You collapse from exhaustion.");
        const l = learn(s, "energy"); if (l) notes.push(l);
        for (let j = 0; j < COLLAPSE_TICKS && !s.over; j++) notes.push(...tick(s, "sleep", rng, world));
      }
    }
    return notes;
  }

  // Climbing the lookout: places within three tiles are spotted (seen, not looted), animal sign within
  // two is read, and tomorrow's sky is judged from up high. Returns { found: [site kinds], sign: [kinds] }.
  function scanLookout(s, world) {
    const found = [];
    for (const p of Sites.sites(world)) {
      if (seenSite(s, p.kind) || Math.abs(p.x - s.x) + Math.abs(p.y - s.y) > 3) continue;
      s.sites = { ...Sites.cleanSites(s.sites), [p.kind]: { ...siteState(s, p.kind), seen: true } };
      found.push(p.kind);
    }
    const sign = [...new Set(animals(world).filter(a => Math.abs(a.x - s.x) + Math.abs(a.y - s.y) <= 2).map(a => a.kind))];
    return { found, sign };
  }
  // What an action may use of the engine. Built on demand, once, so the order of definitions above does not matter.
  let E = null;
  const env = () => E || (E = { wantsSpear, recalls, Items, ACTS, BED, DRINK, DRY_TICKS, EAT, ESCAPE_SIGNALS, MAX_RACKS, raining, shipToday, shipHint, mirrorOdds, mirrorSky, foundCamps, FIRE_TICKS, FOOD, GARMENTS, TOOLS, hasTool, toolUses, toolKnown, useTool, repairCost, HOME_RANGE, LOW, MAX_LEVEL, MAX_NEED, RAW, SIGNAL_TICKS, SLOTS, STIFF_TICKS, WOOD, advance, atKind, bedHere, bestFood, builder, boarOdds, predatorRisk, predatorsKnown, dayNum, dry, findWhere, fireNear, foodRisk, gameAt, animalAt, ANIMALS, haul, here, homeGo, isNight, knows, learn, level, mods, nearKind, rackAt, SITES: Sites.SITES, siteAt: Sites.siteAt, siteState, caveHere, trapAt, trapOutcome, TRAPS, MAX_TRAPS, spent, take, raw, sheltered, skill, spoiled, stock, stokeFire, stormy, tile, unstock, waterAt, waterRisk, wearIt, weatherOf, waterCap, canBoil, carried, setWater, sickRisk, POLLUTION, moodAte: (s, k) => Mood.ate(s, k, Items[k]?.eat?.wellFed), RECIPES, recipeNeeds, recipeMissing, canRecipe, sicken, illnessStage: Cd.illnessStage, illnessLabel: Cd.illnessLabel, cleanSick: Cd.cleanSick, emptySick: Cd.emptySick, moodGrant: (s, k) => Mood.grant(s, k), BUILDINGS, FIRE_LEVELS, fireLevelAt, STORE_CAP, STORE_RATE, GROW_TICKS, GARDEN_YIELD, PLANT_BERRIES, FIRE_TICKS_PIT, hutHere, storeAt, firepitAt, FIRE_LEVELS, fireLevelAt, lookoutAt, lookoutHere, gardenAt, gardenRipe, gardenYield, benchAt, benchHere, buildHave, canPayBuild, payBuild, garmentMake, storedCount, storedFood, scanLookout, forecast, SEASONS, seasonOf, torchLit, TORCH_TICKS, raftHere, raftOdds, raftLostOdds, raftSupplies, RAFT_PARTS, DOG, dogOf, dogPresent, dogTamed, dogWith, dogNear, dogDist, dogPos, dogLabel, dogFood, feedDog, dogHurt, foodName, walkable });

  // ---- Executing one act ----
  const bestFood = s => FOOD.find(f => s.inv[f] > 0) || null;
  const raw = s => RAW.reduce((n, k) => n + s.inv[k], 0);
  // Which skills an act trains. A success teaches more than a failure; intelligence and traits set the speed.
  // Acts train what their entry says; a boar fight or escape trains too.
  const TRAINS = { fight: ["fighting"], flee: ["sneaking"], ...Object.fromEntries(Object.entries(ACTS).filter(([, a]) => a.trains).map(([k, a]) => [k, a.trains])) };
  const skill = (s, k) => Ch.levelOf(s.xp?.[k]);
  const knows = (s, topic) => Ch.knows(s.char, s.xp, s.lessons, topic);
  // Knowing is not remembering: a clouded mind skips the careful habits. Typed orders are still carried out.
  const recalls = (s, topic) => knows(s, topic) && !Cd.foggy(s);
  // Who makes a proper camp (a shelter with a bed of leaves in it, and a fire) without being told: someone who knows to keep off the bare ground,
  // or a clever hand with some building behind him. It is who he is, not how he feels: tiredness and hunger make the work slower and rougher
  // through the usual odds, they do not decide whether he does it.
  const builder = s => knows(s, "bed") || (Ch.levelOf(s.xp?.building) >= 2 && (s.char?.int ?? 3) >= 4);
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
      s.xp = { ...s.xp, [k]: Math.min(Ch.xpFor(Ch.MAX_LEVEL), (s.xp?.[k] || 0) + Math.round((ok ? 6 : 3) * mods(s).learn * Cd.effects(s).learn * Mood.modifiers(s).xp * 10) / 10) };
      if (skill(s, k) > before) notes.push("Your " + k + " is now level " + skill(s, k) + ".", ...Mood.grant(s, "inspired")); // mastering something inspires, like a discovery
    }
    return notes;
  }
  function doAct(s, world, act, rng = Math.random, opts = {}) {
    const t0 = s.time, hurt0 = s.injury, was = { dog: dogTamed(s), raft: !!s.raft, site: Sites.KINDS.some(k => seenSite(s, k)) };
    const ev = perform(s, world, act, rng, opts);
    const risk = WORKY.includes(act) && s.time > t0 && !s.over ? Cd.effects(s).accident : 0;
    if (risk && rng() < risk - mods(s).sense && s.injury < MAX_LEVEL) { s.injury++; ev.notes.push("Your hands are clumsy with tiredness and you hurt yourself."); }
    // What the act leaves him feeling (mood.js): a good sleep under cover rests him, bare ground leaves
    // him sore, time by a fire warms him, a fresh injury makes him sore. Notes join the act's own.
    if (ev.ok && act === "sleep") {
      s.lastRest = restQuality(s, world);
      if (s.lastRest >= 1) ev.notes.push(...Mood.grant(s, "rested"));
      else if (s.lastRest <= RATE.sleepRough) ev.notes.push(...Mood.grant(s, "sore"));
      if (fireNear(s)) ev.notes.push(...Mood.grant(s, "warmed"));
    }
    if (ev.ok && act === "wait" && fireNear(s)) ev.notes.push(...Mood.grant(s, "warmed")); // resting by the fire
    if (ev.ok && act === "sleep") ev.notes.push(...dreamNotes(s, world)); // one dream a day, on waking; a nightmare can cancel the rested feeling
    if (s.injury > hurt0 && !ev.notes.some(n => /sore/.test(n))) ev.notes.push(...Mood.grant(s, "sore"));
    // Firsts land as the act finishes: a fire or signal lit (seen by a ship or not), a shelter
    // or hut raised, a raft part made, the raft assembled (not mended), the dog won over.
    // Tick already marked the day thresholds; a place found marked itself in discover().
    if (ev.ok) ev.notes.push(...milestoneNotes(s, [
      ...(act === "fire" ? ["fire"] : []), ...(act === "shelter" ? ["shelter"] : []), ...(act === "hut" ? ["hut"] : []),
      ...(act === "signal" || act === "flash" ? ["signal"] : []), ...(act === "make" && opts.item === "raftpart" ? ["raftpart"] : []),
      ...(act === "raft" && !was.raft && s.raft ? ["raft"] : []), ...(!was.dog && dogTamed(s) ? ["dog"] : []),
      ...(!was.site && Sites.KINDS.some(k => seenSite(s, k)) ? ["site"] : []) // spotted from a lookout (climb); walking finds mark themselves in discover()
    ]));
    if (s.time > t0 && !(s.over && !s.escaped)) { ev.gains = train(s, act, ev.ok); if (ev.enc) ev.gains.push(...train(s, ev.enc, ev.won)); }
    return ev;
  }
  // Put a garment on: it leaves the pack, and whatever it replaces goes back into it.
  function wearIt(s, name) {
    const slot = GARMENTS[name].slot, old = s.worn?.[slot];
    s.gear = (s.gear || []).filter(g => g !== name);
    if (old) s.gear = [...new Set([...s.gear, old])].slice(-8);
    s.worn = { ...s.worn, [slot]: name };
    if (!isInt(s.wear?.[name])) s.wear = { ...s.wear, [name]: GARMENTS[name].life };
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
    if (spent(s, act, s.x, s.y)) return r(false, SPENT_MSG[act]);
    let luck = 0;
    const roll = () => {
      const p = chance(s, act, world, opts), u = rng(), ok = u < p;
      luck = ok ? (u < p * CRIT ? 1 : 0) : u > 1 - (1 - p) * CRIT ? -1 : 0;
      return ok;
    };
    const spend = () => { const t = ticksFor(s, act, world); return advance(s, t + (luck < 0 ? 1 : luck > 0 && t >= 3 ? -1 : 0), "work", rng, world); };
    const fate = ok => ok ? (luck > 0 ? " A stroke of luck." : "") : luck < 0 ? " Bad luck." : "";
    const f = plenty(s, act, world), bonus = () => luck > 0 ? 1 : 0;
    const c = { s, world, rng, opts, a, code, r, forest, water, inv, roll, spend, fate, f, bonus, act };
    const out = ACTS[a.runAs || act].run(c, env());
    if (out.ok) take(s, act);
    return out;
  }

  // ---- Plans ----
  // The AI returns { narration, route: [[x,y],...], steps: [{act, x?, y?}] }. Anything else is dropped. Numbers the AI invents
  // (hp, chances, results) never reach the state: the engine rolls everything itself.
  const MAX_ROUTE = 6, MAX_STEPS = 6, MAX_TICKS = 48, STOP_HP = 0.3;
  // "gather 6 wood" / "fish until I have 3": the act repeats until the pack holds enough (bounded by the time budget).
  const YIELDS = {};
  for (const [k, it] of Object.entries(Items)) if (it.from) (YIELDS[it.from] ||= []).push(k);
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
      else if (act === "cook" && s && typeof s === "object" && RECIPES[String(s.item || "").toLowerCase()]) steps.push({ act, item: String(s.item).toLowerCase() });
      else if (act === "feed") { const item = s && typeof s === "object" ? String(s.item || "").toLowerCase() : ""; steps.push(FOOD.includes(item) ? { act, item } : { act }); }
      else if (act === "treat" && s && typeof s === "object" && String(s.item || "").toLowerCase() === "dog") steps.push({ act, item: "dog" });
      else if (act === "make" || act === "wear") { const item = s && typeof s === "object" ? String(s.item || "").toLowerCase() : ""; if ((GARMENTS[item] && (act === "wear" || GARMENTS[item].make)) || (act === "make" && (Items[item]?.make || TOOLS[item]))) steps.push({ act, item }); }
      else if (act === "set") { const item = s && typeof s === "object" ? String(s.item || "").toLowerCase() : ""; steps.push(TRAPS[item] ? { act, item } : { act }); }
      else if (act === "search") { const item = s && typeof s === "object" ? String(s.item || s.to || "").toLowerCase() : ""; const kind = Sites.KINDS.includes(item) ? item : kindOf(item); steps.push(Sites.KINDS.includes(kind) ? { act, item: kind } : { act }); }
      else if (act === "repair") { const item = s && typeof s === "object" ? String(s.item || "").toLowerCase() : ""; steps.push(TOOLS[item] || GARMENTS[item] || SLOTS.includes(item) ? { act, item } : { act }); }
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
      const seen0 = s.predators?.last, notes = advance(s, cost, "move", rng, world);
      if (notes.length) events.push({ act: "goto", ok: !s.over, msg: "", notes, ...(s.predators?.last !== seen0 ? { predator: true } : {}) }); // the painter shows its eyes for this step
      if (s.over) return false;
      discover(s, events, world);
      if (s.hp < hp0 && s.hp <= s.max * STOP_HP) { events.push({ act: "goto", ok: false, msg: "You stop, in no state to go on.", notes: [] }); return false; }
    }
    events.push({ act: "goto", ok: true, msg: arrive || "You arrive at " + TERRAIN[tile(world, x, y)].name + ".", notes: [] });
    return true;
  }
  // Walk to the nearest tile of a kind. quiet = an act is about to use the spot, so no "already there" line.
  function goKind(s, world, kind, ctx, events, rng, quiet) {
    if (atKind(s, world, kind, s.x, s.y)) { if (!quiet) events.push({ act: "goto", ok: true, msg: "You are already there.", notes: [] }); return true; }
    const t = findNear(world, s, kind);
    if (!t) { events.push({ act: "goto", ok: false, msg: Sites.KINDS.includes(kind) ? "You have not found " + Sites.SITES[kind].title + " yet." : kind === "site" ? "You have found nowhere worth searching yet." : "You find no " + (kind === "forage" ? "good ground" : kind === "fishing" ? "water" : kind) + " within reach.", notes: [] }); return false; }
    return walkTo(s, world, t[0], t[1], ctx, events, rng, KIND_TEXT[kind]);
  }

  // ---- Prerequisites ----
  // What has to happen before `act` can work: the next { act, why } to do first, or null when nothing is missing (or nothing can be done
  // about it). Called again after every step, so a failed catch or a burnt-out fire is simply planned for again.
  const nearKind = (s, w, kind) => !!findNear(w, s, kind);
  // Worth carving a spear before a hunt or a catch: he has none in hand, and practice or going badly hungry has taught him it
  // helps. A broken spear (0 uses) is always remade: he has had one, so he knows.
  const wantsSpear = s => !hasTool(s, "spear") && (toolUses(s, "spear") === 0 || skill(s, "hunting") >= 1 || skill(s, "fishing") >= 1 || (s.lessons?.hunger || 0) >= Ch.lessonsNeeded(s.char));
  // Where the next meal should come from. After two empty tries at one source, the other is tried.
  function foodSource(s, w, tries, needRaw) {
    const opts = [];
    if (nearKind(s, w, "fishing")) opts.push("fish");
    if (nearKind(s, w, "game") && !Cd.shuns(s, "hunt") && !Mood.avoids(s, "hunt")) opts.push("hunt"); // too worn out, sore or feverish to choose a risky hunt himself (a typed hunt still goes ahead)
    if (!needRaw && nearKind(s, w, "forage")) {
      // Berries are the quick answer in daylight; in the dark or foul weather a fish is no worse a bet.
      if (!isNight(s.time) || !opts.length) opts.unshift("forage"); else opts.push("forage");
    }
    // Crabs cook, so a shore of them is a raw-food source too (berries and eggs are not gathered for the pot unasked:
    // eggs come with ordinary foraging, crabs are the shore's answer when there is nothing to cook).
    if (needRaw && nearKind(s, w, "crabs")) opts.push("forage");
    if (!opts.length) return null;
    return opts[Math.floor(tries / 2) % opts.length];
  }
  const stormy = (s, world) => ["storm", "thunder"].includes(weatherOf(s)) && !sheltered(s, world);
  // Walk back to cover you already own: the next step { act: "goto", x, y, why } when a shelter (or, with a second text, a bed) is close, else null.
  function homeGo(s, w, shelterWhy, bedWhy) {
    const t = !sheltered(s, w) && homeShelter(s, w), b = !t && bedWhy && !bedHere(s) && !sheltered(s, w) && homeBed(s, w), at = t || b;
    return at ? { act: "goto", x: at[0], y: at[1], why: t ? shelterWhy : bedWhy } : null;
  }
  function prerequisite(s, w, step, tries) {
    const act = step.act, inv = s.inv;
    const wood = (n, what) => inv.wood < n && nearKind(s, w, "forest") ? { act: "chop", why: "You need " + n + " wood for " + what + ", so you gather some first." } : null;
    const food = needRaw => {
      if (s.thirst < 35 && (carried(s).clean || nearKind(s, w, "water"))) return { act: "drink", why: "You are parched, so you drink before going on." };
      const shy = nearKind(s, w, "game") && (Cd.shuns(s, "hunt") || Mood.avoids(s, "hunt"));
      const src = foodSource(s, w, tries, needRaw), lead = shy ? "You are in no state to risk a hunt" : needRaw ? "You have nothing to cook" : "You have nothing to eat";
      if (!src) return null;
      if (src === "forage") return needRaw ? { act: "forage", want: { item: "crab", n: 1 }, why: lead + ", so you gather crabs on the shore." } : { act: "forage", why: lead + ", so you look for berries." };
      if (!hasTool(s, "spear") && (inv.wood >= WOOD.spear || nearKind(s, w, "forest"))) return wood(WOOD.spear, "a spear") || { act: "spear", why: lead + ". A spear will help, so you carve one." };
      return { act: src, why: lead + ", so you " + (src === "fish" ? "try to catch a fish." : "go hunting.") };
    };
    const a = ACTS[act], def = a && ACTS[a.prepAs || act];
    return def?.prep ? def.prep({ s, w, step, tries, act, inv, wood, food }, env()) : null;
  }
  const MAX_PREP = 10, PREP_TICKS = 18; // at most this much time is spent getting ready for one step

  // Steps to the nearest tile of a kind (or to x, y), breadth first within MAX_PATH; null when out of reach. The planner's trip length.
  function findDist(w, s, kind, x, y) {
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
    discover(s, events, world); // a camp or a site right beside you from the start
    const q = {
      acts: ACTS, fireNear, sheltered: s => sheltered(s, world),
      hasNear: (s, kind) => !!findNear(world, s, kind),
      travels: (s, act, st) => !!approach(s, world, act, st),
      atWater: s => !!waterAt(s, world, s.x, s.y),
      trip: (s, st) => st.act === "goto" ? (st.to ? findDist(world, s, st.to) : findDist(world, s, null, st.x, st.y)) ?? 0
        : approach(s, world, st.act, st) ? findDist(world, s, approach(s, world, st.act, st)) ?? 0 : 0,
      within: (s, kind, steps) => !!findNear(world, s, kind, steps),
      dueTrapWithin: (s, steps, due) => (s.traps || []).some(t => s.time - t.set >= due && (findDist(world, s, null, t.x, t.y) ?? 99) <= steps),
      isNight, weather: weatherOf, FIRE_LOW, WOOD, LOW, BED, GARMENTS, HEAVY, overheating, knows, bedHere, builder, dayNum,
      home: s => !!homeShelter(s, world),
      fit: s => !s.injury && !s.illness && s.energy >= 35 && !Cd.shuns(s, "hunt") && !Mood.avoids(s, "hunt"),
      smoking,
      predatorRisk: s => predatorRisk(s, world),
      forecast: s => forecast(s).code,
      season: s => seasonOf(s),
      wantsSpear,
      toolWork, wearFactor
    };
    const say = (ok, msg) => events.push({ act: "plan", ok, msg, notes: [] });
    // Carry out one step, doing whatever it needs first. needs = interrupt the work for hunger, thirst, cold or exhaustion.
    function achieve(st, needs) {
      // An explicit order to boil water is never swapped for a plain drink: if no fire can be made, the step is skipped instead.
      if (st.act === "drink" && st.boil && !fireNear(s) && s.inv.wood < WOOD.fire && !nearKind(s, world, "forest") && !(carried(s).clean && !carried(s).dirty && !waterAt(s, world, s.x, s.y))) {
        say(false, "You have no wood and no way to make a fire, so you cannot boil water.");
        return;
      }
      // Do whatever the act needs first (find food, gather wood, light a fire), one engine-chosen step at a time.
      let said = null;
      let t0 = s.time, prep = 0, repeats = 0;
      const want = st.want, goal = want ? (want.total ? want.n : s.inv[want.item] + want.n) : 0;
      if (want && s.inv[want.item] >= goal) { say(true, "You already have " + s.inv[want.item] + " " + want.item + "."); return; }
      for (; !stopped && !s.over; prep++) {
        const tries = prep;
        let pre = tries < MAX_PREP && s.time - t0 < PREP_TICKS ? prerequisite(s, world, st, tries) : null;
        let cur = pre ? { act: pre.act, ...(pre.want ? { want: pre.want } : {}), ...(pre.item ? { item: pre.item } : {}) } : st; // a prep step keeps its want, so approach() walks to the right animal
        // A prep step may need prep of its own (cure -> boil salt -> light a fire; raft -> make parts -> twist rope):
        // ask again for the step in hand, a few deep, so chains of making resolve instead of failing in place.
        for (let depth = 0; pre && cur.act !== "goto" && depth < 3; depth++) {
          const deeper = prerequisite(s, world, cur, tries);
          if (!deeper) break;
          pre = deeper;
          cur = { act: pre.act, ...(pre.want ? { want: pre.want } : {}), ...(pre.item ? { item: pre.item } : {}) };
        }
        if (needs && pre?.act !== "goto") { const tm = s.time; if (!tend(cur.act, st.act)) break; if (s.time > tm) t0 += s.time - tm; }
        if (pre && pre.why !== said) { said = pre.why; say(true, pre.why); }
        // The next thing to do is to walk to something you already have (your shelter, a burning fire): go, then look again.
        if (pre && pre.act === "goto") {
          if (!walkTo(s, world, pre.x, pre.y, ctx, events, rng, pre.arrive || "You arrive at " + (atSite(world, "cave", pre.x, pre.y) ? "the cave." : atKind(s, world, "shelter", pre.x, pre.y) ? "your shelter." : atKind(s, world, "bed", pre.x, pre.y) ? "your bed." : atKind(s, world, "rack", pre.x, pre.y) ? "the drying rack." : "the fire."))) stopped = s.over ? "over" : "walk";
          t0 = s.time; // the walk is not part of the time allowed for getting ready
          continue;
        }
        // Not at the right place for this act (the plan's route was off or missing): walk to the nearest right place first.
        const hold = pre && (st.act === "drink" && cur.act === "fire" && !raining(s) && !carried(s).dirty ? "water" : st.act === "treat" && cur.act === "forage" ? "forest" : null);
        const kind = approach(s, world, cur.act, cur) || (hold && !atKind(s, world, hold, s.x, s.y) ? hold : null);
        if (kind && !goKind(s, world, kind, ctx, events, rng, true)) { stopped = s.over ? "over" : "walk"; break; }
        if (ctx.budget < ticksFor(s, cur.act)) { stopped = "time"; break; }
        const hp0 = s.hp, tm0 = s.time, seen0 = s.predators?.last, ev = doAct(s, world, cur.act, rng, cur);
        if (s.predators?.last !== seen0) ev.predator = true; // the painter shows its eyes for this step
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
      const camp = Pl.campDue(s, act, goal, q);
      if (camp && !stopped && !s.over) {
        s.campTry = dayNum(s.time); say(true, camp.say);
        for (const step of camp.steps) { if (stopped || s.over || ctx.budget < ACTS[step.act].ticks) break; achieve(step, false); }
      }
      const dress = Pl.dressDue(s, act, goal, q);
      if (dress && !stopped && !s.over && ctx.budget >= ACTS[dress.steps[0].act].ticks) {
        if (dress.made) s.dressTry = dayNum(s.time);
        say(true, dress.say);
        for (const step of dress.steps) { if (stopped || s.over) break; achieve(step, false); }
      }
      const heal = Pl.healthDue(s, act, goal, q);
      if (heal && !stopped && !s.over) tendWound(heal);
      if (stopped || s.over) return false;
      // A recipe from a surplus when spirits or hunger call for it, or broth/tea for the ill. Once a command.
      const recipe = !ctx.recipe && !stopped && !s.over && Pl.recipeDue(s, act, goal, q);
      if (recipe) { ctx.recipe = true; say(true, recipe.say); for (const step of recipe.steps) { if (stopped || s.over || ctx.budget < ACTS[step.act].ticks) break; achieve(step, false); } }
      const cool = Pl.coolDue(s, act, goal, q);
      if (cool && !stopped && !s.over && ctx.budget >= ACTS[cool.steps[0].act].ticks) { say(true, cool.say); achieve(cool.steps[0], false); }
      if (!ctx.fed && !stopped && !s.over && Pl.fireDue(s, act, goal, q)) {
        ctx.fed = true; say(true, "Your fire will be dying down, so you go back to feed it.");
        const wood = s.inv.wood;
        if (!goKind(s, world, "fire", ctx, events, rng, true)) stopped = s.over ? "over" : "walk";
        else if (s.inv.wood === wood && stokeFire(s, false)) say(true, "You feed the fire.");
      }
      const dry = !ctx.dried && Pl.dryDue(s, act, goal, q);
      if (dry && !stopped && !s.over) dryOff(dry);
      // Stored food fetched, a ripe plot harvested, a surplus stashed, an empty plot planted. Once a command.
      const built = !ctx.built && !stopped && !s.over && Pl.buildingDue(s, act, goal, q);
      if (built) { ctx.built = true; say(true, built.say); achieve(built.steps[0], false); }
      // Hungry, with a trap set a while ago a short walk away, he checks it before looking for food some other way. Once a command.
      const trap = !ctx.trapped && !stopped && !s.over && Pl.trapDue(s, act, goal, q);
      if (trap) { ctx.trapped = true; say(true, trap.say); achieve(trap.steps[0], false); }
      // Dusk with predators likely and no fire: light one before dark. Once a command, so a failed lighting is not retried.
      const guard = !ctx.guarded && !stopped && !s.over && Pl.predatorDue(s, act, goal, q);
      if (guard) { ctx.guarded = true; say(true, guard.say); achieve(guard.steps[0], false); }
      // The dog is hungry and there is food to spare: he is fed from the surplus, once a command,
      // never from the castaway's own next meal (planner.js dogDue keeps the bounds).
      const dog = !ctx.dogFed && !stopped && !s.over && Pl.dogDue(s, act, goal, q);
      if (dog) { ctx.dogFed = true; say(true, dog.say); achieve(dog.steps[0], false); }
      // Low mood with every need met: a comfort first (a cooked meal, a rest by the fire), once a command.
      const comfort = !ctx.comforted && !stopped && !s.over && Pl.comfortDue(s, act, goal, q);
      if (comfort) { ctx.comforted = true; say(true, comfort.say); for (const step of comfort.steps) { if (stopped || s.over || ctx.budget < ACTS[step.act].ticks) break; achieve(step, false); } }
      for (const { need, below, giveUp, say: line } of Pl.pressing(s, act, goal, q)) {
        if (stopped || s.over) continue;
        const fits = !need.takes || ctx.budget >= ACTS[need.takes].ticks; // no time left to deal with it: only the fail check below applies
        if (fits) say(true, line);
        const enough = Math.max(need.enough, below);
        for (let i = 0; fits && i < 3 && s[need.key] < enough && !stopped && !s.over; i++) {
          const before = s[need.key];
          achieve(need.step, false);
          if (s[need.key] <= before) break;
        }
        // Still badly off, or help is far and it did not work: the job is left for later.
        if (need.fail && s[need.key] < giveUp && !stopped && !s.over) { say(false, need.fail); stopped = "needs"; }
      }
      // A broken or nearly broken tool is remade or mended before the job that uses it, gathering what it needs first.
      // Once a command: if the materials are not to be had, the job goes ahead without it rather than trying again.
      const tool = !ctx.tooled && !stopped && !s.over && Pl.toolDue(s, act, goal, q);
      if (tool) { ctx.tooled = true; say(true, tool.say); for (const step of tool.steps) { if (stopped || s.over) break; achieve(step, false); } }
      // Tomorrow's sky, as he reads it: fill up before a heatwave, gather wood before a cold snap or a storm, roof before thunder.
      // Once a command, and each prep stops once it is done (full containers, wood in hand, a shelter near), so it cannot loop.
      const skyPrep = !ctx.sky && !stopped && !s.over && Pl.weatherDue(s, act, goal, q);
      if (skyPrep) { ctx.sky = true; say(true, skyPrep.say); for (const step of skyPrep.steps) { if (stopped || s.over) break; achieve(step, false); } }
      // Passing a source with room in the containers, he tops up, once a command.
      const refill = !ctx.filled && !stopped && !s.over && Pl.refillDue(s, act, goal, q);
      if (refill) { ctx.filled = true; say(true, refill.say); achieve(refill.steps[0], false); }
      // In autumn a smaller surplus is put by before winter (salt, rack or pit), once a command.
      const stockpile = !ctx.stockpiled && !stopped && !s.over && Pl.seasonDue(s, act, goal, q);
      if (stockpile) { ctx.stockpiled = true; say(true, stockpile.say); achieve(stockpile.steps[0], false); }
      // A surplus of raw food near a rack is hung to dry before it turns, once a command, after pressing needs are dealt with.
      const hang = !ctx.hung && !stopped && !s.over && Pl.hangDue(s, act, goal, q);
      if (hang) { ctx.hung = true; say(true, hang.say); achieve(hang.steps[0], false); }
      return !stopped && !s.over;
    }
    function tendWound(heal) {
      if (heal.say) say(true, heal.say);
      if (!s.inv.herbs && !s.inv.medicine) s.healTry = dayNum(s.time);
      for (let i = 0; i < heal.tries && !s.inv.herbs && !s.inv.medicine && !stopped && !s.over && ctx.budget >= ACTS.forage.ticks; i++) achieve({ act: "forage" }, false);
      if ((s.inv.herbs || s.inv.medicine) && !stopped && !s.over && ctx.budget >= ACTS.treat.ticks) achieve({ act: "treat" }, false);
      else if (heal.fail && !stopped && !s.over) { say(false, heal.fail); stopped = "needs"; }
    }
    // Get under cover or beside a fire and wait there until the worst of the wet is gone. Once a command.
    function dryOff(dry) {
      ctx.dried = true; say(true, dry.say);
      const home = dry.home && homeGo(s, world, "");
      if (home && !walkTo(s, world, home.x, home.y, ctx, events, rng, "You arrive at your shelter.")) { stopped = s.over ? "over" : "walk"; return; }
      for (const step of dry.steps) { if (stopped || s.over || ctx.budget < ACTS[step.act].ticks) return; achieve(step, false); }
      const drying = () => sheltered(s, world) || (fireNear(s) && !wx(s).wet);
      for (let i = 0; i < 6 && !stopped && !s.over && ctx.budget > 0 && s.wet >= Pl.DRY && drying(); i++) achieve({ act: "wait" }, false);
    }
    // Gather what the rest of the plan will use up before walking off to use it. skip = steps that trip made unnecessary.
    const skip = new Set();
    let muddled = false;
    function provision(from) {
      if (Cd.foggy(s)) { if (!muddled && Pl.shortfalls(s, todo.slice(from), q).length) { muddled = true; say(false, "Your head is too foggy to think ahead."); } return; }
      for (const { item, total, redundant } of Pl.shortfalls(s, todo.slice(from), q)) {
        if (stopped || s.over) return;
        say(true, "You need " + total + " " + item + " for what you have in mind, so you gather it before setting out.");
        achieve({ act: Pl.MATERIALS[item].act, want: { item, n: total, total: true } }, true);
        if (s.inv[item] >= total) redundant.forEach(st => skip.add(st));
      }
      // Setting out on a long trip with room in the containers, he fills up first while water is still near.
      const fill = !ctx.filled && !stopped && !s.over && Pl.fillDue(s, todo[from], q);
      if (fill) { ctx.filled = true; say(true, fill.say); achieve(fill.steps[0], true); }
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
    return "DAY " + dayNum(s.time) + " (" + seasonOf(s) + ", day " + seasonDay(dayNum(s.time)) + " of " + SEASON_LEN + (isNight(s.time) ? ", night" : ", day") + "), weather: " + wx(s).name + ". Sky signs: " + forecast(s).text + " POSITION " + s.x + "," + s.y + " on " + TERRAIN[code].name + ", next to " + [...new Set(around)].join(", ") + ". "
      + "HP " + s.hp + "/" + s.max + ". hunger " + needLabel(s.hunger) + ", thirst " + needLabel(s.thirst) + ", warmth " + needLabel(s.warmth) + ", energy " + needLabel(s.energy)
      + ". injury " + levelLabel(s.injury) + ", illness " + (Cd.illnessLabel(s) ? Cd.illnessLabel(s) + " (" + levelLabel(s.illness) + (s.sick?.cause && s.sick.cause !== "unknown" ? ", from " + s.sick.cause : "") + "; " + Cd.illnessStage(s).hint + ")" : "none") + ". Mood " + Mood.band(s).kind + " (" + Math.round(Mood.moodOf(s)) + ")"
      + (Mood.report(s).length ? ", effects: " + Mood.report(s).map(r => r.label + " (" + r.left + " ticks left)").join(", ") : "") + ". PACK: " + invText(s.inv) + ". "
      + "Wearing: " + (SLOTS.map(k => GARMENTS[s.worn?.[k]] ? GARMENTS[s.worn[k]].name + (wearFactor(s, s.worn[k]) < 1 ? " (worn thin)" : "") : null).filter(Boolean).join(", ") || "nothing") + (s.gear?.length ? " (also carrying: " + s.gear.map(g => GARMENTS[g].name).join(", ") + ")" : "") + ", " + wetLabel(s.wet) + (Cd.labels(s).length ? ", " + Cd.labels(s).join(", ") : "") + (stiff(s) ? ", stiff from the ground" : "") + (overheating(s) ? ", overheating" : "") + ". "
      + (Object.keys(TOOLS).some(k => toolKnown(s, k)) ? "Tools: " + Object.keys(TOOLS).filter(k => toolKnown(s, k)).map(k => TOOLS[k].name + (toolUses(s, k) === 0 ? " (broken)" : " (" + toolUses(s, k) + " uses left)")).join(", ") + ". " : "")
      + (bedHere(s) ? (caveHere(s, world) ? "A bed of leaves is laid in the cave. " : sheltered(s) ? "A bed of leaves is laid in your shelter here. " : "A bed of leaves is here. ") : "")
      + (Sites.siteAt(world, s.x, s.y) ? "You are at " + Sites.SITES[Sites.siteAt(world, s.x, s.y).kind].title + ". " : "")
      + (Sites.KINDS.some(k => seenSite(s, k)) ? "Places found (goto wreck|cave|spring, search to look through one): " + Sites.KINDS.filter(k => seenSite(s, k)).map(k => { const p = Sites.siteOf(world, k); return Sites.SITES[k].name + " at " + p.x + "," + p.y + (k === "wreck" && siteState(s, k).looted ? " (searched)" : ""); }).join("; ") + ". " : "")
      + (weatherOf(s) === "fog" ? "Fog hides tracks and shoals. " : (animalAt(world, s.x, s.y) ? "Sign here: " + ANIMALS[animalAt(world, s.x, s.y)].sign + ". " : "") + (shoalNear(world, s.x, s.y) && animalAt(world, s.x, s.y) !== "fish" ? "Fish shoal in the water here. " : ""))
      + (windfall(s) ? "Fallen branches litter the ground after the storm. " : "")
      + (foundCamps(s).length ? "Old camps found (goto remains; respects at a grave once a day teaches its lesson): " + foundCamps(s).map(c => c.who + "'s grave at " + c.x + "," + c.y + " (lasted " + c.days + " days, " + c.cause + ")").join("; ") + ". " : "") + (Object.keys(STOCKS).some(a => spent(s, a, s.x, s.y)) ? "This spot is running out (" + Object.keys(STOCKS).filter(a => spent(s, a, s.x, s.y)).join(", ") + "). " : "") + (shipHint(s).text + " ") + (fireNear(s) ? "A fire burns here. " : "") + (caveHere(s, world) ? "The cave shelters you here. " : hutHere(s) ? "You are in your hut. " : sheltered(s) ? "You are in your shelter. " : "")
      + (waterCap(s) ? "Carried water: " + carried(s).clean + " clean, " + carried(s).dirty + " dirty" + (carried(s).dirty ? " (unboiled)" : "") + " of " + waterCap(s) + " drinks. " : "")
      + ((s.racks || []).length ? "Drying racks at " + s.racks.map(([x, y]) => x + "," + y).join("; ") + ". " : "")
      + ((s.traps || []).length ? "Traps set (check to collect): " + s.traps.map(t => TRAPS[t.kind].name + " at " + t.x + "," + t.y + " (set " + (s.time - t.set) + " ticks ago, " + t.uses + " uses left)").join("; ") + ". " : "")
      + ((s.drying || []).length ? "On the rack: " + s.drying.map(d => d.n + " " + d.kind + (s.time >= d.done ? " (dried, ready to collect)" : " (drying)")).join(", ") + ". " : "")
      + (PERISH.some(k => goingOff(s, k)) ? "Some food in the pack is going off. " : "")
      + (predatorsKnown(s) && predatorRisk(s, world) >= 0.01 && s.time % DAY_LEN >= 12 ? "Predators hunt after dark and no fire burns near you; a fire keeps them away. " : "")
      + ((s.huts || []).length ? "Huts at " + s.huts.join("; ") + " (goto hut). " : "")
      + ((s.stores || []).length ? "Storage pits (stash/retrieve): " + s.stores.map(t => t.x + "," + t.y + " holding " + storedCount(t) + "/" + STORE_CAP + (storedCount(t) ? " (" + Object.entries(t.food).map(([k, list]) => list.reduce((n, b) => n + b[0], 0) + " " + k).join(", ") + ")" : "")).join("; ") + ". " : "")
      + ((s.firepits || []).length ? "Fireplaces: " + s.firepits.map(p => FIRE_LEVELS[fireLevelAt(s, p[0], p[1])].name + " at " + p[0] + "," + p[1]).join("; ") + ". " : "")
      + ((s.lookouts || []).length ? "Lookout platforms at " + s.lookouts.map(([x, y]) => x + "," + y).join("; ") + (lookoutHere(s) ? " (you are on one: climb to look around)" : "") + ". " : "")
      + ((s.gardens || []).length ? "Garden plots: " + s.gardens.map(t => t.x + "," + t.y + (t.planted == null ? " (empty, plant berries)" : gardenRipe(s, t) ? " (ripe, harvest)" : " (growing)")).join("; ") + ". " : "")
      + ((s.benches || []).length ? "Workbenches at " + s.benches.map(([x, y]) => x + "," + y).join("; ") + (benchHere(s) ? " (you stand at one: advanced tools and arrows can be made and mended)" : " (goto bench; advanced tools and arrows are made there)") + ". " : "")
      + (lookoutHere(s) && weatherOf(s) !== "fog" ? (() => { const near = [...new Set(animals(world).filter(a => Math.abs(a.x - s.x) + Math.abs(a.y - s.y) <= 2).map(a => ANIMALS[a.kind].sign))]; return near.length ? "From the lookout: " + near.join(", ") + " nearby. " : ""; })() : "")
      + (torchLit(s) ? "A lit torch burns in your hand (" + (s.torchUntil - s.time) + " ticks left). " : "")
      + (s.raft ? "Your raft waits at " + s.raft.x + "," + s.raft.y + " (hull " + s.raft.hull + "/100; launch to sail, odds about " + Math.round(raftOdds(s) * 100) + "% in this weather with what you carry). " : (s.inv.raftpart || 0) ? "Raft parts in the pack: " + s.inv.raftpart + "/" + RAFT_PARTS + " (raft assembles them on the shore). " : "")
      + (dogPresent(s) || ["gone", "dead"].includes(dogOf(s).state) && dogOf(s).seen ? "Dog: " + dogLabel(s) + (dogOf(s).state === "wild" ? " at the edge of camp (feed the dog to win him over)" : dogOf(s).state === "taming" ? " (feed the dog to win him over)" : dogOf(s).state === "tamed" ? " (feed the dog, call the dog, tell the dog to stay)" : "") + ". " : "")
      + (dogWith(s) && weatherOf(s) !== "fog" ? (() => { const near = [...new Set(animals(world).filter(a => Math.abs(a.x - s.x) + Math.abs(a.y - s.y) <= 2 && ANIMALS[a.kind].hunt != null).map(a => ANIMALS[a.kind].sign))]; return near.length ? dogOf(s).name + " scents " + near.join(", ") + " nearby. " : ""; })() : "")
      + (Dreams.milestoneList(s).length ? "Milestones marked: " + Dreams.milestoneList(s).map(m => m.label.toLowerCase() + " (day " + m.day + ")").join(", ") + ". " : "")
      + (Dreams.DREAMS[s.omens?.dreamKind] && dayNum(s.time) - s.omens.dreamDay <= 1 ? "Last night: " + Dreams.DREAMS[s.omens.dreamKind].label + ". " : "")
      + (Dreams.OMENS[s.omens?.omenKind] && dayNum(s.time) - s.omens.omenDay <= 1 ? "Recent omen: " + Dreams.OMENS[s.omens.omenKind].label + ". " : "")
      + (s.legacyGift ? "Inherited from " + s.legacyGift.who + ": " + (Object.keys(s.legacyGift.skills).length ? Object.entries(s.legacyGift.skills).map(([k, xp]) => k + " level " + Ch.levelOf(xp)).join(", ") : "no skills") + ". " : "")
      + "Signals seen: " + s.signalDays.length + "/" + ESCAPE_SIGNALS + (s.inv.mirror ? " (a signal mirror in the pack: flash it on a clear ship day)" : "") + ".";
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
    DAY_LEN, NIGHT_FROM, isNight, dayNum, SEASONS, SEASON_ORDER, SEASON_LEN, YEAR_LEN, seasonOfDay, seasonDay, seasonAt, seasonOf, WEATHER, WEATHER_DAILY, WEATHER_ODDS, weatherOfDay, weatherAt, weatherOf, wx, forecast, windfall, turnNote, daylight, TURN, MAX_NEED, HP_MAX, LOW, RATE, WARM, DMG, MAX_LEVEL, COLLAPSE_TICKS, TERRAIN, FOOD,
    ITEMS: Items, raw, YIELDS, MAX_WANT, ESCAPE_SIGNALS, shipDay, shipToday, nextShipIn, shipHint, mirrorOdds, mirrorSky, inheritedSkills, INHERIT_SHARE, INHERIT_CAP, WOOD, FIRE_TICKS, SIGNAL_TICKS, STOKE_TICKS, FIRE_LOW, stokeFire, EAT, ACTS, ACT_NAMES, MAX_ROUTE, MAX_STEPS, MAX_TICKS, MAX_PATH,
    SITES: Sites.SITES, sites: Sites.sites, siteAt: Sites.siteAt, siteOf: Sites.siteOf, seenSite, siteState, caveHere,
    STOCKS, usedAt, spent, take, MAX_CAMPS, MIN_GAP, MAX_GAP, legacyGame, campOf, ageCamp, discover, foundCamps, seeded, animals, ANIMALS, animalAt, gameAt, shoalNear, genWorld, cleanWorld, tile, inside, walkable, nearTile, findPath, KINDS, atKind, findNear, findWhere, homeShelter, homeBed, HOME_RANGE, approach, newGame, cleanState, fireNear, sheltered,
    GARMENTS, SLOTS, BED, STIFF_TICKS, WET, clothes, wearFactor, wetLabel, bedHere, stiff, overheating, restQuality, wearIt, TOOLS, TOOL_FOR, toolUses, hasTool, toolKnown, toolNearly, useTool, repairCost, toolWork, POLLUTION, RAW_RISK, SPOIL_RISK, SPOIL_AFTER, waterAt, waterRisk, sickRisk, foodRisk, stockAge, spoiled, goingOff, stock, unstock, PERISH, MAX_BATCHES, MAX_RACKS, DRY_TICKS, SMOKE_TICKS, rackAt, smoking, TRAPS, MAX_TRAPS, TRAP_CAP, trapAt, trapOutcome, raining, waterCap, waterCarried, canBoil, carried,
    TORCH_TICKS, torchLit, RAFT_PARTS, raftHere, raftOdds, raftLostOdds, raftSupplies, BUILDINGS, BUILD_ACTS, STORE_CAP, STORE_RATE, GROW_TICKS, GARDEN_YIELD, PLANT_BERRIES, OVERRIPE, FIRE_TICKS_PIT, HUT_REST, hutHere, storeAt, firepitAt, FIRE_LEVELS, fireLevelAt, lookoutAt, lookoutHere, gardenAt, gardenRipe, gardenYield, benchAt, benchHere, buildHave, canPayBuild, payBuild, garmentMake, emptyTools, storedCount, storedFood, scanLookout,
    RECIPES, recipeNeeds, recipeMissing, canRecipe, sicken, MILESTONES: Dreams.MILESTONES, milestoneList: Dreams.milestoneList, nextMilestones: Dreams.nextMilestones, hasMilestone: Dreams.hasMilestone, DREAMS: Dreams.DREAMS, OMENS: Dreams.OMENS, illnessStage: Cd.illnessStage, illnessLabel: Cd.illnessLabel, DOG, DOG_FOOD, emptyDog, cleanDog, dogOf, dogPresent, dogTamed, dogWith, dogNear, dogDist, dogPos, dogLabel, dogFood, feedDog, dogHurt, vitals, moodContext, moodOf: Mood.moodOf, moodBand: Mood.band, moodModifiers: Mood.modifiers, knows, learn, skill, skillOf, ticksFor, FORTUNE, fortune, pace, plenty, strain, boarOdds, PREDATORS, predatorRisk, predatorsKnown, emptyPredators, weak, dry, train, prerequisite, menuText, chance, tick, advance, doAct, sanitizePlan, runPlan, statusText, mapText, needLabel
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.Survival = api;
})();
