// Colony model: cards (host first, glyph, mood), inspector pin
// verbs (host included, C-3), thing pin assignee nearest colonist.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createState } from "../../src/sim/state.ts";
import type { ActorState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import {
  COLONY_CAP, inspectorFor, personCards, personInspector, statusGlyph,
  thingInspector,
} from "../../src/ui/colony-model.ts";

function setup() {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  step(state, [{ kind: "recruit", actor: hero.id, candidate: 0 }]);
  return { state, hero, crew: state.actors.slice(1) };
}

test("cards: host first with star data, colour, glyph, mood chip", () => {
  const { state, hero, crew } = setup();
  const cards = personCards(state);
  assert.equal(cards.length, 2);
  assert.equal(cards[0]?.id, hero.id);
  assert.equal(cards[0]?.host, true);
  assert.match(cards[0]?.colour ?? "", /^#/);
  assert.ok(cards[0]?.glyph);
  assert.ok(cards[0]?.mood);
  assert.equal(cards[1]?.id, crew[0]?.id);
  assert.ok(cards.length <= COLONY_CAP);
});

test("glyph: warning beats sleeping beats working beats idle", () => {
  const { crew } = setup();
  const a = crew[0] as ActorState;
  a.task = null; a.action = null; a.order = null; a.asleep = false;
  assert.equal(statusGlyph(a), "○");
  a.asleep = true;
  assert.equal(statusGlyph(a), "☾");
  a.needs.hunger = 1;
  assert.equal(statusGlyph(a), "!");
});

test("person inspector: pin verbs for companion and host alike", () => {
  const { state, hero, crew } = setup();
  const companion = personInspector(state, crew[0]?.id as number);
  assert.ok(companion?.verbs.some((v) => v.route === "pin" && v.action === "chop"));
  assert.equal(companion?.gap, null);
  const host = personInspector(state, hero.id);
  assert.match(host?.title ?? "", /★ host/);
  assert.ok(host?.verbs.some((v) => v.route === "pin" && v.action === "chop"),
    "host included: sim pulls pinned rows for the host");
  assert.equal(host?.gap, null);
});

test("thing inspector: pin verbs target the thing, assignee nearest colonist", () => {
  const { state, crew } = setup();
  const tree = state.entities.find((e) => e.kind === "tree");
  assert.ok(tree);
  const inspector = thingInspector(state, tree.id);
  assert.ok(inspector?.verbs.some(
    (v) => v.route === "pin" && v.action === "chop" && v.target === tree.id));
  assert.match(inspector?.subtitle ?? "", /nearest hand/);
  assert.equal(inspector?.gap, null);
});

test("thing inspector alone: host is the assignee, pins still offered", () => {
  const state = createState(7);
  const tree = state.entities.find((e) => e.kind === "tree");
  assert.ok(tree);
  const inspector = inspectorFor(state, { kind: "thing", id: tree.id });
  assert.ok(inspector?.verbs.some((v) => v.route === "pin" && v.action === "chop"));
  assert.match(inspector?.subtitle ?? "", new RegExp(state.actors[0]?.name ?? ""));
});

test("compact person: 4 need chips, carry/queue/stance pills, icon verbs", () => {
  const { state, crew } = setup();
  const a = crew[0] as ActorState;
  a.needs.hunger = 5; a.inv.wood = 3;
  a.queue = [{ kind: "rest" }];
  const inspector = personInspector(state, a.id);
  assert.equal(inspector?.chips.length, 4);
  assert.ok(inspector?.chips.every((c) => c.icon && c.value >= 0));
  assert.equal(inspector?.chips[0]?.low, true);
  assert.ok(inspector?.pills.some((p) => p.includes("Wood ×3")));
  assert.ok(inspector?.pills.some((p) => p.includes("rest")));
  assert.ok(inspector?.pills.some((p) => p.startsWith("stance ")));
  assert.ok(inspector?.verbs.every((v) => v.icon && !v.label.startsWith("Pin")));
  const clear = inspector?.verbs.findIndex((v) => v.id === "clear") ?? -1;
  assert.ok(clear > 0, "clear queue rides the verb row after pins");
  assert.equal(inspector?.verbs[clear]?.label, "Clear queue");
});

test("compact thing: pills + nearest-hand subtitle, short icon verbs", () => {
  const { state } = setup();
  const chest = state.entities.find((e) => e.kind === "chest") ??
    state.entities.find((e) => e.kind === "tree");
  assert.ok(chest);
  const inspector = thingInspector(state, chest.id);
  assert.match(inspector?.subtitle ?? "", /nearest hand/);
  assert.ok(inspector?.verbs.every((v) => v.icon && !v.label.startsWith("Pin")));
  assert.ok((inspector?.verbs[0]?.label.length ?? 99) <= 14);
});
