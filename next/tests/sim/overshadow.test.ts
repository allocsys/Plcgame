// Overshadow (P7e-2, plan.md 8c): the voice takes a carrier (or a
// Partner host) for a few seconds and gives him a plain order, no accept
// or resist. It costs focus, adds suspicion, has a cooldown, and when it
// lets go he remembers a blackout gap and pays strain.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FOCUS_CAP_BASE } from "../../src/rules/focus.ts";
import {
  OVERSHADOW_COOLDOWN_STEPS, OVERSHADOW_FOCUS, OVERSHADOW_STEPS,
  overshadowOrder, overshadowRefusal,
} from "../../src/rules/overshadow.ts";
import { cleanParasite } from "../../src/rules/parasite.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { hashState } from "../../src/sim/hash.ts";
import { holding } from "../../src/sim/overshadow.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function party(seed: number): { state: SimState; hero: ActorState; crew: [ActorState, ActorState] } {
  const state = createState(seed);
  const hero = state.actors[0] as ActorState;
  step(state, [
    { kind: "recruit", actor: hero.id, candidate: 0 },
    { kind: "recruit", actor: hero.id, candidate: 1 },
  ]);
  const crew = state.actors.slice(1) as [ActorState, ActorState];
  assert.equal(crew.length, 2);
  for (const mate of crew) {
    mate.x = hero.x + 1;
    mate.y = hero.y;
    mate.rel.bond = 80;
    mate.needs.hunger = 100;
    mate.needs.thirst = 100;
    mate.needs.warmth = 100;
    mate.needs.energy = 100;
  }
  return { state, hero, crew };
}
const makeCarrier = (mate: ActorState): void => {
  mate.mind.infection.stage = "carrier";
  mate.mind.infection.sinceStep = 0;
};
const rejected = (events: SimEvent[]): string | null => {
  const found = events.find((e) => e.type === "commandRejected");
  return found && found.type === "commandRejected" ? found.reason : null;
};
const APPLIED = new Set(["orderSet", "pathFailed", "arrived"]);
const take = (mate: ActorState, dx = 2) =>
  ({ kind: "overshadow", actor: mate.id, order: { kind: "moveTo", actor: mate.id, x: mate.x + dx, y: mate.y } }) as const;

test("rules: who, when and how often", () => {
  const ok = { carrier: true, hero: false, partner: false, focus: OVERSHADOW_FOCUS, sinceLast: null, holding: false };
  assert.equal(overshadowRefusal(ok), null);
  assert.ok(overshadowRefusal({ ...ok, carrier: false }), "only a carrier");
  assert.ok(overshadowRefusal({ ...ok, carrier: false, hero: true }), "the host only on the Partner path");
  assert.equal(overshadowRefusal({ ...ok, carrier: false, hero: true, partner: true }), null);
  assert.ok(overshadowRefusal({ ...ok, focus: OVERSHADOW_FOCUS - 1 }));
  assert.ok(overshadowRefusal({ ...ok, focus: Number.NaN }));
  assert.ok(overshadowRefusal({ ...ok, sinceLast: OVERSHADOW_COOLDOWN_STEPS - 1 }));
  assert.equal(overshadowRefusal({ ...ok, sinceLast: OVERSHADOW_COOLDOWN_STEPS }), null);
  assert.equal(overshadowRefusal({ ...ok, focus: 0, sinceLast: 0, holding: true }), null, "follow-ups are free");
  assert.equal(overshadowOrder("moveTo"), true);
  assert.equal(overshadowOrder("nudge"), false);
  assert.equal(overshadowOrder("constructor"), false);
  assert.ok(OVERSHADOW_FOCUS <= FOCUS_CAP_BASE, "affordable from a full pool");
});

test("taking a carrier pays focus, adds suspicion and runs his order", () => {
  const { state, crew } = party(51);
  const [mate] = crew;
  makeCarrier(mate);
  const before = mate.mind.suspicion;
  const events = step(state, [take(mate)]);
  assert.equal(rejected(events), null);
  assert.ok(events.some((e) => APPLIED.has(e.type) && "actor" in e && e.actor === mate.id), "the order went ahead");
  assert.equal(state.parasite.focus, FOCUS_CAP_BASE - OVERSHADOW_FOCUS);
  assert.equal(state.parasite.lastOvershadow, state.step - 1);
  assert.equal(holding(state, mate.id), true);
  assert.ok(mate.mind.suspicion > before, "he is rattled");
  assert.ok(events.some((e) => e.type === "note" && e.actor === mate.id && /puppet/.test(e.text)));
});

