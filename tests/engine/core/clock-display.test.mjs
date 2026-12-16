import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";

test("the wall clock matches the sky: noon is bright, midnight is dark, sunrise is 06:00, in every season", () => {
  for (const day of [1, 31, 61, 91]) for (let tick = 0; tick < 24; tick++) {
    const t = (day - 1) * 24 + tick, hour = S.clockHour(t);
    assert.ok(Number.isInteger(hour) && hour >= 0 && hour < 24);
    if (hour === 12) { assert.equal(S.daylight(t), 1, "noon day " + day); assert.equal(S.isNight(t), false); }
    if (hour === 0) { assert.ok(S.daylight(t) < 0.1, "midnight day " + day + ": " + S.daylight(t)); assert.equal(S.isNight(t), true); }
    if (hour === 6) assert.equal(S.daylight(t), 1, "full light by 06:00, day " + day);
  }
  assert.equal(S.clockHour(0), 6);
  assert.equal(S.clockHour(18), 0);
  assert.equal(S.clockHour(23.9), 5, "fractional playback time floors");
});

test("runPlan records where companions stand every tick, one tile at a time", () => {
  const world = S.genWorld(7);
  const g = S.newGame(world, { name: "Hero", bg: "castaway" }, [{ name: "Mara", bg: "hunter" }, { name: "Ivo", bg: "fisher" }]);
  const t0 = g.time;
  const res = S.runPlan(g, world, S.sanitizePlan({ steps: [{ act: "goto", to: "water" }, { act: "wait" }, { act: "wait" }] }, world), () => 0.5);
  assert.ok(Array.isArray(res.moves) && res.moves.length >= 2);
  assert.equal(res.moves[0][0], t0, "starts at the time the plan began");
  assert.equal(res.moves.at(-1)[0], g.time, "ends at the time it finished");
  for (let i = 1; i < res.moves.length; i++) {
    assert.equal(res.moves[i][0], res.moves[i - 1][0] + 1, "one entry per tick");
    for (const [id, x, y] of res.moves[i][1]) {
      const [, px, py] = res.moves[i - 1][1].find(p => p[0] === id);
      assert.ok(Math.abs(x - px) + Math.abs(y - py) <= 1, "no teleporting between ticks");
    }
  }
  const last = Object.fromEntries(res.moves.at(-1)[1].map(([id, x, y]) => [id, [x, y]]));
  for (const a of g.actors.slice(1)) assert.deepEqual(last[a.id], [a.x, a.y], "the record ends where they really are");
  assert.equal(g.trace, undefined, "nothing recorded leaks into the saved state");
  // A lone hero has nothing to record, and a plain tick outside a plan records nothing.
  const solo = S.newGame(world, { name: "Solo", bg: "castaway" });
  assert.deepEqual(S.runPlan(solo, world, S.sanitizePlan({ steps: [{ act: "wait" }] }, world), () => 0.5).moves.at(-1)[1], []);
});
