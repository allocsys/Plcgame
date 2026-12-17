// Versioned save/load (S2-T7, plan.md 6.9): round-trip hash equality,
// unknown/newer/corrupt saves refused with a reason, size sane.
import assert from "node:assert/strict";
import { test } from "node:test";
import { hashState } from "../../src/sim/hash.ts";
import { SAVE_VERSION, parseSave, serializeSave } from "../../src/sim/save.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function playedState() {
  const state = createState(1234);
  const hero = state.actors[0];
  assert.ok(hero);
  hero.inv.wood = 5;
  hero.inv.berries = 2;
  step(state, [{ kind: "sleep", actor: hero.id }]);
  for (let n = 0; n < 500; n++) step(state, []);
  return state;
}

test("save round-trips to an identical state hash and keeps playing", () => {
  const state = playedState();
  const text = serializeSave(state);
  const loaded = parseSave(text);
  assert.ok(loaded.ok);
  assert.equal(hashState(loaded.state), hashState(state));
  // Both continue identically (the save is a replay start point).
  for (let n = 0; n < 300; n++) {
    step(state, []);
    step(loaded.state, []);
  }
  assert.equal(hashState(loaded.state), hashState(state));
});

test("save size is sane for localStorage", () => {
  const text = serializeSave(playedState());
  assert.ok(text.length < 200_000, `save is ${text.length} bytes`);
});

test("newer, unknown and corrupt saves fail safely with a reason", () => {
  const envelope = JSON.parse(serializeSave(playedState())) as Record<string, unknown>;
  const newer = parseSave(JSON.stringify({ ...envelope, version: SAVE_VERSION + 1 }));
  assert.equal(newer.ok, false);
  if (!newer.ok) assert.match(newer.reason, /newer version/);

  const unknown = parseSave(JSON.stringify({ ...envelope, version: 0 }));
  assert.equal(unknown.ok, false);

  for (const junk of ["", "not json", "42", "{}", '{"version":1}', '{"version":1,"seed":1,"state":{}}']) {
    const result = parseSave(junk);
    assert.equal(result.ok, false, junk);
    if (!result.ok) assert.ok(result.reason.length > 0);
  }

  const mismatched = parseSave(JSON.stringify({ ...envelope, seed: 999 }));
  assert.equal(mismatched.ok, false);

  const truncated = serializeSave(playedState()).slice(0, 200);
  assert.equal(parseSave(truncated).ok, false);
});
