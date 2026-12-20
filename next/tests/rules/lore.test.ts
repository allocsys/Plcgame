// CRAFT-UNKNOWN-2: the voice's lore rules.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  LORE_CAP, cleanLore, knowing, learnAt, loreIdOf, loreKind, loreName, reveal, sight, startLore,
} from "../../src/rules/lore.ts";

test("kinds: food and raw are material, made things crafted, camp acts work", () => {
  assert.equal(loreKind("wood"), "material");
  assert.equal(loreKind("berries"), "material");
  assert.equal(loreKind("rope"), "crafted");
  assert.equal(loreKind("axe"), "crafted");
  assert.equal(loreKind("shelter"), "crafted");
  assert.equal(loreKind("dry"), "work");
  assert.equal(loreKind("campfire"), "work");
});

test("pace: 3 materials and work, 5 crafted; one fewer from level 3, never under 2", () => {
  assert.equal(learnAt("wood", 1), 3);
  assert.equal(learnAt("rope", 1), 5);
  assert.equal(learnAt("dry", 1), 3);
  assert.equal(learnAt("wood", 3), 2);
  assert.equal(learnAt("rope", 3), 4);
  assert.equal(learnAt("wood", 10), 2);
});

test("states: unknown, glimpsed after one sighting, known at the pace", () => {
  const lore = startLore();
  assert.equal(knowing(lore, "rope", 1), "unknown");
  assert.equal(sight(lore, "rope", 1, 1), false);
  assert.equal(knowing(lore, "rope", 1), "glimpsed");
  for (let i = 0; i < 3; i++) assert.equal(sight(lore, "rope", 1, 1), false);
  assert.equal(sight(lore, "rope", 1, 1), true, "the fifth sighting teaches it");
  assert.equal(knowing(lore, "rope", 1), "known");
  assert.equal(sight(lore, "rope", 1, 1), false, "said once");
});

test("level 3 lowers the bar for what is already glimpsed", () => {
  const lore = startLore();
  sight(lore, "wood", 2, 1);
  assert.equal(knowing(lore, "wood", 1), "glimpsed");
  assert.equal(knowing(lore, "wood", 3), "known");
});

test("mend and search rows follow their tool and the search", () => {
  assert.equal(loreIdOf("repair:axe"), "axe");
  assert.equal(loreIdOf("search:wreck"), "search");
  const lore = startLore();
  sight(lore, "repair:axe", 1, 1);
  assert.equal(lore.axe, 1);
});

test("reveal makes it known at once; names read well", () => {
  const lore = startLore();
  reveal(lore, "medicine");
  assert.equal(lore.medicine, LORE_CAP);
  assert.equal(knowing(lore, "medicine", 1), "known");
  assert.equal(loreName("axe"), "stone axe");
  assert.equal(loreName("dry"), "drying");
});

test("clean: old saves are empty, junk drops, zeros stay", () => {
  assert.deepEqual(cleanLore(undefined), {});
  assert.deepEqual(cleanLore([1, 2]), {});
  const clean = cleanLore({ wood: 2, rope: 0, bad: "x", neg: -1, big: 500, frac: 2.9, "": 3 });
  assert.deepEqual(clean, { wood: 2, rope: 0, big: LORE_CAP, frac: 2 });
  assert.deepEqual(cleanLore(clean), clean, "round trip");
});
