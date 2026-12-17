import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SEASONS as OLD_SEASONS,
  daylight as oldDaylight,
  isNight as oldIsNight,
  seasonAt as oldSeasonAt,
  seasonDay as oldSeasonDay,
  seasonOfDay as oldSeasonOfDay,
} from "../../../engine/core/clock.js";
import {
  WEATHER as OLD_WEATHER,
  turnNote as oldTurnNote,
  weatherAt as oldWeatherAt,
  weatherOfDay as oldWeatherOfDay,
  wx as oldWx,
} from "../../../engine/core/weather.js";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import {
  SEASONS,
  WEATHER,
  daylightAtStep,
  daylightAtTick,
  fortuneOfDay,
  isNightAtTick,
  overheatingAt,
  seasonAtStep,
  seasonAtTick,
  seasonDay,
  seasonOfDay,
  turnNote,
  weatherAtTick,
  weatherCodeAtStep,
  weatherOfDay,
  wetChill,
  wetDeltaPerTick,
  wetLabel,
  wxAtStep,
  wxAtTick,
} from "../../src/rules/weather.ts";
import type { WeatherCode } from "../../src/rules/weather.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

const SEEDS = [0, 1, 2, 3, 7, 13, 42, 99, 123, 777, 2024, 31337, 100000, 123456789, 2147483647];

test("S3-T1 equality: seasons table and season-of-day match the old engine", () => {
  for (const name of ["spring", "summer", "autumn", "winter"] as const) {
    const old = OLD_SEASONS[name];
    const mine = SEASONS[name];
    assert.ok(old);
    assert.equal(mine.temp, old.temp, name);
    assert.equal(mine.nightFrom, old.nightFrom, name);
    assert.deepEqual([...mine.dusk], old.dusk, name);
    assert.deepEqual([...mine.dawn], old.dawn, name);
    assert.equal(mine.forage, old.forage, name);
    assert.equal(mine.fish, old.fish, name);
    assert.equal(mine.hunt, old.hunt, name);
    assert.equal(mine.eggs, old.eggs, name);
    assert.deepEqual(mine.odds.map(([k, p]) => [k, p]), old.odds, name);
  }
  // Night falls 16 spring / 17 summer / 15 autumn / 14 winter (12.1).
  assert.equal(SEASONS.spring.nightFrom, 16);
  assert.equal(SEASONS.summer.nightFrom, 17);
  assert.equal(SEASONS.autumn.nightFrom, 15);
  assert.equal(SEASONS.winter.nightFrom, 14);
  for (let day = 1; day <= 365; day++) {
    assert.equal(seasonOfDay(day), oldSeasonOfDay(day), `day ${day}`);
    assert.equal(seasonDay(day), oldSeasonDay(day), `day ${day}`);
  }
  assert.equal(seasonOfDay(1), "spring");
  assert.equal(seasonOfDay(31), "summer");
  assert.equal(seasonOfDay(61), "autumn");
  assert.equal(seasonOfDay(91), "winter");
  assert.equal(seasonOfDay(121), "spring");
});

test("S3-T1 equality: daylight and night match old daylight()/isNight() at whole ticks, all seasons", () => {
  for (let t = 0; t < 24 * 130; t++) {
    assert.equal(daylightAtTick(t), oldDaylight(t), `tick ${t}`);
    assert.equal(isNightAtTick(t), oldIsNight(t), `tick ${t}`);
    assert.equal(seasonAtTick(t), oldSeasonAt(t), `tick ${t}`);
  }
  // Spot values: full day at dawn tick 0, dark at nightFrom, ramps ~3h.
  assert.equal(daylightAtTick(0), 1);
  assert.equal(isNightAtTick(16), true); // spring night from 16
  assert.ok(Math.abs(daylightAtTick(16) - 1 / 3) < 1e-12); // dusk ramp ends 17
  assert.equal(daylightAtTick(17), 0);
  assert.ok(daylightAtTick(15.5) > 0 && daylightAtTick(15.5) <= 0.5);
  const winterDay = 91 * 24; // first winter day starts tick 90*24; use day 100
  assert.equal(isNightAtTick(99 * 24 + 14), true); // winter night from 14
  assert.equal(daylightAtTick(99 * 24 + 16), 0); // winter dusk ramp ends 16
  assert.ok(winterDay > 0);
  const summerTick = 40 * 24 + 16; // summer 16:00 tick-of-day still light
  assert.ok(daylightAtTick(summerTick) > 0);
  assert.equal(isNightAtTick(summerTick), false);
  assert.equal(daylightAtStep(0), 1);
  assert.equal(seasonAtStep(30 * STEPS_PER_DAY), "summer");
});

