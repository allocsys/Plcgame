// End-screen wording when the voice fades (plan.md 8a, P7b-3b-iii).
import assert from "node:assert/strict";
import { test } from "node:test";
import { ADRIFT_CAUSE } from "../../src/rules/adrift.ts";
import { endingText } from "../../src/rules/escape.ts";
import type { EndingState } from "../../src/rules/escape.ts";

const base: EndingState = {
  via: "death", day: 3, cause: ADRIFT_CAUSE, boarded: [], left: [],
  deserted: [], died: [{ name: "Ana", cause: "died of thirst" }], dog: false,
};

test("the voice fading has its own title and line", () => {
  const text = endingText(base);
  assert.equal(text.title, "The voice fades");
  assert.match(text.lines[0] ?? "", /^Day 3: .*voice/);
  assert.ok(text.lines.includes("Ana died of thirst."));
});

test("any other death keeps the island wording", () => {
  const text = endingText({ ...base, cause: "starved" });
  assert.equal(text.title, "The island keeps you");
  assert.equal(text.lines[0], "Day 3: starved.");
});
