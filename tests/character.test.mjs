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
  assert.deepEqual(C.clean({ bg: "nope", age: 999, int: 9, traits: ["x", "bigBuild"] }), { name: "", age: 70, int: 3, bg: "castaway", traits: [] });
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