test("S3-T1 equality: weatherOfDay matches old for same seed+day (15 seeds x 200 days)", () => {
  let kinds = new Set<string>();
  for (const seed of SEEDS) {
    for (let day = 1; day <= 200; day++) {
      const mine = weatherOfDay(seed, day);
      assert.equal(mine, oldWeatherOfDay(seed, day), `seed ${seed} day ${day}`);
      kinds.add(mine);
    }
  }
  assert.equal(weatherOfDay(7, 1), "clear"); // day 1 always clear
  assert.ok(kinds.size >= 6, `spell variety: ${[...kinds].join(",")}`);
});

test("S3-T1 equality: weatherAt and wx blend match old at whole ticks", () => {
  for (const seed of SEEDS) {
    for (let t = 0; t < 24 * 70; t += 1) {
      const mine = weatherAtTick(seed, t);
      const old = oldWeatherAt(seed, t);
      assert.equal(mine.code, old.code, `seed ${seed} tick ${t}`);
      assert.equal(mine.chill, old.chill, `seed ${seed} tick ${t}`);
    }
    for (let t = 0; t < 24 * 70; t += 7) {
      const mine = wxAtTick(seed, t);
      const old = oldWx({ wseed: seed, time: t });
      for (const k of ["chill", "drain", "work", "wet", "thirst", "dry", "spoil", "sight", "rest", "pred", "fire", "bolt"] as const) {
        assert.equal(mine[k], old[k], `seed ${seed} tick ${t} ${k}`);
      }
    }
  }
  // Table verbatim.
  for (const [code, def] of Object.entries(WEATHER)) {
    const old = OLD_WEATHER[code];
    assert.ok(old, code);
    assert.equal(def.chill, old.chill, code);
    assert.equal(def.drain, old.drain, code);
    assert.equal(def.wet, old.wet, code);
    assert.equal(def.name, old.name, code);
  }
  assert.equal(turnNote("clear", "rain"), oldTurnNote("clear", "rain"));
  assert.equal(turnNote("rain", "overcast"), oldTurnNote("rain", "overcast"));
  assert.equal(turnNote("rain", "rain"), null);
});

test("weather at fractional steps interpolates the evening turn, never jumps", () => {
  // Find a seed/day where tomorrow differs, then walk the turn.
  let found = false;
  for (const seed of SEEDS) {
    for (let day = 2; day < 60 && !found; day++) {
      if (weatherOfDay(seed, day) === weatherOfDay(seed, day + 1)) continue;
      const start = (day - 1) * STEPS_PER_DAY + 17 * STEPS_PER_OLD_TICK;
      let prev = wxAtStep(seed, start).chill;
      for (let s = start; s < start + 7 * STEPS_PER_OLD_TICK; s += 25) {
        const chill = wxAtStep(seed, s).chill;
        assert.ok(Math.abs(chill - prev) < 0.2, `chill jump ${prev} -> ${chill}`);
        prev = chill;
      }
      found = true;
    }
  }
  assert.ok(found);
  assert.equal(weatherCodeAtStep(7, 0), "clear");
});

test("wetness, wet chill and overheating port the old numbers", () => {
  const rain = { ...WEATHER.rain, code: "rain" as WeatherCode, season: "spring" as const };
  assert.equal(wetDeltaPerTick(rain), 8);
  assert.equal(wetDeltaPerTick(rain, { sheltered: true }), -5);
  const clear = { ...WEATHER.clear, code: "clear" as WeatherCode, season: "spring" as const };
  assert.equal(wetDeltaPerTick(clear), -5);
  assert.equal(wetDeltaPerTick(clear, { nearFire: true }), -12);
  assert.equal(wetChill(50), 0.5);
  assert.equal(wetLabel(0), "dry");
  assert.equal(wetLabel(30), "wet");
  assert.equal(wetLabel(80), "soaked");
  // No clothing yet: never overheating. Warm clothes in a heatwave: yes.
  assert.equal(overheatingAt(7, 4 * STEPS_PER_OLD_TICK), false);
  let heatStep = -1;
  for (let day = 2; day < 120 && heatStep < 0; day++) {
    if (weatherOfDay(7, day) === "heat") heatStep = (day - 1) * STEPS_PER_DAY + 4 * STEPS_PER_OLD_TICK;
  }
  if (heatStep >= 0) {
    assert.equal(overheatingAt(7, heatStep, { clothingWarm: 0.2 }), true);
    assert.equal(overheatingAt(7, heatStep, { clothingWarm: 0.2, sheltered: true }), false);
  }
  assert.equal(fortuneOfDay(7, 1), 0);
  assert.ok(Math.abs(fortuneOfDay(7, 5)) <= 1);
});

