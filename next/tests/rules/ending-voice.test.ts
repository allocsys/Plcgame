// End screen: what the voice made of the run (plan.md 8a, P7b-4d).
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanEnding, endingText } from "../../src/rules/escape.ts";
import type { EndingState } from "../../src/rules/escape.ts";

const base: EndingState = {
  via: "raft", day: 5, cause: "rescued", boarded: ["Ana"], left: [],
  deserted: [], died: [], dog: false,
};

test("the summary line gives level, hosts and days", () => {
  const text = endingText({ ...base, voice: { level: 4, hosts: 3 } });
  assert.equal(text.lines.at(-1), "The voice ended at level 4, having worn 3 hosts in 5 days.");
});

test("one host and one day read in the singular", () => {
  const text = endingText({ ...base, day: 1, voice: { level: 1, hosts: 1 } });
  assert.equal(text.lines.at(-1), "The voice ended at level 1, having worn 1 host in 1 day.");
});

test("the voice line comes after who died", () => {
  const text = endingText({
    ...base, died: [{ name: "Bo", cause: "drowned" }], voice: { level: 2, hosts: 2 },
  });
  const died = text.lines.indexOf("Bo drowned.");
  assert.ok(died >= 0);
  assert.equal(text.lines.length - 1, text.lines.findIndex((l) => l.startsWith("The voice ended")));
  assert.ok(died < text.lines.length - 1);
});

test("an ending without a voice summary keeps its old text", () => {
  const text = endingText(base);
  assert.ok(!text.lines.some((l) => l.startsWith("The voice ended")));
});

test("cleanEnding keeps a valid summary and drops junk", () => {
  const good = cleanEnding({ ...base, voice: { level: 7, hosts: 2 } });
  assert.deepEqual(good?.voice, { level: 7, hosts: 2 });
  for (const junk of [null, 5, {}, { level: 0, hosts: 1 }, { level: 2.5, hosts: 1 }, { level: "3", hosts: 1 }]) {
    const cleaned = cleanEnding({ ...base, voice: junk });
    assert.equal(cleaned?.voice, undefined);
    assert.equal("voice" in (cleaned ?? {}), false);
  }
  assert.equal(cleanEnding({ ...base, voice: { level: 500, hosts: 1 } })?.voice?.level, 99);
});

test("an older save's signal or flash ending reads as the raft ending", () => {
  assert.equal(cleanEnding({ ...base, via: "signal" })?.via, "raft");
  assert.equal(cleanEnding({ ...base, via: "flash" })?.via, "raft");
  assert.equal(cleanEnding({ ...base, via: "death" })?.via, "death");
});
