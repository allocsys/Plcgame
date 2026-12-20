// What the voice shows of things it does not know yet (CRAFT-UNKNOWN-3):
// hidden names, no recipes, no buttons, every row kept, and a cue when a
// thing becomes known.
import assert from "node:assert/strict";
import { test } from "node:test";
import { reveal, sight } from "../../src/rules/lore.ts";
import { voiceKnowing } from "../../src/sim/lore.ts";
import { createState, heroOf } from "../../src/sim/state.ts";
import { bagLoreModel } from "../../src/ui/bag-lore.ts";
import { brainModel } from "../../src/ui/brain-model.ts";
import { craftModel } from "../../src/ui/craft-model.ts";
import { craftSections, readyCounts } from "../../src/ui/craft-sections.ts";
import { cueMark, cuesSince } from "../../src/ui/cue-model.ts";
import { createCues } from "../../src/ui/hud-cues.ts";
import { hiddenName } from "../../src/ui/lore-view.ts";
import type { PulseTone } from "../../src/ui/hud-tabs.ts";

function game() {
  const state = createState(3);
  state.heroAuto = true;
  const hero = heroOf(state);
  assert.ok(hero);
  return { state, hero };
}

test("voice knowing: everything outside a real game, water always, else by sightings", () => {
  const { state } = game();
  assert.equal(voiceKnowing(state, "spear"), "unknown");
  assert.equal(voiceKnowing(state, "water"), "known");
  sight(state.parasite.lore, "spear", 1, state.parasite.level);
  assert.equal(voiceKnowing(state, "spear"), "glimpsed");
  sight(state.parasite.lore, "spear", 4, state.parasite.level);
  assert.equal(voiceKnowing(state, "spear"), "known");
  const plain = createState(3);
  assert.equal(voiceKnowing(plain, "spear"), "known");
});

test("craft rows: a new voice sees placeholders, no recipes and no buttons, and no row is lost", () => {
  const { state, hero } = game();
  hero.inv = { wood: 9, stones: 9, leaves: 9, vine: 9 };
  const rows = craftModel(state, hero);
  const plain = createState(3);
  const all = craftModel(plain, heroOf(plain)!);
  assert.equal(rows.length, all.length);
  for (const row of rows) {
    assert.equal(row.knowing, "unknown", row.recipe);
    assert.match(row.name, /^Unknown /, row.recipe);
    assert.equal(row.ready, false);
    assert.deepEqual(row.chips, []);
    assert.equal(row.costText, "");
  }
  const counts = readyCounts(rows);
  assert.ok(Object.values(counts).every((n) => n === 0));
});

test("craft rows: glimpsed shows the name only, known shows everything", () => {
  const { state, hero } = game();
  hero.inv = { wood: 9, stones: 9, leaves: 9 };
  const level = state.parasite.level;
  sight(state.parasite.lore, "spear", 1, level);
  reveal(state.parasite.lore, "campfire");
  const rows = craftModel(state, hero);
  const spear = rows.find((r) => r.recipe === "spear");
  assert.ok(spear);
  assert.equal(spear.knowing, "glimpsed");
  assert.equal(spear.name, "Spear");
  assert.deepEqual(spear.chips, []);
  assert.equal(spear.ready, false);
  const fire = rows.find((r) => r.recipe === "campfire");
  assert.ok(fire);
  assert.equal(fire.knowing, "known");
  assert.equal(fire.name, "Campfire");
  assert.ok(fire.chips.length > 0);
});

test("craft sections: not yet understood comes last, glimpsed first, apart from the rest", () => {
  const { state, hero } = game();
  sight(state.parasite.lore, "axe", 1, state.parasite.level);
  reveal(state.parasite.lore, "knife");
  const rows = craftModel(state, hero);
  const tools = craftSections(rows, "tools");
  const unseen = tools.find((s) => s.id === "unseen");
  assert.ok(unseen);
  assert.equal(tools.at(-1)?.id, "unseen");
  assert.equal(unseen.rows[0]?.recipe, "axe");
  assert.ok(!unseen.rows.some((r) => r.recipe === "knife"));
  assert.ok(tools.filter((s) => s.id !== "unseen").some((s) => s.rows.some((r) => r.recipe === "knife")));
});

