// The dormant voice (plan.md 15, RESCUE-3): numbers and the save clean-up.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DORMANT_SLEEP_STEPS, STRANGER_MIN_STEPS, STRANGER_SPREAD_STEPS, cleanDormant, sleepOver, strangerStep,
} from "../../src/rules/dormant.ts";
import { cleanParasite, startParasite } from "../../src/rules/parasite.ts";

test("a stranger comes between 1 and 3 days after the sleep, from one roll", () => {
  const first = strangerStep(100, 0);
  const last = strangerStep(100, 1);
  assert.equal(first, 100 + DORMANT_SLEEP_STEPS + STRANGER_MIN_STEPS);
  assert.ok(last < 100 + DORMANT_SLEEP_STEPS + STRANGER_MIN_STEPS + STRANGER_SPREAD_STEPS);
  assert.ok(strangerStep(100, 0.5) > first && strangerStep(100, 0.5) < last);
  assert.equal(strangerStep(100, -3), first, "junk rolls clamp");
});

test("nobody can wake it before its sleep is over", () => {
  assert.equal(sleepOver(50, 50 + DORMANT_SLEEP_STEPS - 1), false);
  assert.equal(sleepOver(50, 50 + DORMANT_SLEEP_STEPS), true);
});

test("cleanDormant keeps a good value and drops junk", () => {
  assert.deepEqual(cleanDormant({ strangerAt: 12.7 }), { strangerAt: 12 });
  for (const junk of [null, 5, "x", [], {}, { strangerAt: -1 }, { strangerAt: "7" }, { strangerAt: NaN }]) {
    assert.equal(cleanDormant(junk), null);
  }
});

test("a dormant voice survives the save clean-up; a plain adrift one gains nothing", () => {
  const parasite = { ...startParasite(), adrift: { sinceStep: 40, dormant: { strangerAt: 900 } } };
  assert.deepEqual(cleanParasite(JSON.parse(JSON.stringify(parasite))).adrift,
    { sinceStep: 40, dormant: { strangerAt: 900 } });
  const plain = { ...startParasite(), adrift: { sinceStep: 40 } };
  assert.deepEqual(cleanParasite(JSON.parse(JSON.stringify(plain))).adrift, { sinceStep: 40 });
  const junk = { ...startParasite(), adrift: { sinceStep: 40, dormant: { strangerAt: "x" } } };
  assert.deepEqual(cleanParasite(junk).adrift, { sinceStep: 40 }, "junk dormant is plain adrift");
});