test("refused for a plain man, a bad order or someone else's order; nothing is spent", () => {
  const { state, crew } = party(52);
  const [plain, mate] = crew;
  makeCarrier(mate);
  assert.match(rejected(step(state, [take(plain)])) ?? "", /only a carrier/);
  assert.match(rejected(step(state, [{ kind: "overshadow", actor: mate.id, order: { kind: "nudge", actor: mate.id } } as never])) ?? "", /plain order/);
  assert.match(rejected(step(state, [{ kind: "overshadow", actor: mate.id, order: { kind: "moveTo", actor: plain.id, x: 1, y: 1 } }])) ?? "", /plain order/);
  assert.match(rejected(step(state, [{ kind: "overshadow", actor: 999999, order: { kind: "stop", actor: 999999 } }])) ?? "", /nobody/);
  assert.equal(state.parasite.focus, FOCUS_CAP_BASE, "nothing spent");
  assert.equal(state.parasite.overshadow, null);
  assert.equal(state.parasite.lastOvershadow, null);
});

test("refused with no focus to spare", () => {
  const { state, crew } = party(53);
  const [mate] = crew;
  makeCarrier(mate);
  state.parasite.focus = OVERSHADOW_FOCUS - 1;
  assert.match(rejected(step(state, [take(mate)])) ?? "", /no focus/);
  assert.equal(state.parasite.overshadow, null);
});

test("while the voice holds him, follow-up orders are free; nobody else can be taken", () => {
  const { state, crew } = party(54);
  const [mate, other] = crew;
  makeCarrier(mate);
  makeCarrier(other);
  step(state, [take(mate)]);
  const focus = state.parasite.focus;
  const events = step(state, [{ kind: "overshadow", actor: mate.id, order: { kind: "stop", actor: mate.id } }]);
  assert.equal(rejected(events), null, "a follow-up is fine");
  assert.ok(state.parasite.focus >= focus, "and free");
  assert.match(rejected(step(state, [take(other)])) ?? "", /already holds/);
});

test("when the hold runs out he comes to, pays strain, and the voice must rest", () => {
  const { state, crew } = party(55);
  const [mate] = crew;
  makeCarrier(mate);
  mate.mind.strain = 0;
  step(state, [take(mate)]);
  const until = state.parasite.overshadow?.until ?? 0;
  assert.equal(until - state.parasite.lastOvershadow!, OVERSHADOW_STEPS);
  const seen: SimEvent[] = [];
  while (state.step <= until) seen.push(...step(state, []));
  assert.equal(state.parasite.overshadow, null, "let go");
  assert.equal(holding(state, mate.id), false);
  assert.ok(mate.mind.strain > 0, "he pays for it");
  assert.ok(seen.some((e) => e.type === "note" && e.actor === mate.id && /gap in his memory/.test(e.text)));
  state.parasite.focus = FOCUS_CAP_BASE;
  assert.match(rejected(step(state, [take(mate)])) ?? "", /rest/, "the cooldown holds");
});

test("a hold on a man who dies just ends, with no strain note", () => {
  const { state, crew } = party(56);
  const [mate] = crew;
  makeCarrier(mate);
  step(state, [take(mate)]);
  mate.dead = true;
  const events = step(state, []);
  assert.equal(state.parasite.overshadow, null);
  assert.ok(!events.some((e) => e.type === "note" && /gap in his memory/.test(e.text)));
});

test("the host can be taken only on the Partner path", () => {
  const { state, hero } = party(57);
  const order = { kind: "moveTo", actor: hero.id, x: hero.x + 2, y: hero.y } as const;
  assert.match(rejected(step(state, [{ kind: "overshadow", actor: hero.id, order }])) ?? "", /not let the voice in/);
  (hero.mind as { path: string }).path = "partner";
  assert.equal(rejected(step(state, [{ kind: "overshadow", actor: hero.id, order }])), null);
  assert.equal(holding(state, hero.id), true);
});

test("a hold survives save and load and feeds the state hash; junk drops", () => {
  const { state, crew } = party(58);
  const [mate] = crew;
  makeCarrier(mate);
  step(state, [take(mate)]);
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  assert.deepEqual(loaded.state.parasite.overshadow, state.parasite.overshadow);
  assert.equal(loaded.state.parasite.lastOvershadow, state.parasite.lastOvershadow);
  assert.equal(hashState(loaded.state), hashState(state));
  const idle = party(58).state;
  assert.notEqual(hashState(idle), hashState(state));
  const junk = cleanParasite({ overshadow: { actor: "x", until: Number.NaN }, lastOvershadow: "no" });
  assert.equal(junk.overshadow, null);
  assert.equal(junk.lastOvershadow, null);
  assert.equal(cleanParasite({}).overshadow, null, "older saves backfill");
});
