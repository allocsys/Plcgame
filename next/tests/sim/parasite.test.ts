// Parasite state and xp (P7b-1, plan.md 8a): level table, xp sources,
// save backfill, and the state staying inside the determinism hash.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  LEVEL_CAP, XP_AT, XP_CAP, XP_DAY, XP_NUDGE_MAX, addXp, cleanParasite,
  levelAt, nudgeXp, startParasite, xpToNext,
} from "../../src/rules/parasite.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { hashState } from "../../src/sim/hash.ts";
import { earnXp, parasiteDaily } from "../../src/sim/parasite.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

test("level table: starts at 1, climbs with xp, caps at the top", () => {
  assert.equal(levelAt(0), 1);
  assert.equal(levelAt(XP_AT[1] ?? 0), 2);
  assert.equal(levelAt((XP_AT[1] ?? 0) - 0.01), 1);
  assert.equal(levelAt(XP_CAP), LEVEL_CAP);
  assert.equal(levelAt(XP_CAP * 10), LEVEL_CAP);
  assert.equal(xpToNext(0), XP_AT[1]);
  assert.equal(xpToNext(XP_CAP), 0);
});

test("addXp keeps level in step, ignores non-positive, and clamps at the cap", () => {
  const parasite = startParasite();
  assert.equal(addXp(parasite, 0), 0);
  assert.equal(addXp(parasite, -5), 0);
  assert.equal(addXp(parasite, Number.NaN), 0);
  assert.equal(parasite.xp, 0);
  assert.equal(addXp(parasite, XP_AT[2] ?? 0), 2);
  assert.equal(parasite.level, 3);
  addXp(parasite, XP_CAP * 5);
  assert.equal(parasite.xp, XP_CAP);
  assert.equal(parasite.level, LEVEL_CAP);
});

test("nudge xp scales with fit and is bounded", () => {
  assert.equal(nudgeXp(0), 0);
  assert.equal(nudgeXp(1), XP_NUDGE_MAX);
  assert.equal(nudgeXp(5), XP_NUDGE_MAX);
  assert.equal(nudgeXp(-1), 0);
  assert.ok(nudgeXp(0.5) > 0 && nudgeXp(0.5) < XP_NUDGE_MAX);
});

test("cleanParasite backfills old saves and repairs junk", () => {
  assert.deepEqual(cleanParasite(undefined), startParasite());
  assert.deepEqual(cleanParasite("voice"), startParasite());
  assert.deepEqual(cleanParasite([1, 2]), startParasite());
  // Level is rebuilt from xp, so a lying level cannot survive.
  const lied = cleanParasite({ level: 9, xp: 0 });
  assert.equal(lied.level, 1);
  const fixed = cleanParasite({
    xp: 120, hosts: 0.4, taint: { corruption: 500, resentment: -4 }, adrift: { sinceStep: 77 },
  });
  assert.equal(fixed.level, levelAt(120));
  assert.equal(fixed.hosts, 1);
  assert.deepEqual(fixed.taint, { corruption: 100, resentment: 0 });
  assert.deepEqual(fixed.adrift, { sinceStep: 77 });
  assert.equal(cleanParasite({ xp: "x", adrift: { sinceStep: -3 } }).adrift, null);
});

test("earnXp pays a living host's voice, announces level-ups, and stops when dead or adrift", () => {
  const state = createState(42);
  const events: SimEvent[] = [];
  earnXp(state, 5, events);
  assert.equal(state.parasite.xp, 5);
  assert.equal(events.length, 0);
  earnXp(state, XP_AT[1] ?? 0, events);
  assert.equal(state.parasite.level, 2);
  assert.equal(events.filter((e) => e.type === "note").length, 1);

  const before = state.parasite.xp;
  state.parasite.adrift = { sinceStep: state.step };
  earnXp(state, 50, events);
  assert.equal(state.parasite.xp, before);
  state.parasite.adrift = null;
  const host = state.actors[0];
  assert.ok(host);
  host.dead = true;
  earnXp(state, 50, events);
  assert.equal(state.parasite.xp, before);
});

test("a day survived pays only a well host", () => {
  const state = createState(7);
  const host = state.actors[0];
  assert.ok(host);
  const events: SimEvent[] = [];
  host.needs.hp = host.needs.maxHp;
  host.mind.strain = 0;
  parasiteDaily(state, host, events);
  assert.equal(state.parasite.xp, XP_DAY);
  host.needs.hp = host.needs.maxHp * 0.2;
  parasiteDaily(state, host, events);
  assert.equal(state.parasite.xp, XP_DAY);
});

test("parasite state is in the hash, survives a save, and replays identically", () => {
  const a = createState(99);
  const b = createState(99);
  assert.equal(hashState(a), hashState(b));
  earnXp(a, 12, []);
  assert.notEqual(hashState(a), hashState(b));

  for (let n = 0; n < 200; n++) step(a, []);
  const loaded = parseSave(serializeSave(a));
  assert.ok(loaded.ok);
  assert.equal(hashState(loaded.state), hashState(a));
  assert.deepEqual(loaded.state.parasite, a.parasite);
  for (let n = 0; n < 200; n++) {
    step(a, []);
    step(loaded.state, []);
  }
  assert.equal(hashState(loaded.state), hashState(a));
});

test("an older save with no parasite loads at level 1 and keeps playing", () => {
  const state = createState(5);
  const envelope = JSON.parse(serializeSave(state));
  delete envelope.state.parasite;
  const loaded = parseSave(JSON.stringify(envelope));
  assert.ok(loaded.ok);
  assert.deepEqual(loaded.state.parasite, startParasite());
  for (let n = 0; n < 400; n++) step(loaded.state, []);
});
