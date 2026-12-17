// Daylight, seasons, weather and temperature, ported from the old
// engine/core/clock.js and engine/core/weather.js (S3-T1, plan.md
// 12.1). Everything is derived from the world seed and the clock, so
// nothing is saved: the same seed and day give the same weather as
// the old game (equality-tested against the old modules), and a
// season is a pure function of the day count (30 days each, a
// 120-day year, day 1 in spring).
//
// Time here is in old ticks (game hours since dawn on day 1, tick 0
// is 06:00 with the dawn ramp just finished), fractional in real
// time: step / STEPS_PER_OLD_TICK. At whole ticks every function
// returns exactly the old game's value; between ticks the evening
// weather turn and the dusk/dawn ramps interpolate, which is the
// real-time generalisation of the old per-tick steps.

import { STEPS_PER_OLD_TICK } from "./time-scale.ts";

export const DAY_LEN = 24; // old ticks per day
export const SEASON_LEN = 30; // days per season
export const YEAR_LEN = SEASON_LEN * 4;
export const DAWN_HOUR = 6; // tick 0 reads 06:00

export type SeasonName = "spring" | "summer" | "autumn" | "winter";
export type WeatherCode =
  | "clear" | "calm" | "overcast" | "fog" | "drizzle"
  | "rain" | "heat" | "cold" | "storm" | "thunder";

export interface SeasonDef {
  name: SeasonName;
  icon: string;
  // Season warmth baseline added to weather chill (old SEASONS.temp).
  temp: number;
  // Tick of day night falls (17 summer, 14 winter, 16 spring,
  // 15 autumn; plan.md 12.1), and the ~3h dusk/dawn daylight ramps.
  nightFrom: number;
  dusk: readonly [number, number];
  dawn: readonly [number, number];
  // Haul/growth multipliers and the nest-eggs chance.
  garden: number;
  yield: number;
  forage: number;
  fish: number;
  hunt: number;
  eggs: number;
  // Weather shares a fresh draw uses this season.
  odds: readonly (readonly [WeatherCode, number])[];
  turn: string;
}

export const SEASON_ORDER: readonly SeasonName[] = ["spring", "summer", "autumn", "winter"];

// The one seasons table every system reads (old SEASONS, verbatim).
export const SEASONS: Readonly<Record<SeasonName, SeasonDef>> = {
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
    turn: "The season turns: winter is here, with short days and long, cold nights." },
};

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));
const isInt = Number.isInteger;

