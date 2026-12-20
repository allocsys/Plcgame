// PUI-3: the thought log. Every answer to a thought is written down:
// taken, put off, refused, pressing, too strained, dropped. The log is a
// saved ring buffer with a clean default for old saves.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STRAIN_REFUSE } from "../../src/rules/mind.ts";
import { cleanParasite, startParasite } from "../../src/rules/parasite.ts";
import { LOG_MAX, cleanThoughtLog, detailOf, pushThought } from "../../src/rules/thought-log.ts";
import type { ThoughtEntry } from "../../src/rules/thought-log.ts";
import { createState } from "../../src/sim/state.ts";
import type { SimState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function hero(state: SimState) {
  const actor = state.actors[0];
  assert.ok(actor);
  return actor;
}

const entry = (n: number): ThoughtEntry => ({ step: n, kind: "go", detail: null, outcome: "taken", text: `t${n}` });

test("a fresh voice has an empty log", () => {
  assert.deepEqual(startParasite().log, []);
  assert.deepEqual(createState(1).parasite.log, []);
});

test("a nudge is logged with what he made of it", () => {
  const state = createState(3);
  const who = hero(state);
  step(state, [{ kind: "nudge", actor: who.id, nudge: "go", x: who.x, y: who.y }]);
  assert.equal(state.parasite.log.length, 1);
  const first = state.parasite.log[0];
  assert.ok(first);
  assert.equal(first.kind, "go");
  assert.ok(first.outcome === "taken" || first.outcome === "later");
  assert.ok(first.text.length > 0);
});

test("a head past the refuse line logs a wall, and hush logs nothing", () => {
  const state = createState(3);
  const who = hero(state);
  step(state, [{ kind: "nudge", actor: who.id, nudge: "hush" }]);
  assert.equal(state.parasite.log.length, 0);
  who.mind.strain = STRAIN_REFUSE;
  step(state, [{ kind: "nudge", actor: who.id, nudge: "go", x: who.x, y: who.y }]);
  assert.equal(state.parasite.log[0]?.outcome, "wall");
});

test("revelations are logged with the skill or stat they named", () => {
  const state = createState(3);
  const who = hero(state);
  step(state, [{ kind: "nudge", actor: who.id, nudge: "insight", skill: "fishing" }]);
  const insight = state.parasite.log[0];
  assert.ok(insight);
  assert.equal(insight.kind, "insight");
  assert.equal(insight.detail, "fishing");
  assert.ok(insight.outcome === "taken" || insight.outcome === "refused");
  step(state, [{ kind: "nudge", actor: who.id, nudge: "gift", stat: "will" }]);
  const gift = state.parasite.log[1];
  assert.ok(gift);
  assert.equal(gift.kind, "gift");
  assert.equal(gift.detail, "will");
});

test("a put-off thought he does not follow is logged as dropped", () => {
  const state = createState(3);
  const who = hero(state);
  who.mind.pending = {
    kind: "go", act: { t: "go", x: who.x, y: who.y }, due: 0, waitIdle: false, until: 1000, follow: 0,
  };
  step(state, []);
  assert.equal(who.mind.pending, null);
  assert.equal(state.parasite.log.at(-1)?.outcome, "dropped");
});

test("the log keeps only the newest entries", () => {
  const log: ThoughtEntry[] = [];
  for (let i = 0; i < LOG_MAX + 5; i++) pushThought(log, entry(i));
  assert.equal(log.length, LOG_MAX);
  assert.equal(log[0]?.text, "t5");
  assert.equal(log.at(-1)?.text, `t${LOG_MAX + 4}`);
});

test("saving and loading keeps the log; junk and old saves clean up", () => {
  const log = [entry(1), { ...entry(2), kind: "make", detail: "rope", outcome: "refused" as const }];
  assert.deepEqual(cleanThoughtLog(JSON.parse(JSON.stringify(log))), log);
  assert.deepEqual(cleanThoughtLog(undefined), []);
  assert.deepEqual(cleanThoughtLog("nope"), []);
  const junk = [null, 5, { step: "x" }, { ...entry(3), outcome: "maybe" }, { ...entry(4), text: "" }, entry(5)];
  assert.deepEqual(cleanThoughtLog(junk), [entry(5)]);
  const old = cleanParasite({ xp: 10 });
  assert.deepEqual(old.log, []);
  assert.deepEqual(cleanParasite({ xp: 10, log }).log, log);
});

test("detailOf names the recipe or item a thought carries", () => {
  assert.equal(detailOf({ t: "make", recipe: "rope" }), "rope");
  assert.equal(detailOf({ t: "use", item: "berries" }), "berries");
  assert.equal(detailOf({ t: "sleep" }), null);
});
