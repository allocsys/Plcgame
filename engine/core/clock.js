// Clock and seasons. One tick per move, action step or sleep hour; a day is 24 ticks.
// Seasons derive from the day count alone (30 days each, day 1 in spring), so nothing is saved.
import { clamp, isInt } from "./util.js";

// ---- Clock and seasons ----
// One tick per move, action step or sleep hour. A day is 24 ticks; how many of them are night depends on the season.
// Seasons are derived from the day count alone (30 days each, a 120-day year, day 1 in spring), so nothing is saved
// and an old save simply finds itself in whatever season its day falls in. SEASONS is the one table every system
// reads: nightFrom/dusk/dawn set the daylight length (spring is the old 16:00 night, so the first month plays as
// before; summer nights are 7 ticks, winter nights 10, and predator exposure, warmth and dark work follow), odds
// are the weather shares a fresh draw uses that season, temp is the season warmth baseline added to weather chill, garden/yield/forage/fish/hunt are haul and growth
// multipliers, and eggs is the chance a nest holds eggs when foraged. All numbers are starting values.
export const DAY_LEN = 24, NIGHT_FROM = 16, SEASON_LEN = 30, YEAR_LEN = SEASON_LEN * 4;

export const dayNum = t => Math.floor((t || 0) / DAY_LEN) + 1;

// The wall clock the player sees. Tick 0 of a day is when the dawn ramp has just finished (daylight() is 1 from
// there until dusk), so it reads 06:00; night runs from nightFrom to the next 06:00. Display only: every rule
// still works on ticks, so no balance moves.
export const DAWN_HOUR = 6;
export const clockHour = t => (Math.floor(t || 0) % DAY_LEN + DAY_LEN + DAWN_HOUR) % DAY_LEN;

export const SEASON_ORDER = ["spring", "summer", "autumn", "winter"];

export const SEASONS = {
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

export const seasonOfDay = day => SEASON_ORDER[Math.floor(((Math.max(1, isInt(day) ? day : 1) - 1) % YEAR_LEN) / SEASON_LEN)];

export const seasonDay = day => ((Math.max(1, isInt(day) ? day : 1) - 1) % SEASON_LEN) + 1; // 1..30 within the season

export const seasonAt = t => seasonOfDay(dayNum(t));

export const seasonOf = s => seasonAt(s?.time);

export const isNight = t => (((t || 0) % DAY_LEN) + DAY_LEN) % DAY_LEN >= SEASONS[seasonAt(t)].nightFrom;

// Daylight 0 (dark) .. 1 (full day): dusk and dawn each fade over a few hours around the night boundaries,
// and both move with the season, so a winter afternoon is already dim and a summer evening is still light.
const ramp = (x, [a, b]) => clamp((x - a) / (b - a), 0, 1);

export function daylight(t) {
  const h = (((t || 0) % DAY_LEN) + DAY_LEN) % DAY_LEN, { dusk, dawn } = SEASONS[seasonAt(t)];
  return h < 12 ? ramp(h + DAY_LEN, dawn) : h < dawn[0] ? 1 - ramp(h, dusk) : ramp(h, dawn);
}