test("hidden names: a kind, never the real name", () => {
  assert.equal(hiddenName("axe"), "Unknown tool");
  assert.equal(hiddenName("shelter"), "Unknown building");
  assert.equal(hiddenName("repair:axe"), "Unknown tool");
  assert.equal(hiddenName("wood"), "Unknown material");
  assert.equal(hiddenName("stash"), "Unknown work");
  assert.equal(hiddenName("search:wreck"), "Unknown work");
});

test("bag rows: unknown things lose name and button, water stays, rows stay", () => {
  const { state, hero } = game();
  hero.inv = { berries: 2, wood: 3 };
  hero.worn.body = null; // the starting shirt is a bag row too
  hero.water.clean = 2;
  const bag = bagLoreModel(state, hero);
  assert.equal(bag.rows.length, 2);
  assert.equal(bag.water.clean, 2);
  for (const row of bag.rows) {
    assert.equal(row.knowing, "unknown");
    assert.match(row.title, /^Unknown /);
    assert.equal(row.useLabel, null);
  }
  assert.deepEqual(bag.rows.map((r) => r.count).sort(), [2, 3]);
  reveal(state.parasite.lore, "berries");
  const after = bagLoreModel(state, hero);
  const berries = after.rows.find((r) => r.item === "berries");
  assert.ok(berries);
  assert.equal(berries.title, "Berries");
  assert.equal(berries.useLabel, "Eat");
});

test("bag rows: nothing is hidden outside a real game", () => {
  const state = createState(3);
  const hero = heroOf(state);
  assert.ok(hero);
  hero.inv = { berries: 2 };
  const row = bagLoreModel(state, hero).rows[0];
  assert.equal(row?.knowing, "known");
  assert.equal(row?.useLabel, "Eat");
});

test("brain hunch: an unseen recipe stays unnamed until the voice knows it", () => {
  const { state } = game();
  const hunch = () => brainModel(state).lobes.find((l) => l.id === "hunch")?.nodes ?? [];
  const before = hunch();
  assert.ok(before.length > 0);
  assert.ok(before.every((n) => /^Unknown /.test(n.label)));
  const first = before[0];
  assert.ok(first);
  const recipe = first.id.slice("hunch-".length);
  reveal(state.parasite.lore, recipe);
  const named = hunch().find((n) => n.id === first.id);
  assert.ok(named);
  assert.ok(!/^Unknown /.test(named.label));
});

test("learn cue: becoming known pulses the Craft tab once, with words only for several", () => {
  const { state } = game();
  const mark = cueMark(state);
  assert.deepEqual(cuesSince(mark, state), []);
  sight(state.parasite.lore, "spear", 2, state.parasite.level);
  assert.deepEqual(cuesSince(cueMark(state), state), []); // glimpsed is not known
  const before = cueMark(state);
  sight(state.parasite.lore, "spear", 3, state.parasite.level);
  assert.deepEqual(cuesSince(before, state), [{ kind: "learn", line: null }]);
  const next = cueMark(state);
  reveal(state.parasite.lore, "axe");
  reveal(state.parasite.lore, "knife");
  const cues = cuesSince(next, state);
  assert.equal(cues.length, 1);
  assert.equal(cues[0]?.kind, "learn");
  assert.match((cues[0] as { line: string }).line, /2 more things/);
});

test("learn cue: the Craft tab pulses gold, a saved game replays nothing", () => {
  const { state } = game();
  sight(state.parasite.lore, "spear", 5, state.parasite.level); // known already at load
  const pulses: { tone: PulseTone; name: string | undefined }[] = [];
  const lines: string[] = [];
  const cues = createCues({
    tab: (tone, name) => pulses.push({ tone, name }), eye: () => {}, say: (l) => lines.push(l),
  });
  cues.update(state);
  assert.equal(pulses.length, 0);
  sight(state.parasite.lore, "axe", 5, state.parasite.level);
  cues.update(state);
  assert.deepEqual(pulses, [{ tone: "level", name: "craft" }]);
  assert.equal(lines.length, 0);
});
