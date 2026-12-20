// Versioned save/load (S2-T7, plan.md 6.9): round-trip hash equality,
// unknown/newer/corrupt saves refused with a reason, size sane.
import { createIslandState } from "../helpers/island-state.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { hashState } from "../../src/sim/hash.ts";
import { SAVE_VERSION, parseSave, serializeSave } from "../../src/sim/save.ts";

import { step } from "../../src/sim/step.ts";

function playedState() {
  const state = createIslandState(1234);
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

test("damaged saves never throw: refused with a reason or cleaned and stepping", () => {
  const envelope = () => JSON.parse(serializeSave(playedState()));
  // Core damage is refused, with a reason naming the problem.
  const refused: [string, (e: ReturnType<typeof envelope>) => void, RegExp][] = [
    ["fractional step", (e) => { e.state.step = 1.5; }, /step/],
    ["negative step", (e) => { e.state.step = -5; }, /step/],
    ["tile row too short", (e) => { e.state.world.tiles[0] = "G"; }, /width/],
    ["start malformed", (e) => { e.state.world.start = "home"; }, /start/],
    ["player slot junk", (e) => { e.state.players = [null]; }, /player/],
    ["pack count junk", (e) => { e.state.actors[0].inv = { wood: "x" }; }, /pack/],
    ["pack count negative", (e) => { e.state.actors[0].inv = { wood: -3 }; }, /pack/],
    ["stack junk", (e) => { e.state.actors[0].stacks = [null]; }, /stack/],
    ["water junk", (e) => { e.state.actors[0].water = { clean: "x", dirty: 0, risk: 0 }; }, /water/],
    ["entity position junk", (e) => { e.state.entities[0].x = "a"; }, /entity/],
    ["state version newer", (e) => { e.state.version = 99; }, /not supported/],
  ];
  for (const [name, damage, reason] of refused) {
    const e = envelope();
    damage(e);
    const result = parseSave(JSON.stringify(e));
    assert.equal(result.ok, false, name);
    if (!result.ok) assert.match(result.reason, reason, name);
  }
  // Optional-field junk is cleaned to defaults and the game
  // steps on -- it must never crash boot or the first steps.
  const cleaned: [string, (e: ReturnType<typeof envelope>) => void][] = [
    ["newcomer junk", (e) => { e.state.newcomer = "bob"; }],
    ["dog junk", (e) => { e.state.dog = "rex"; }],
    ["predators junk", (e) => { e.state.predators = 5; }],
    ["crisis junk", (e) => { e.state.crisis = "mutiny"; }],
    ["worn junk", (e) => { e.state.actors[0].worn = "coat"; }],
    ["gear wear junk", (e) => { e.state.actors[0].gearWear = [1, 2]; }],
    ["order junk", (e) => { e.state.actors[0].order = "chop"; }],
    ["action junk", (e) => { e.state.actors[0].action = { actionId: 42 }; }],
    ["path junk", (e) => { e.state.actors[0].path = [null, { x: "a" }]; }],
    ["stats junk", (e) => { e.state.actors[0].stats = 7; }],
    ["traits junk", (e) => { e.state.actors[0].traits = [1, "brave", null]; }],
    ["queue junk", (e) => { e.state.actors[0].queue = [null, "chop"]; }],
    ["stocks junk", (e) => { e.state.entities[0].stocks = { chop: "full" }; }],
    ["director junk", (e) => { e.state.director = { journal: [null, 42], beats: [null] }; }],
    ["escape junk", (e) => { e.state.escape = "x"; }],
  ];
  for (const [name, damage] of cleaned) {
    const e = envelope();
    damage(e);
    const result = parseSave(JSON.stringify(e));
    assert.ok(result.ok, name);
    if (result.ok) {
      for (let n = 0; n < 800; n++) step(result.state, []);
    }
  }
  // The stored text itself is never mutated by a refused load.
  const newer = JSON.stringify({ ...envelope(), version: SAVE_VERSION + 2 });
  assert.equal(parseSave(newer).ok, false);
  assert.equal(newer, JSON.stringify({ ...envelope(), version: SAVE_VERSION + 2 }));
});
