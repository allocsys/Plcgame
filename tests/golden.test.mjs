// Golden safety net for the restructure (plan.md R0): fixed-seed scenarios replayed through the
// public API with a seeded rng, hashing the final state and event log. A hash change means
// behavior changed — fix the code, never the expected values. Regenerate only for an intended
// behavior change: GOLDEN_UPDATE=1 node --test tests/golden.test.mjs
// Hashes regenerated once for Companion C1 (SAVE_V 8): the state shape changed (personal fields moved into
// actors[0], mirrored on the root), so the hashed JSON differs while lone-hero values and logs are identical.
// Regenerated again for Companion C3/C3b/M1/L1/M5: additive saved fields only (actor rel, party conduct,
// ration, newcomer) — verified by stripping those four keys before hashing, which reproduces the previous
// hashes exactly, so lone-hero values and logs are unchanged.
// Regenerated again for Companion C4/M7: additive saved fields only (actor stance, campSense, task, order)
// — verified against main by stripping those four keys before hashing, which reproduces the previous hashes
// exactly, so lone-hero values and logs are unchanged.
// Regenerated again for Companion C6/L2: additive saved fields only (partyLog, rescue, ending, actor fate)
// — verified by stripping those four keys before hashing, which reproduces the previous hashes exactly, so
// lone-hero values, logs and prompt are unchanged.
// Regenerated again for Companion M2/L3: additive saved fields only (crisis, actor fateAt, raft size)
// — verified by stripping those keys before hashing, which reproduces the previous hashes exactly, so
// lone-hero values and logs are unchanged.
// Regenerated again for #168: additive saved field only (actor askWaitAt, the same-tick
// proposal guard) — verified by stripping that key before hashing, which reproduces the
// previous hashes exactly, so lone-hero values and logs are unchanged.
// Regenerated again for #175-#178: additive saved field only (conduct.pending, the ration policy
// awaiting its first shared meal) — verified by stripping that key before hashing, which reproduces
// the previous hashes exactly; the conduct-number changes are party-only, so lone-hero play is unchanged.
// Regenerated again for #176 reopened: additive saved field only (conduct.policyDay, the
// once-a-day fair-policy bonus cooldown) — lone-hero values and logs are unchanged.
// Regenerated again for #194: additive saved field only (conduct.pendingFrom, the policy a
// pending ration change replaced) — lone-hero values and logs are unchanged.
// Regenerated again for tent expansions/insulation: additive saved field only (tentUp, per-shelter
// capacity/insulation) — verified by stripping that key before hashing, which reproduces the previous
// hashes exactly, so lone-hero values and logs are unchanged.
// Regenerated again for work queues: additive saved field only (actor queue) — verified by stripping that key
// before hashing, which reproduces the previous hashes exactly, so lone-hero values and logs are unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import Sv from "../engine/index.js";
import Turn from "../engine/story/turn.js";
import Ch from "../engine/character/character.js";


// Deterministic rng (mulberry32): no Date, no Math.random anywhere in a scenario.
const rng = seed => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const canon = v => Array.isArray(v) ? v.map(canon)
  : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => [k, canon(v[k])]))
  : typeof v === "number" ? Math.round(v * 1e6) / 1e6 : v;
const hash = v => createHash("sha256").update(JSON.stringify(canon(v))).digest("hex").slice(0, 16);
const plan = (g, world, steps, r) => Sv.runPlan(g, world, Sv.sanitizePlan({ steps }, world), r);
const msgs = res => res.events.map(e => [e.act, e.ok, e.msg]);

