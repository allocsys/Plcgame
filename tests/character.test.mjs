import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const req = createRequire(import.meta.url);
const C = req("../character.js"), S = req("../survival.js"), T = req("../turn.js");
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
