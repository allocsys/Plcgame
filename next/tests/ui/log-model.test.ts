import assert from "node:assert/strict";
import { test } from "node:test";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import { createState } from "../../src/sim/state.ts";
import { OUTCOME_WORDS, logKey, logModel, thoughtLabel } from "../../src/ui/log-model.ts";

test("log model: an empty log says so and has no summary", () => {
  const model = logModel(createState(1));
  assert.equal(model.rows.length, 0);
  assert.equal(model.summary, "");
  assert.ok(model.empty.length > 0);
});

test("log model: rows run newest first with the day, label and his words", () => {
  const state = createState(1);
  state.parasite.log.push(
    { step: 10, kind: "make", detail: "stone_axe", outcome: "taken", text: "Maybe I should make something." },
    { step: STEPS_PER_DAY * 2 + 5, kind: "go", detail: null, outcome: "refused", text: "No... not now." },
  );
  const model = logModel(state);
  assert.equal(model.rows.length, 2);
  assert.deepEqual(model.rows[0], {
    day: "Day 3", label: "Head somewhere", outcome: "Refused", tone: "bad", text: "No... not now.",
  });
  assert.equal(model.rows[1]?.day, "Day 1");
  assert.equal(model.rows[1]?.label, "Make stone axe");
  assert.equal(model.rows[1]?.tone, "good");
  assert.equal(model.summary, "He took 1 of the last 2.");
});

test("log model: labels name what the thought carried", () => {
  assert.equal(thoughtLabel("use", "berries"), "Use berries");
  assert.equal(thoughtLabel("insight", "fishing"), "Insight: fishing");
  assert.equal(thoughtLabel("gift", "will"), "Gift: will");
  assert.equal(thoughtLabel("hunch", null), "A hunch");
  assert.equal(thoughtLabel("sleep", null), "Rest");
  assert.equal(thoughtLabel("odd_kind", null), "odd kind");
});

test("log model: the key moves when a thought is added, even with a full log", () => {
  const state = createState(1);
  const empty = logKey(state);
  for (let i = 0; i < 30; i++) {
    state.parasite.log.push({ step: i, kind: "go", detail: null, outcome: "taken", text: "x" });
  }
  const full = logKey(state);
  assert.notEqual(full, empty);
  state.parasite.log.shift();
  state.parasite.log.push({ step: 99, kind: "go", detail: null, outcome: "refused", text: "y" });
  assert.notEqual(logKey(state), full);
});

test("log model: every outcome has words", () => {
  for (const outcome of ["taken", "later", "refused", "pressing", "wall", "dropped"] as const) {
    assert.ok(OUTCOME_WORDS[outcome].label.length > 0);
  }
});