const scenarios = {
  // New game per background, then the same first morning of work.
  backgrounds() {
    return Object.keys(Ch.BACKGROUNDS).map(bg => {
      const { world, g } = Turn.fresh(42, { bg });
      const res = plan(g, world, [{ act: "forage" }, { act: "chop" }, { act: "gather" }, { act: "drink" }], rng(7));
      return { bg, g, log: msgs(res) };
    });
  },
  // A full day of weather: tick through 24 hours on a rainy seeded day.
  weatherDay() {
    let seed = 1; while (Sv.weatherOfDay(seed, 5) !== "rain") seed++;
    const { world, g } = Turn.fresh(seed, { bg: "castaway" });
    g.time = 4 * 24; const r = rng(11), log = [];
    for (let i = 0; i < 24; i++) { Sv.tick(g, "work", r, world); log.push([g.time, Sv.weatherOf(g), Math.round(g.warmth * 10) / 10]); }
    return { seed, g, log };
  },
  huntAndFish() {
    const { world, g } = Turn.fresh(99, { bg: "hunter" });
    const res = plan(g, world, [{ act: "hunt" }, { act: "fish" }, { act: "fish" }, { act: "eat" }], rng(3));
    return { g, log: msgs(res) };
  },
  shelterAndFire() {
    const { world, g } = Turn.fresh(7, { bg: "survivalist" });
    g.inv.wood = 12;
    const res = plan(g, world, [{ act: "shelter" }, { act: "fire" }, { act: "cook" }, { act: "sleep" }], rng(5));
    return { g, log: msgs(res) };
  },
  // Sleep through a night with no fire: predators may come.
  predatorNight() {
    const { world, g } = Turn.fresh(123, { bg: "office" });
    g.time = 16; const r = rng(13), log = [];
    for (let i = 0; i < 3; i++) { const res = Sv.doAct(g, world, "sleep", r); log.push([res.ok, res.msg, g.hp, g.injury]); }
    return { g, log };
  },
  // Third signal on a ship day in dry weather: rescued.
  rescue() {
    let seed = 1, day = 3;
    outer: for (; seed < 500; seed++) for (day = 3; day < 60; day++)
      if (Sv.shipDay(seed, day) && !["rain", "storm", "thunder"].includes(Sv.weatherOfDay(seed, day))) break outer;
    const { world, g } = Turn.fresh(seed, { bg: "castaway" });
    const rocks = (() => { for (let y = 0; y < world.rows.length; y++) for (let x = 0; x < world.rows[0].length; x++) if (world.rows[y][x] === "R") return [x, y]; })();
    [g.x, g.y] = rocks; g.time = (day - 1) * 24 + 6; g.inv.wood = 20; g.signalDays = [day - 4, day - 2];
    const res = Sv.doAct(g, world, "signal", rng(17));
    return { seed, day, g, log: [[res.ok, res.msg]] };
  },
  // Save and load round trip through JSON, then keep playing.
  saveRoundTrip() {
    const save = Turn.fresh(2024, { bg: "fisher" });
    plan(save.g, save.world, [{ act: "fish" }, { act: "forage" }], rng(19));
    const back = Turn.cleanSave(JSON.parse(JSON.stringify(save)));
    const res = plan(back.g, back.world, [{ act: "chop" }, { act: "sleep" }], rng(23));
    return { save: back, log: msgs(res) };
  },
  // A week of planner-driven survival from plain commands.
  weekOfCommands() {
    const { world, g } = Turn.fresh(555, { bg: "medic" });
    const r = rng(29), log = [];
    for (const cmd of ["forage for food", "chop wood", "build a shelter", "light a fire", "cook", "eat", "drink", "sleep", "fish", "gather stones", "make a spear", "hunt", "sleep"]) {
      const p = Turn.localPlan(cmd, world);
      if (p) log.push(...msgs(Sv.runPlan(g, world, Sv.sanitizePlan(p, world), r)));
      else log.push([cmd, "unparsed"]);
    }
    return { g, log };
  }
};

test("golden: seeded scenarios hash to the committed values", () => {
  const got = Object.fromEntries(Object.entries(scenarios).map(([name, run]) => [name, hash(run())]));
  const file = new URL("./golden.expected.json", import.meta.url);
  if (process.env.GOLDEN_UPDATE) { writeFileSync(file, JSON.stringify(got, null, 2) + "\n"); return; }
  const want = JSON.parse(readFileSync(file, "utf8"));
  for (const [name, h] of Object.entries(got))
    assert.equal(h, want[name], `golden scenario "${name}" changed: behavior differs from the committed hash`);
  assert.deepEqual(Object.keys(want).sort(), Object.keys(got).sort(), "golden scenario list changed");
});
