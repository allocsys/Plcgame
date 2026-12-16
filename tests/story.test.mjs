// Story policy: when the AI is called, what a turn marks, and how history and memory are kept.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const Story = require("../engine/story.js");
const Turn = require("../engine/turn.js");

const reply = (summary = "") => ({ plan: { narration: "Waves." }, update: { facts: ["a flare"], summary }, choices: ["fish"] });
const msgs = n => Array.from({ length: n }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "m" + i }));

test("story mode falls back to key moments", () => {
  assert.equal(Story.mode("off"), "off");
  assert.equal(Story.mode("nonsense"), "key");
});

test("an AI call needs a key and a reason", () => {
  const S = Turn.fresh(7);
  assert.equal(Story.wantsCall(S, { ready: true, story: "key", list: [] }), false);
  assert.equal(Story.wantsCall(S, { ready: true, story: "key", list: ["nightfall"] }), true);
  assert.equal(Story.wantsCall(S, { ready: true, story: "always", list: [] }), true);
  assert.equal(Story.wantsCall(S, { ready: false, story: "always", list: ["nightfall"] }), false);
  assert.equal(Story.wantsCall(S, { ready: true, story: "off", list: ["nightfall"] }), false);
  S.h = msgs(20);
  assert.equal(Story.wantsCall(S, { ready: true, story: "key", list: [] }), true);
});

test("remember keeps the exchange, the memory and the choices", () => {
  const S = Turn.fresh(7);
  Story.remember(S, "hello\n[SUMMARIZE]", reply(), false);
  assert.deepEqual(S.h, [{ role: "user", content: "hello" }, { role: "assistant", content: "Waves." }]);
  assert.deepEqual(S.mem.facts, ["a flare"]);
  assert.deepEqual(S.choices, ["fish"]);
});

test("a summary shortens the history; a long history is trimmed anyway", () => {
  const S = Turn.fresh(7);
  S.h = msgs(20);
  Story.remember(S, "u", reply("It rained."), true);
  assert.equal(S.h.length, 8);
  assert.equal(S.mem.summary, "It rained.");
  S.h = msgs(Turn.MAX_HIST);
  Story.remember(S, "u", reply("ignored"), false);
  assert.equal(S.h.length, 40);
});

test("a local action joins the history and drops stale choices", () => {
  const S = Turn.fresh(7);
  S.choices = ["old"];
  Story.noteLocal(S, "fish", []);
  assert.equal(S.h.length, 2);
  assert.deepEqual(S.choices, []);
});

test("mark records what was seen", () => {
  const S = Turn.fresh(7);
  const list = Story.mark(S, { injury: S.g.injury, illness: S.g.illness }, { trail: [], events: [] });
  assert.ok(Array.isArray(list));
  assert.ok(Array.isArray(S.seen) || typeof S.seen == "object");
});