// The old seeded generator (engine/core/util.js seeded), so weather
// and animal spots roll the identical stream the old game rolled.
export function seeded(seed: number): () => number {
  let a = (isInt(seed) ? seed : 1) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Day number (1 first) at an absolute tick (old dayNum).
export function dayNumAtTick(tick: number): number {
  return Math.floor(Math.max(0, tick) / DAY_LEN) + 1;
}

export function seasonOfDay(day: number): SeasonName {
  const d = Math.max(1, isInt(day) ? day : 1);
  return SEASON_ORDER[Math.floor(((d - 1) % YEAR_LEN) / SEASON_LEN)] as SeasonName;
}

// 1..30 within the season (old seasonDay).
export function seasonDay(day: number): number {
  const d = Math.max(1, isInt(day) ? day : 1);
  return ((d - 1) % SEASON_LEN) + 1;
}

export function seasonAtTick(tick: number): SeasonName {
  return seasonOfDay(dayNumAtTick(tick));
}

export function tickAtStep(step: number): number {
  return Math.max(0, step) / STEPS_PER_OLD_TICK;
}

export function seasonAtStep(step: number): SeasonName {
  return seasonAtTick(tickAtStep(step));
}

// Tick of day, fractional, 0 = 06:00.
export function tickOfDay(tick: number): number {
  return ((tick % DAY_LEN) + DAY_LEN) % DAY_LEN;
}

export function isNightAtTick(tick: number): boolean {
  return tickOfDay(tick) >= SEASONS[seasonAtTick(tick)].nightFrom;
}

export function isNightAtStep(step: number): boolean {
  return isNightAtTick(tickAtStep(step));
}

// Daylight 0 (dark) .. 1 (full day): dusk and dawn fade over a few
// hours around the night boundaries, moving with the season (old
// daylight(), generalised to fractional ticks).
function ramp(x: number, range: readonly [number, number]): number {
  return clamp((x - range[0]) / (range[1] - range[0]), 0, 1);
}

export function daylightAtTick(tick: number): number {
  const h = tickOfDay(tick);
  const { dusk, dawn } = SEASONS[seasonAtTick(tick)];
  if (h < 12) return ramp(h + DAY_LEN, dawn);
  if (h < dawn[0]) return 1 - ramp(h, dusk);
  return ramp(h, dawn);
}

export function daylightAtStep(step: number): number {
  return daylightAtTick(tickAtStep(step));
}

// ---- Weather ----

export interface WeatherDef {
  name: string;
  icon: string;
  // Place on the clear -> storm ladder the sky climbs in the turn.
  level: number;
  // Warmth per old tick on top of day/night ambient (before the
  // season baseline is added by wxAtTick).
  chill: number;
  // Old ticks an open fire burns down per tick.
  drain: number;
  // Chance lost on outdoor jobs; wetness per tick in the open.
  work: number;
  wet: number;
  // Multipliers: thirst drain, drying, food ageing, sleep energy in
  // the open, night-predator risk.
  thirst: number;
  dry: number;
  spoil: number;
  rest: number;
  pred: number;
  // Extra chance lost on jobs that need eyes; chance added lighting
  // a fire in dry weather; lightning injury chance per tick.
  sight: number;
  fire: number;
  bolt: number;
  start: string;
  ease?: string;
  sign: string;
}

// The one effects table every system reads (old WEATHER, verbatim).
export const WEATHER: Readonly<Record<WeatherCode, WeatherDef>> = {
  clear: { name: "clear", icon: "sun", level: 0, chill: 0, drain: 1, work: 0, wet: 0, thirst: 1, dry: 1, spoil: 1, sight: 0, rest: 1, pred: 1, fire: 0, bolt: 0, start: "The sky clears.", sign: "A clean sunset and a steady breeze" },
  calm: { name: "calm clear", icon: "calm", level: 0, chill: 0.5, drain: 1, work: -0.05, wet: 0, thirst: 0.9, dry: 1.5, spoil: 0.9, sight: 0, rest: 1.15, pred: 1, fire: 0.03, bolt: 0, start: "A calm, golden stillness settles over the island.", sign: "Glass-flat water and birdsong at dusk" },
  overcast: { name: "overcast", icon: "cloud", level: 1, chill: 0, drain: 1, work: 0, wet: 0, thirst: 1, dry: 0.75, spoil: 1, sight: 0.02, rest: 0.95, pred: 1, fire: 0, bolt: 0, start: "Clouds gather.", ease: "The rain stops, but the sky stays grey.", sign: "A flat grey lid of cloud" },
  fog: { name: "fog", icon: "fog", level: 1, chill: -0.5, drain: 1, work: 0.04, wet: 2, thirst: 0.95, dry: 0.5, spoil: 1.05, sight: 0.12, rest: 0.9, pred: 1.5, fire: -0.05, bolt: 0, start: "Fog rolls in off the water and swallows the island.", ease: "The rain thins into fog.", sign: "Mist creeping over the water and sounds gone muffled" },
  drizzle: { name: "drizzle", icon: "drizzle", level: 2, chill: -0.5, drain: 1, work: 0.05, wet: 3, thirst: 1, dry: 0, spoil: 1.05, sight: 0.03, rest: 0.9, pred: 0.9, fire: -0.08, bolt: 0, start: "A light drizzle begins.", ease: "The rain thins to a drizzle.", sign: "A damp wind and low, hurrying cloud" },
  rain: { name: "rain", icon: "rain", level: 3, chill: -1, drain: 2, work: 0.1, wet: 8, thirst: 1, dry: 0, spoil: 1.1, sight: 0.04, rest: 0.85, pred: 0.75, fire: 0, bolt: 0, start: "Rain sets in.", ease: "The storm eases to steady rain.", sign: "Clouds piling up and the air smelling of rain" },
  heat: { name: "heatwave", icon: "heat", level: 0, chill: 1.5, drain: 1, work: 0.03, wet: 0, thirst: 1.5, dry: 2, spoil: 1.4, sight: 0.02, rest: 0.85, pred: 0.75, fire: 0.05, bolt: 0, start: "A heatwave settles over the island; the air shimmers.", sign: "Ants streaming uphill and heat still rising off the rocks at dusk" },
  cold: { name: "cold snap", icon: "snow", level: 0, chill: -2, drain: 1, work: 0, wet: 0, thirst: 0.9, dry: 0.5, spoil: 0.6, sight: 0, rest: 0.85, pred: 0.9, fire: -0.03, bolt: 0, start: "A bitter cold settles over the island.", sign: "A wind with teeth in it and hard, bright stars" },
  storm: { name: "storm", icon: "storm", level: 4, chill: -2, drain: 3, work: 0.2, wet: 14, thirst: 1, dry: 0, spoil: 1.1, sight: 0.06, rest: 0.7, pred: 0.5, fire: 0, bolt: 0, start: "A storm breaks over the island.", sign: "A falling hush, then wind worrying at the trees" },
  thunder: { name: "thunderstorm", icon: "thunder", level: 4, chill: -2, drain: 3, work: 0.22, wet: 14, thirst: 1, dry: 0, spoil: 1.1, sight: 0.08, rest: 0.65, pred: 0.5, fire: 0, bolt: 0.004, start: "Thunder cracks overhead and the sky opens.", sign: "Towering clouds, birds gone quiet and a charge in the air" },
};

// The kinds a whole day can have (overcast/drizzle are only the sky
// turning); WEATHER_ODDS is the spring table (old names kept).
export const WEATHER_DAILY: readonly WeatherCode[] = ["clear", "calm", "fog", "rain", "heat", "cold", "storm", "thunder"];
export const WEATHER_ODDS = SEASONS.spring.odds;

const WEATHER_STAY = 0.35;
const SPELL_BLOCK = 30;

function pickWeather(r: number, day: number): WeatherCode {
  let sum = 0;
  for (const [k, p] of SEASONS[seasonOfDay(day)].odds) {
    sum += p;
    if (r < sum) return k;
  }
  return "clear";
}

// A day's weather is asked for constantly and never changes; the
// bounded cache is the old game's, and holds no sim state.
const weatherCache = new Map<string, WeatherCode>();

// One weather per day from seed + day (day 1 always clear), in
// spells: each day keeps yesterday's with chance WEATHER_STAY, else
// draws fresh from the season's odds; the chain restarts every
// SPELL_BLOCK days (old weatherOfDay, identical stream).
export function weatherOfDay(seed: number, day: number): WeatherCode {
  if (!isInt(day) || day <= 1) return "clear";
  const sd = isInt(seed) ? seed : 1;
  const key = sd + ":" + day;
  const hit = weatherCache.get(key);
  if (hit) return hit;
  const start = 2 + Math.floor((day - 2) / SPELL_BLOCK) * SPELL_BLOCK;
  let kind = pickWeather(seeded(sd * 7919 + start * 104729)(), start);
  for (let d = start + 1; d <= day; d++) {
    const rng = seeded(sd * 7919 + d * 104729);
    if (rng() >= WEATHER_STAY) kind = pickWeather(rng(), d);
  }
  if (weatherCache.size > 4096) weatherCache.clear();
  weatherCache.set(key, kind);
  return kind;
}

// Weather turns gradually over the last TURN ticks of a day, one
// step of the wet ladder at a time; off-ladder kinds take over once
// half arrived (old weatherAt).
export const TURN = 5;
export const LADDER: readonly WeatherCode[] = ["clear", "overcast", "drizzle", "rain", "storm"];
export const OFF_LADDER: readonly WeatherCode[] = ["calm", "heat", "cold", "fog", "thunder"];

function turnShare(tick: number): number {
  return clamp((tickOfDay(tick) - (DAY_LEN - TURN - 1)) / (TURN + 1), 0, 1);
}

export interface WeatherNow {
  code: WeatherCode;
  // Blended chill, before the season baseline.
  chill: number;
}

export function weatherAtTick(seed: number, tick: number): WeatherNow {
  const day = dayNumAtTick(tick);
  const a = weatherOfDay(seed, day);
  const b = weatherOfDay(seed, day + 1);
  const p = turnShare(tick);
  if (p === 0 || a === b) return { code: a, chill: WEATHER[a].chill };
  const mix = (x: number, y: number): number => x + (y - x) * p;
  const level = Math.round(mix(WEATHER[a].level, WEATHER[b].level));
  const special = OFF_LADDER.find(
    (k) => WEATHER[k].level === level && mix(a === k ? 1 : 0, b === k ? 1 : 0) >= 0.5,
  );
  return { code: special ?? (LADDER[level] as WeatherCode), chill: mix(WEATHER[a].chill, WEATHER[b].chill) };
}

export function weatherCodeAtStep(seed: number, step: number): WeatherCode {
  return weatherAtTick(seed, tickAtStep(step)).code;
}

// The effects row now, every number blended over the evening turn,
// with the season's own warmth under whatever weather (old wx()).
export interface WeatherEffects extends WeatherDef {
  code: WeatherCode;
  season: SeasonName;
}

const WX_NUM = ["chill", "drain", "work", "wet", "thirst", "dry", "spoil", "sight", "rest", "pred", "fire", "bolt"] as const;

export function wxAtTick(seed: number, tick: number): WeatherEffects {
  const day = dayNumAtTick(tick);
  const a = weatherOfDay(seed, day);
  const b = weatherOfDay(seed, day + 1);
  const p = turnShare(tick);
  const code = weatherAtTick(seed, tick).code;
  const row: WeatherEffects = { ...WEATHER[code], code, season: seasonAtTick(tick) };
  if (p > 0 && a !== b) {
    for (const k of WX_NUM) row[k] = WEATHER[a][k] + (WEATHER[b][k] - WEATHER[a][k]) * p;
  }
  row.chill += SEASONS[row.season].temp;
  return row;
}

// The sim asks for the sky several times a step (needs, fire,
// predators); a one-entry memo on (seed, step) serves them all. The
// row is frozen: it is shared, and weather is derived, never edited.
let wxMemo: { seed: number; step: number; row: WeatherEffects } | null = null;

export function wxAtStep(seed: number, step: number): WeatherEffects {
  if (wxMemo && wxMemo.seed === seed && wxMemo.step === step) return wxMemo.row;
  const row = Object.freeze(wxAtTick(seed, tickAtStep(step)));
  wxMemo = { seed, step, row };
  return row;
}

// What to say when the sky changes (old turnNote).
export function turnNote(from: WeatherCode, to: WeatherCode): string | null {
  if (from === to) return null;
  return WEATHER[to].level < WEATHER[from].level && WEATHER[to].ease
    ? (WEATHER[to].ease as string)
    : WEATHER[to].start;
}

// Fallen branches after a storm: chopping brings in more the day
// after (old windfall, derived, nothing saved).
export function windfallAtStep(seed: number, step: number): boolean {
  const yesterday = weatherOfDay(seed, dayNumAtTick(tickAtStep(step)) - 1);
  return yesterday === "storm" || yesterday === "thunder";
}

export function isRaining(code: WeatherCode): boolean {
  return code === "rain" || code === "storm" || code === "thunder";
}

// The luck of the day, -1..1, seeded from world + day; day 1 fair
// (old conditions.js fortune). Moves chances/haul a little.
export const FORTUNE = 0.04;
export function fortuneOfDay(seed: number, day: number): number {
  if (day <= 1) return 0;
  return seeded((isInt(seed) ? seed : 1) * 6007 + day * 7919 + 17)() * 2 - 1;
}

// ---- Wetness and overheating (old clothing.js WET/overheating) ----
// Clothing itself ports in S3-T3; until then rainShare/clothingWarm
// arrive neutral (0), which is the old game unclothed.

export const WET = { dryFire: 12, dryCover: 5, dryClear: 5, dryDamp: 2, chill: 100, sick: 0.04 } as const;

export function wetLabel(wet: number): string {
  return wet >= 60 ? "soaked" : wet >= 25 ? "wet" : wet >= 8 ? "damp" : "dry";
}

// Wetness change per old tick: rain soaks (less through rain gear),
// otherwise fire, cover or dry air dries (old tickOne).
export function wetDeltaPerTick(
  wx: WeatherEffects,
  opts: { sheltered?: boolean; nearFire?: boolean; rainShare?: number } = {},
): number {
  if (wx.wet > 0 && !opts.sheltered) return wx.wet * (1 - (opts.rainShare ?? 0));
  return -(opts.nearFire ? WET.dryFire : opts.sheltered ? WET.dryCover : WET.dryClear * wx.dry);
}

// Warmth per tick wet clothes pull away (old wet / WET.chill,
// blunted by cover in camp.js wetChillShare; no cover yet = 1).
export function wetChill(wet: number, share = 1): number {
  return (wet / WET.chill) * share;
}

export const HEAVY_CLOTHES = 0.3;

// A hot midday in warm clothes, or heavy clothes in clear sun or by
// a fire, with no shade (old overheating). clothingWarm is 0 until
// clothing ports, so this is false in S3-T1 play and true in tests
// that supply the share.
export function overheatingAt(
  seed: number,
  step: number,
  opts: { clothingWarm?: number; sheltered?: boolean; nearFire?: boolean } = {},
): boolean {
  if (opts.sheltered) return false;
  const warm = opts.clothingWarm ?? 0;
  const tick = tickAtStep(step);
  const h = tickOfDay(tick);
  const code = weatherCodeAtStep(seed, step);
  const night = isNightAtTick(tick);
  const nightFrom = SEASONS[seasonAtTick(tick)].nightFrom;
  return (
    (code === "heat" && !night && h >= 2 && h < nightFrom && warm >= 0.15) ||
    (warm >= HEAVY_CLOTHES &&
      (((code === "clear" || code === "calm") && !night && h >= 4 && h < 12) ||
        (opts.nearFire ?? false)))
  );
}
