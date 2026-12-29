// Colony first-day flow, migration, new H3, attrition-guard
// option. Old saves migrate in parseSave; boot seeds (ensureColony).
import assert from "node:assert/strict";
import { test } from "node:test";
import { startColony } from "../../src/sim/colony.ts";
import {
  beginColonyFirstDay, colonyFirstDayView, ensureColony,
  nameHost, nameHousehold, nameVoice, newColonyGame,
  setAttritionGuard, updateColonyFirstDay,
} from "../../src/sim/colony-start.ts";
import { updateDark } from "../../src/sim/dark.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import type { SimState } from "../../src/sim/state.ts";
import { createState, livingParty } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { startVillage } from "../../src/sim/village-start.ts";

test("createState is a colony state from birth", () => {
  const state = createState(7);
  assert.equal(state.colony.hostId, state.actors[0]?.id);
  assert.equal(state.colony.cap, 6);
  assert.ok(state.daimon);
  assert.equal(nameHousehold(state, "Ash"), true);
  assert.equal(nameVoice(state, "Itch"), true);
  assert.equal(setAttritionGuard(state, true), true);
  assert.equal(beginColonyFirstDay(state), true);
});

test("first day: names, starter list scaled, roster, kin ask advances", () => {
  const state = newColonyGame(7, {
    household: "  Ash House ", hostName: "Mara", voiceName: "Itch",
  });
  const view = colonyFirstDayView(state);
  assert.equal(view.household, "Ash House");
  assert.equal(view.host, "Mara");
  assert.equal(view.voice, "Itch");
  assert.equal(view.ask, "wood");
  assert.match(view.line, /short of wood/);
  assert.deepEqual(view.targets,
    { wood: 24, cooked: 9, fish: 9, berries: 18 });
  assert.equal(view.tasks, 6);
  const presets = livingParty(state).map(
    (a) => state.colony.roster?.[a.id]);
  assert.deepEqual(presets, ["dusk", "watch", "threshold"]);
  // Idempotent: no duplicate rows, ask progress kept.
  assert.equal(beginColonyFirstDay(state), true);
  assert.equal(state.colony.tasks.length, 6);
  // Kin speaks once; wood arriving advances to the fire ask.
  const events: Parameters<typeof updateColonyFirstDay>[1] = [];
  updateColonyFirstDay(state, events);
  updateColonyFirstDay(state, events);
  assert.equal(events.length, 1);
  state.actors[0]!.inv.wood = (state.actors[0]!.inv.wood ?? 0) + 5;
  updateColonyFirstDay(state, events);
  assert.equal(colonyFirstDayView(state).ask, "fire");
  assert.equal(events.length, 2);
  // Blank names never wipe.
  assert.equal(nameHousehold(state, "  "), false);
  assert.equal(colonyFirstDayView(state).household, "Ash House");
});

test("new colony H3 sane: house, hearth, packs, deterministic", () => {
  const a = newColonyGame(11);
  const b = newColonyGame(11);
  assert.equal(livingParty(a).length, 3);
  assert.equal(a.colony?.hostId, a.actors[0]?.id);
  assert.ok(a.entities.some((e) => e.kind === "shelter" && e.hut));
  assert.ok(a.entities.some((e) => e.kind === "campfire"));
  for (const actor of livingParty(a)) {
    assert.ok((actor.inv.dried ?? 0) >= 1, `${actor.name} has food`);
    assert.ok(Object.keys(actor.tools).length >= 1);
  }
  assert.equal(serializeSave(a), serializeSave(b));
  // First nights: household still standing after 2 days.
  for (let n = 0; n < 36000; n++) step(a, []);
  assert.ok(livingParty(a).length >= 1, "someone lasts 2 days");
});

