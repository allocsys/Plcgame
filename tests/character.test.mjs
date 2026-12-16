import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const req = createRequire(import.meta.url);
const C = req("../engine/character.js"), S = req("../engine/survival.js"), T = req("../engine/turn.js");
const world = S.genWorld(7), make = o => S.newGame(world, o);

test("every positive trait has a downside", () => {
  for (const [k, t] of Object.entries(C.TRAITS)) { assert.ok(t.down, k); if (t.cost > 0) assert.ok(t.up, k); }
});
test("clean drops junk and traits that cost more than the points", () => {
  assert.deepEqual(C.clean({ bg: "nope", age: 999, int: 9, traits: ["x", "bigBuild"] }), { name: "", age: 70, int: 3, intuition: 3, strength: 3, endurance: 3, dex: 3, will: 3, bg: "castaway", traits: [] });
  assert.deepEqual(C.clean({ traits: ["bigBuild"] }).traits, ["bigBuild"]);
});
test("featherweight has less health; big build has more and eats more", () => {
  assert.equal(make({ traits: ["featherweight"] }).max, S.HP_MAX - 4);
  const big = make({ traits: ["bigBuild"] }), std = make();
  assert.equal(big.max, S.HP_MAX + 6);
  S.tick(big, "work", () => 0.99); S.tick(std, "work", () => 0.99);
  assert.ok(big.hunger < std.hunger);
});
test("sneaking traits change hunting odds", () => {
  assert.ok(S.chance(make({ traits: ["featherweight"] }), "hunt", world) > S.chance(make(), "hunt", world));
});
test("intelligence sets learning speed", () => {
  assert.ok(C.mods({ int: 1 }).learn < C.mods({ int: 5 }).learn);
});
test("v3 saves get a default character", () => {
  const s = T.fresh(3), old = { ...s, v: 3, g: { ...s.g } };
  delete old.g.char;
  assert.equal(T.cleanSave(old).g.char.bg, "castaway");
});

test("backgrounds set starting skills", () => {
  assert.equal(S.skill(make({ bg: "fisher" }), "fishing"), 4);
  assert.equal(S.skill(make({ bg: "office" }), "fishing"), 0);
});
test("skills grow by doing, failures teach less, dumb characters learn slower", () => {
  const a = make({ int: 3 }), b = make({ int: 3 }), dumb = make({ int: 1 });
  S.train(a, "fish", true); S.train(b, "fish", false); S.train(dumb, "fish", true);
  assert.ok(a.xp.fishing > b.xp.fishing && b.xp.fishing > 0 && dumb.xp.fishing < a.xp.fishing);
  let notes = []; for (let i = 0; i < 5; i++) notes.push(...S.train(a, "fish", true));
  assert.ok(notes.includes("Your fishing is now level 1."));
});
test("xp survives a save", () => {
  const s = T.fresh(3); s.g.xp.cooking = 123;
  assert.equal(T.cleanSave(JSON.parse(JSON.stringify(s))).g.xp.cooking, 123);
});

test("stats: average changes nothing, each one has its own effect", () => {
  const base = C.mods({ traits: [] });
  assert.deepEqual(C.mods(C.clean({})), base);
  const hi = k => C.mods(C.clean({ [k]: 4 }));
  assert.ok(hi("intuition").sense > base.sense);
  assert.ok(hi("strength").haul > base.haul && hi("strength").hunger > base.hunger);
  assert.ok(hi("endurance").hp > base.hp && hi("endurance").tire < base.tire);
  assert.ok(hi("dex").work > base.work && hi("dex").sneak > base.sneak);
  assert.ok(hi("will").grit < base.grit);
});

test("stats spend the same points as traits", () => {
  assert.equal(C.spent(C.clean({ strength: 4, will: 4 })), 4);
  assert.equal(C.clean({ strength: 4, will: 4 }).strength, 4);
  assert.equal(C.clean({ strength: 5, will: 4 }).strength, 3, "over budget falls back to average");
  assert.equal(C.clean({ strength: 5, will: 5, int: 1, dex: 1 }).strength, 5);
});

test("stats reach the game: odds, yields and strain", () => {
  const std = make(), keen = make({ intuition: 5 }), strong = make({ strength: 5 }), tough = make({ will: 5 });
  assert.ok(S.chance(keen, "forage", world) > S.chance(std, "forage", world));
  assert.ok(S.plenty(strong, "chop", world) > S.plenty(std, "chop", world));
  std.injury = tough.injury = 2;
  assert.ok(S.strain(tough) < S.strain(std));
});
