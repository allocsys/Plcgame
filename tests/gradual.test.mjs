// Gradual world: light, temperature and weather change over hours, not in one step.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const S = require("../engine/survival.js");

// The first day of a seed whose weather is `a` and whose next day is `b`.
const turning = (a, b, seed = 1) => { for (let d = 1; d < 3000; d++) if (S.weatherOfDay(seed, d) === a && S.weatherOfDay(seed, d + 1) === b) return d; assert.fail(a + " -> " + b); };
const hours = d => Array.from({ length: S.DAY_LEN + 1 }, (_, i) => S.weatherAt(1, (d - 1) * S.DAY_LEN + i).code);

test("light fades at dusk and dawn with no big jumps, full by day and dark at night", () => {
  assert.equal(S.daylight(8), 1);
  assert.equal(S.daylight(20), 0);
  assert.ok(S.daylight(15) > 0 && S.daylight(15) < 1, "dusk");
  assert.ok(S.daylight(23) > 0 && S.daylight(23) < 1, "dawn");
  assert.equal(S.daylight(0), 1, "full light when a day starts");
  for (let t = 0; t < 48; t++) assert.ok(Math.abs(S.daylight(t + 1) - S.daylight(t)) <= 0.5, "hour " + t);
  for (let t = 0; t < 24; t += 0.1) assert.ok(Math.abs(S.daylight(t + 0.1) - S.daylight(t)) < 0.06, "playback " + t);
});

test("a storm builds up through the steps and clears the same way", () => {
  const up = hours(turning("clear", "storm")), down = hours(turning("storm", "clear"));
  const distinct = list => list.filter((c, i) => c !== list[i - 1]);
  assert.deepEqual(distinct(up), ["clear", "overcast", "drizzle", "rain", "storm"]);
  assert.deepEqual(distinct(down), ["storm", "rain", "drizzle", "overcast", "clear"]);
});

test("the day keeps its own weather until the turn, and the chill is blended", () => {
  const d = turning("clear", "cold"), at = h => S.weatherAt(1, (d - 1) * S.DAY_LEN + h);
  assert.deepEqual(at(S.DAY_LEN - S.TURN - 1), { code: "clear", chill: 0 });
  assert.ok(at(21).chill < 0 && at(21).chill > S.WEATHER.cold.chill);
  assert.deepEqual(at(S.DAY_LEN), { code: "cold", chill: S.WEATHER.cold.chill });
});

test("each change of sky is announced, easing ones as easing", () => {
  assert.equal(S.turnNote("rain", "rain"), null);
  assert.equal(S.turnNote("overcast", "drizzle"), S.WEATHER.drizzle.start);
  assert.equal(S.turnNote("storm", "rain"), S.WEATHER.rain.ease);
  assert.equal(S.turnNote("overcast", "clear"), S.WEATHER.clear.start);
});