test("migration: hero=host, village/stores/era persist, asks skipped", () => {
  const state = createState(5);
  startVillage(state, []);
  state.step = 5000;
  state.actors[0]!.inv.wood = 17;
  state.parasite.era.index = 2;
  state.parasite.era.year = 1450;
  const entities = state.entities.length;
  const tiles = [...state.world.tiles];
  const raw = JSON.parse(serializeSave(state)) as { state: Record<string, unknown> };
  delete raw.state.colony; // a pre-colony save
  delete raw.state.daimon;
  raw.state.newPlay = false;
  const loaded = parseSave(JSON.stringify(raw));
  assert.ok(loaded.ok);
  if (!loaded.ok) return;
  const migrated = loaded.state;
  assert.equal(migrated.colony.hostId, migrated.actors[0]?.id);
  assert.equal(migrated.colony.migratedStep, 5000);
  assert.ok(migrated.daimon, "the voice is present after migration");
  assert.equal(migrated.actors[0]?.inv.wood, 17);
  assert.equal(migrated.parasite.era.index, 2);
  assert.equal(migrated.parasite.era.year, 1450);
  assert.equal(migrated.entities.length, entities);
  assert.deepEqual(migrated.world.tiles, tiles);
  assert.equal(ensureColony(migrated), true, "boot seeds a migrated save");
  assert.equal(colonyFirstDayView(migrated).active, false, "asks skipped mid-game");
  assert.ok(migrated.colony.tasks.length > 0, "starter seeded");
  assert.equal(ensureColony(migrated), false, "boot seeding is idempotent");
});

test("migration keeps a disabled colony's list", () => {
  const state = createState(5);
  startColony(state);
  (state.colony as { enabled?: boolean }).enabled = false;
  state.colony.attritionGuard = true;
  state.colony.tasks.push({
    id: 9, act: "chop", priority: 3, claimedBy: null,
    glyph: "…", reason: "waiting", refusals: [],
  });
  state.colony.nextTaskId = 10;
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  if (!loaded.ok) return;
  assert.equal(loaded.state.colony.tasks.length, 1, "list kept, no starter");
  assert.equal(loaded.state.colony.tasks[0]?.id, 9);
  assert.equal(loaded.state.colony.attritionGuard, undefined, "guard off");
  assert.equal(ensureColony(loaded.state), false, "step 0: asks not skipped");
  assert.equal(loaded.state.colony.tasks.length, 1);
});

function darkTear(guard: boolean, size: number): number {
  const state = newColonyGame(3, { attritionGuard: guard });
  while (livingParty(state).length < size) {
    const extra = { ...state.actors[1]! };
    extra.id = 900 + livingParty(state).length;
    extra.name = `X${extra.id}`;
    state.actors.push(extra);
  }
  // Night, everyone exposed: no fire lit, no shelter cover.
  state.step = 17000; // deep night tick (checked below via tear)
  for (const e of state.entities) if (e.kind === "campfire") e.lit = false;
  for (const a of state.actors) { a.x = 1.5; a.y = 1.5; a.asleep = false; }
  const before = state.actors.map((a) => a.needs.hp);
  // E-1: dark grace is per person by step; advance like step() does.
  for (let n = 0; n < 400 && state.actors.every(
    (a, i) => a.needs.hp === before[i]); n++) {
    state.step += 1;
    updateDark(state, []);
  }
  const lost = state.actors.reduce(
    (sum, a, i) => sum + (before[i]! - a.needs.hp), 0);
  return lost;
}

test("attrition guard: halves dark tear at H3, inert at H6/off", () => {
  const off = darkTear(false, 3);
  const on = darkTear(true, 3);
  assert.ok(off > 0, "dark tears unguarded");
  assert.ok(Math.abs(on - off / 2) < 0.001, `guard ${on} vs off ${off}`);
  assert.equal(darkTear(true, 6), darkTear(false, 6));
});

test("save: C-6 fields round-trip, junk cleaned", () => {
  const state: SimState = newColonyGame(9, {
    household: "Ash", attritionGuard: true,
  });
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  if (loaded.ok) {
    assert.equal(loaded.state.colony.name, "Ash");
    assert.equal(loaded.state.colony.attritionGuard, true);
    assert.equal(loaded.state.colony.firstDay?.ask, 0);
  }
  const junk = JSON.parse(serializeSave(state)) as {
    state: { colony: Record<string, unknown> };
  };
  junk.state.colony.name = 42;
  junk.state.colony.firstDay = "nope";
  junk.state.colony.attritionGuard = "yes";
  junk.state.colony.migratedStep = "later";
  const cleaned = parseSave(JSON.stringify(junk));
  assert.ok(cleaned.ok);
  if (cleaned.ok) {
    assert.equal(cleaned.state.colony.name, undefined);
    assert.equal(cleaned.state.colony.firstDay, undefined);
    assert.equal(cleaned.state.colony.attritionGuard, undefined);
    assert.equal(cleaned.state.colony.migratedStep, undefined);
  }
});
