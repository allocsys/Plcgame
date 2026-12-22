import assert from "node:assert/strict";
import { test } from "node:test";
import { STAGE_AT } from "../../src/rules/mind.ts";
import { createState, heroOf } from "../../src/sim/state.ts";
import { cueMark, cuesSince } from "../../src/ui/cue-model.ts";
import { createCues } from "../../src/ui/hud-cues.ts";
import type { PulseTone } from "../../src/ui/hud-tabs.ts";

function hero(state: ReturnType<typeof createState>) {
  const found = heroOf(state);
  assert.ok(found);
  return found;
}

test("cues: nothing changed, nothing owed", () => {
  const state = createState(1);
  assert.deepEqual(cuesSince(cueMark(state), state), []);
});

test("cues: an answered thought pulses with its tone", () => {
  const state = createState(1);
  const mark = cueMark(state);
  state.parasite.log.push({ step: 5, kind: "go", detail: null, outcome: "refused", text: "No." });
  assert.deepEqual(cuesSince(mark, state), [{ kind: "thought", tone: "bad", line: "He turns it down." }]);
  const next = cueMark(state);
  state.parasite.log.push({ step: 9, kind: "make", detail: "rope", outcome: "taken", text: "Yes." });
  hero(state).mind.strain += 5;
  hero(state).mind.suspicion += 1;
  assert.deepEqual(cuesSince(next, state), [{
    kind: "thought", tone: "good", line: "He takes the thought: it strains his head and he grows warier.",
  }]);
});

test("cues: a level-up gets a line", () => {
  const state = createState(1);
  const mark = cueMark(state);
  state.parasite.level += 1;
  const cues = cuesSince(mark, state);
  assert.equal(cues.length, 1);
  assert.equal(cues[0]?.kind, "level");
});

test("cues: only a rise in wariness cues, and a line only near discovery", () => {
  const state = createState(1);
  const h = hero(state);
  const calm = cueMark(state);
  h.mind.suspicion = STAGE_AT[0];
  assert.deepEqual(cuesSince(calm, state), [{ kind: "eye", line: null }]);
  const uneasy = cueMark(state);
  h.mind.suspicion = STAGE_AT[1];
  const near = cuesSince(uneasy, state);
  assert.equal(near[0]?.kind, "eye");
  assert.ok((near[0] as { line: string | null }).line);
  const wary = cueMark(state);
  h.mind.suspicion = 0;
  assert.deepEqual(cuesSince(wary, state), []);
  h.mind.suspicion = STAGE_AT[2]; // he knows: the discovery panel speaks, no cue
  assert.deepEqual(cuesSince({ ...wary, stage: 3 }, state), []);
});

test("cue driver: the first look is a baseline, later looks fire", () => {
  const state = createState(1);
  state.parasite.log.push({ step: 1, kind: "go", detail: null, outcome: "taken", text: "ok" });
  const tabs: PulseTone[] = [];
  const lines: string[] = [];
  let eyes = 0;
  const cues = createCues({ tab: (t) => tabs.push(t), eye: () => { eyes += 1; }, say: (l) => lines.push(l) });
  cues.update(state);
  assert.equal(tabs.length + eyes + lines.length, 0);
  cues.update(state);
  assert.equal(tabs.length + eyes + lines.length, 0);
  state.parasite.log.push({ step: 2, kind: "go", detail: null, outcome: "later", text: "later" });
  state.parasite.level += 1;
  hero(state).mind.suspicion = STAGE_AT[1];
  cues.update(state);
  assert.deepEqual(tabs, ["plain", "level"]);
  assert.equal(eyes, 1);
  assert.equal(lines.length, 3); // the thought's result, the level, the eye
  cues.update(state);
  assert.equal(tabs.length, 2);
});
