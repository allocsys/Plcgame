import assert from "node:assert/strict";
import { test } from "node:test";
import { BOAR_CHARGE, boarChargeOdds } from "../../src/rules/animals.ts";

test("a bare-handed novice faces the full boar charge odds", () => {
  assert.equal(boarChargeOdds({ spear: false, fightingLevel: 0 }), BOAR_CHARGE.wound);
});

test("a spear and fighting skill each cut the charge odds", () => {
  const bare = boarChargeOdds({ spear: false, fightingLevel: 2 });
  const speared = boarChargeOdds({ spear: true, fightingLevel: 2 });
  assert.ok(speared < bare);
  assert.ok(bare < boarChargeOdds({ spear: false, fightingLevel: 0 }));
});

test("the charge odds stay between the floor and the cap", () => {
  assert.equal(boarChargeOdds({ spear: true, fightingLevel: 20 }), BOAR_CHARGE.floor);
  assert.ok(boarChargeOdds({ spear: false, fightingLevel: -50 }) <= BOAR_CHARGE.cap);
});
