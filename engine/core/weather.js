// Weather: one kind per day from the world seed and day number, turning gradually
// over the evening. WEATHER is the one effects table every system reads through wx().
// The day cache is module state, single-instance by construction.
import { DAY_LEN, SEASONS, dayNum, seasonAt, seasonOfDay } from "./clock.js";
import { clamp, isInt, seeded } from "./util.js";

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
export const WEATHER = {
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
export const WEATHER_DAILY = ["clear", "calm", "fog", "rain", "heat", "cold", "storm", "thunder"];

export const WEATHER_ODDS = SEASONS.spring.odds;

const WEATHER_STAY = 0.35, SPELL_BLOCK = 30;

const pickWeather = (r, day) => { let sum = 0; for (const [k, p] of SEASONS[seasonOfDay(day)].odds) { sum += p; if (r < sum) return k; } return "clear"; };

const weatherCache = new Map(); // a day's weather is asked for constantly (every chance, pace and tick); it never changes

export function weatherOfDay(seed, day) {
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
export const TURN = 5, LADDER = ["clear", "overcast", "drizzle", "rain", "storm"], OFF_LADDER = ["calm", "heat", "cold", "fog", "thunder"];

const turnShare = t => clamp((((t || 0) % DAY_LEN) - (DAY_LEN - TURN - 1)) / (TURN + 1), 0, 1);

export function weatherAt(seed, t) {
  const day = dayNum(t), a = weatherOfDay(seed, day), b = weatherOfDay(seed, day + 1), p = turnShare(t);
  if (p === 0 || a === b) return { code: a, chill: WEATHER[a].chill };
  const mix = (x, y) => x + (y - x) * p, level = Math.round(mix(WEATHER[a].level, WEATHER[b].level));
  const special = OFF_LADDER.find(k => WEATHER[k].level === level && mix(a === k ? 1 : 0, b === k ? 1 : 0) >= 0.5);
  return { code: special || LADDER[level], chill: mix(WEATHER[a].chill, WEATHER[b].chill) };
}

// The weather code now, and its effects row with every number blended over the turn, for a state s.
export const weatherOf = s => weatherAt(s.wseed, s.time).code;

const WX_NUM = ["chill", "drain", "work", "wet", "thirst", "dry", "spoil", "sight", "rest", "pred", "fire", "bolt"];

export function wx(s) {
  const day = dayNum(s.time), a = weatherOfDay(s.wseed, day), b = weatherOfDay(s.wseed, day + 1), p = turnShare(s.time), row = { ...WEATHER[weatherOf(s)] };
  if (p > 0 && a !== b) for (const k of WX_NUM) row[k] = WEATHER[a][k] + (WEATHER[b][k] - WEATHER[a][k]) * p;
  row.chill += SEASONS[seasonAt(s.time)].temp; // the season's own warmth, under whatever weather
  return row;
}

// What to say when the sky changes from one code to the next.
export const turnNote = (from, to) => from === to ? null : WEATHER[to].level < WEATHER[from].level && WEATHER[to].ease ? WEATHER[to].ease : WEATHER[to].start;

// Reading tomorrow's sky: the castaway's best guess, rolled once from the seed and the day (the same guess all day, right or wrong).
// Intuition and an outdoors background make it likelier to be right; nobody is ever certain. The planner and HUD act on the guess,
// never on the true tomorrow, and no LLM call is involved. Returns { code, name, icon, sure, accuracy, text }.
export function forecast(s) {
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
export const windfall = s => ["storm", "thunder"].includes(weatherOfDay(s.wseed, dayNum(s.time) - 1));

export const raining = s => ["rain", "storm", "thunder"].includes(weatherOf(s));
