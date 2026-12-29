// CRAFT-UNKNOWN-2: the voice learns by watching the host, and only the
// voice's own inspiring is gated.
import assert from "node:assert/strict";
import { test } from "node:test";
import { knowing } from "../../src/rules/lore.ts";
import { cleanParasite } from "../../src/rules/parasite.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { updateLore } from "../../src/sim/lore.ts";
import { applyNudge } from "../../src/sim/nudge.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { startColony } from "../../src/sim/colony.ts";
import { createState } from "../../src/sim/state.ts";

function setup(): { state: SimState; host: ActorState } {
  const state = createState(7);
  return { state, host: state.actors[0] as ActorState };
}
const gained = (host: ActorState, item: string): SimEvent =>
  ({ type: "itemGained", actor: host.id, item, count: 1 }) as SimEvent;
const done = (host: ActorState, action: string, item?: string): SimEvent =>
  ({ type: "actionCompleted", actor: host.id, action, target: null, ...(item ? { item } : {}) }) as SimEvent;

test("lore: an item he gains is a sighting, once per step", () => {
  const { state, host } = setup();
  updateLore(state, [gained(host, "wood"), gained(host, "wood")]);
  assert.equal(state.parasite.lore.wood, 1);
});

test("lore: a made tool counts through the item on the completed action", () => {
  const { state, host } = setup();
  updateLore(state, [done(host, "make", "axe")]);
  assert.equal(state.parasite.lore.axe, 1);
});

test("lore: a failed act teaches nothing", () => {
  const { state, host } = setup();
  const failed = { type: "actionFailed", actor: host.id, action: "make", target: null, reason: "x" } as SimEvent;
  updateLore(state, [done(host, "make", "axe"), failed]);
  assert.equal(state.parasite.lore.axe, undefined);
});

test("lore: a finished build counts double and shows the hammer", () => {
  const { state, host } = setup();
  host.tools = { hammer: 10 };
  updateLore(state, [done(host, "shelter")]);
  assert.equal(state.parasite.lore.shelter, 2);
  assert.equal(state.parasite.lore.hammer, 1);
});

test("lore: camp work counts as itself and shows its building", () => {
  const { state, host } = setup();
  updateLore(state, [done(host, "stash")]);
  assert.equal(state.parasite.lore.stash, 1);
  assert.equal(state.parasite.lore.storage, 1);
});

test("lore: only the host is watched, and not while adrift", () => {
  const { state, host } = setup();
  const mate = state.actors.find((a) => a.id !== host.id);
  if (mate) updateLore(state, [gained(mate, "wood")]);
  assert.equal(state.parasite.lore.wood, undefined);
  state.parasite.adrift = { sinceStep: 1 };
  updateLore(state, [gained(host, "wood")]);
  assert.equal(state.parasite.lore.wood, undefined);
});

test("lore: the voice says so once when a thing becomes known", () => {
  const { state, host } = setup();
  const notes: string[] = [];
  for (let i = 0; i < 4; i++) {
    const events = [gained(host, "wood")];
    updateLore(state, events);
    notes.push(...events.filter((e) => e.type === "note").map((e) => (e as { text: string }).text));
  }
  assert.deepEqual(notes, ["The voice begins to understand the wood."]);
  assert.equal(knowing(state.parasite.lore, "wood", 1), "known");
});

test("gate: in a real game a make thought for an unknown thing is refused", () => {
  const { state, host } = setup();
  startColony(state);
  host.inv = { wood: 5 };
  const nudge = { kind: "nudge", actor: host.id, nudge: "make", recipe: "spear" } as Parameters<typeof applyNudge>[2];
  host.mind.known.push("spear");
  const why = applyNudge(state, host, nudge, []);
  assert.match(String(why), /does not know/);
  state.parasite.lore.spear = 5;
  assert.equal(applyNudge(state, host, nudge, []), null, "once it is known");
});

test("gate: an unbegun sim is never gated, nor a drink", () => {
  const { state, host } = setup();
  host.inv = { wood: 5 };
  const nudge = { kind: "nudge", actor: host.id, nudge: "make", recipe: "spear" } as Parameters<typeof applyNudge>[2];
  assert.equal(applyNudge(state, host, nudge, []), null, "unbegun");
  const drink = { kind: "nudge", actor: host.id, nudge: "use", item: "water" } as Parameters<typeof applyNudge>[2];
  assert.doesNotMatch(String(applyNudge(state, host, drink, [])), /does not know/);
});

test("save: old saves load with nothing known, and lore survives a clean", () => {
  assert.deepEqual(cleanParasite({}).lore, {});
  const { state } = setup();
  state.parasite.lore = { wood: 2, rope: 0 };
  assert.deepEqual(cleanParasite(JSON.parse(JSON.stringify(state.parasite))).lore, { wood: 2, rope: 0 });
});
