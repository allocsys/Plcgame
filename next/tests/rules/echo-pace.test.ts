// ECHOES-4 pace: how fast the bank fills (BANK_SHARE 0.1, measured over
// 7 autonomous days: a host banks about 46 foraging xp from ~560 xp, so one
// good week is echo level 2). Early deaths bank little; a long line of
// hosts reaches the top slowly (level 5 needs about eight).
import assert from "node:assert/strict";
import { test } from "node:test";
import { BANK_CAP, bankGain, echoLevel } from "../../src/rules/echo-bank.ts";

function bankAfter(hostXp: number[]): number {
  let bank = 0;
  // The sim banks once a game hour, so a host's xp arrives in small lumps.
  for (const xp of hostXp) {
    for (let done = 0; done < xp; done += 5) bank += bankGain(bank, Math.min(5, xp - done));
  }
  return bank;
}

test("pace: a host that dies early banks next to nothing", () => {
  assert.equal(echoLevel(bankAfter([50])), 0); // a day or so of work
  assert.ok(bankAfter([50]) < 10);
});

test("pace: one good week of a skill is a steady echo, not more", () => {
  assert.equal(echoLevel(bankAfter([560])), 2);
});

test("pace: the top level takes about eight good hosts", () => {
  assert.equal(echoLevel(bankAfter([560, 560])), 3);
  assert.equal(echoLevel(bankAfter([560, 560, 560])), 4);
  assert.ok(echoLevel(bankAfter(Array.from({ length: 6 }, () => 560))) <= 4, "six hosts: still not the top");
  assert.equal(echoLevel(bankAfter(Array.from({ length: 12 }, () => 560))), 5);
  assert.ok(bankAfter(Array.from({ length: 50 }, () => 560)) <= BANK_CAP);
});