test("sim: rain soaks the hero, drains a fire faster, and chill bends warmth", () => {
  // Find a rainy day for seed 7 and jump the clock there (fixture).
  let rainDay = -1;
  for (let day = 2; day < 90; day++) {
    if (weatherOfDay(7, day) === "rain") { rainDay = day; break; }
  }
  assert.ok(rainDay > 0, "seed 7 has a rainy day");
  const state = createState(7);
  state.step = (rainDay - 1) * STEPS_PER_DAY + 2 * STEPS_PER_OLD_TICK;
  const hero = state.actors[0];
  assert.ok(hero);
  hero.needs.warmth = 80;
  const fire = state.entities.find((e) => e.kind === "tree");
  assert.ok(fire);
  // A lit campfire entity beside the hero, full fuel.
  const campfire = { ...fire, id: 99999, kind: "campfire", lit: true, fuelSteps: 15000, stocks: {} };
  state.entities.push(campfire);
  hero.x = campfire.x;
  hero.y = campfire.y;
  for (let i = 0; i < STEPS_PER_OLD_TICK; i++) step(state, []);
  // One game hour of rain: wet +8 shed by the shirt's rain share
  // (0.05, S3-T3) = 7.6, fire burned 2 ticks of fuel.
  assert.ok(Math.abs(hero.wet - 7.6) < 0.01, `wet ${hero.wet}`);
  assert.ok(Math.abs(campfire.fuelSteps - (15000 - 2 * STEPS_PER_OLD_TICK)) < 1, `fuel ${campfire.fuelSteps}`);
});

test("sim: shelter keeps rain off and a lit fire dries a soaked hero fastest", () => {
  const dayOf = (kind: string): number => {
    for (let day = 2; day < 120; day++) {
      if (weatherOfDay(7, day) === kind) return day;
    }
    throw new Error(`seed 7 has no ${kind} day`);
  };
  // One game hour from wet=50 at 08:00 on the given day, with an
  // optional shelter or lit campfire standing on the hero's tile.
  const wetAfterHour = (day: number, cover: "none" | "shelter" | "fire"): number => {
    const state = createState(7);
    state.step = (day - 1) * STEPS_PER_DAY + 2 * STEPS_PER_OLD_TICK;
    const hero = state.actors[0];
    assert.ok(hero);
    hero.wet = 50;
    hero.needs.warmth = 95; hero.needs.hunger = 95; hero.needs.thirst = 95;
    if (cover !== "none") {
      const base = state.entities.find((e) => e.kind === "tree");
      assert.ok(base);
      state.entities.push({
        ...base, id: 99998, x: hero.x, y: hero.y, stocks: {},
        kind: cover === "shelter" ? "shelter" : "campfire",
        lit: cover === "fire", fuelSteps: 999999, cap: 1, hut: false, ins: 0,
      });
    }
    for (let i = 0; i < STEPS_PER_OLD_TICK; i++) step(state, []);
    return hero.wet;
  };
  const rain = dayOf("rain");
  // In the open rain soaks (+8 shed by the shirt's rain share);
  // under a shelter the same hour dries at the cover rate (old
  // tick.js: soak only with no cover).
  assert.ok(Math.abs(wetAfterHour(rain, "none") - 57.6) < 0.01);
  assert.ok(Math.abs(wetAfterHour(rain, "shelter") - 45) < 0.01);
  const clear = dayOf("clear");
  // Dry air dries 5 an hour; a lit fire dries 12.
  assert.ok(Math.abs(wetAfterHour(clear, "none") - 45) < 0.01);
  assert.ok(Math.abs(wetAfterHour(clear, "fire") - 38) < 0.01);
});
