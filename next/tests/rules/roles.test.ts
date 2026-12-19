// Companion roles (FLOW-2): fit from skills, background and traits.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ROLES, roleBias, roleExplain, roleOf, roleScores, refusesBuild,
} from "../../src/rules/roles.ts";

const base = { levels: {}, background: "castaway", traits: [] as string[], seed: 0 };

test("roles: the strongest skill names the role", () => {
  assert.equal(roleOf({ ...base, levels: { fishing: 3 } }), "fisher");
  assert.equal(roleOf({ ...base, levels: { hunting: 3, sneaking: 1 } }), "hunter");
  assert.equal(roleOf({ ...base, levels: { building: 2, crafting: 2 } }), "builder");
  assert.equal(roleOf({ ...base, levels: { medicine: 2 } }), "medic");
  assert.equal(roleOf({ ...base, levels: { firemaking: 3 } }), "tender");
});

test("roles: a background tips an otherwise level field", () => {
  assert.equal(roleOf({ ...base, background: "fisher" }), "fisher");
  assert.equal(roleOf({ ...base, background: "medic" }), "medic");
  assert.equal(roleOf({ ...base, background: "hunter" }), "hunter");
});

test("roles: equals split by seed, and the answer is stable", () => {
  const seen = new Set(Array.from({ length: ROLES.length }, (_, seed) => roleOf({ ...base, seed })));
  assert.equal(seen.size, ROLES.length, "zero-skill people spread over every role");
  assert.equal(roleOf({ ...base, seed: 5 }), roleOf({ ...base, seed: 5 }));
  assert.deepEqual(roleScores(base), roleScores(base));
});

test("roles: own acts gain, other roles' acts lose, unlisted acts are neutral", () => {
  assert.equal(roleBias("fisher", "fish", []), 10);
  assert.equal(roleBias("builder", "fish", []), -6);
  assert.equal(roleBias("fisher", "wait", []), 0);
  assert.equal(roleBias("fisher", "hunt", ["stubborn"]), -14, "stubborn out of trade");
  assert.equal(roleBias("fisher", "fish", ["stubborn"]), 10, "in trade is untouched");
  assert.equal(roleBias("builder", "hunt", ["reckless"]), 0, "reckless hunts: -6 + 6");
});

test("roles: only stubborn or proud non-builders refuse to build", () => {
  assert.equal(refusesBuild("fisher", "shelter", ["stubborn"]), true);
  assert.equal(refusesBuild("fisher", "rack", ["proud"]), true);
  assert.equal(refusesBuild("builder", "shelter", ["stubborn"]), false);
  assert.equal(refusesBuild("fisher", "shelter", ["loyal"]), false);
  assert.equal(refusesBuild("fisher", "chop", ["stubborn"]), false, "wood is not a build");
});

test("roles: the explanation names the role and the traits", () => {
  const text = roleExplain("fisher", ["stubborn", "loyal"]);
  assert.match(text, /^Fisher:/);
  assert.match(text, /trade/);
  assert.match(text, /lends a hand/);
  assert.doesNotMatch(roleExplain("scout", []), /Also/);
});
