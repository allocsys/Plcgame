// Feeding (P7e-3, plan.md 8c): strong feelings on real events feed the
// voice a little xp. Diminishing returns per day, a calm host gives
// little, one feeling per step, nothing with no living host.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CALM_MOOD, CALM_SHARE, FEED_DAY_MAX, FEED_FADE, feedBase, feedXp,
} from "../../src/rules/feeding.ts";
import { cleanParasite } from "../../src/rules/parasite.ts";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { emotionOf, updateFeeding } from "../../src/sim/feeding.ts";
import { hashState } from "../../src/sim/hash.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";

function fresh(seed = 61): { state: SimState; host: ActorState } {
  const state = createState(seed);
  const host = state.actors[0] as ActorState;
  host.mood = 30; // a shaken host pays in full
  return { state, host };
}
const danger = (host: ActorState): SimEvent => ({ type: "woke", actor: host.id, reason: "danger" });

test("rules: each feeding pays half the last, none after the day's cap", () => {
  const first = feedXp("fear", 0, 20);
  assert.equal(first, feedBase("fear"));
  assert.equal(feedXp("fear", 1, 20), first * FEED_FADE);
  assert.equal(feedXp("fear", 2, 20), first * FEED_FADE * FEED_FADE);
  assert.equal(feedXp("fear", FEED_DAY_MAX, 20), 0);
  assert.equal(feedXp("fear", Number.NaN, 20), 0, "junk count pays nothing");
  assert.ok(feedBase("grief") > feedBase("joy"));
});

test("rules: a calm host gives little; junk mood counts as calm", () => {
  assert.equal(feedXp("grief", 0, CALM_MOOD), feedBase("grief"), "at the line he still pays");
  assert.equal(feedXp("grief", 0, CALM_MOOD + 1), feedBase("grief") * CALM_SHARE);
  assert.equal(feedXp("grief", 0, Number.NaN), feedBase("grief") * CALM_SHARE);
});

test("events: which ones stir which feeling", () => {
  const { host } = fresh();
  const other = host.id + 1;
  assert.equal(emotionOf(danger(host), host.id), "fear");
  assert.equal(emotionOf({ type: "woke", actor: host.id, reason: "rested" }, host.id), null);
  assert.equal(emotionOf({ type: "woke", actor: other, reason: "danger" }, host.id), null, "not his own fear");
  assert.equal(emotionOf({ type: "actionInterrupted", actor: host.id, action: "gather" as never, target: null, reason: "danger", progressSteps: 0, kept: false }, host.id), "fear");
  assert.equal(emotionOf({ type: "actorDied", actor: other, cause: "illness" }, host.id), "grief");
  assert.equal(emotionOf({ type: "actorDied", actor: host.id, cause: "illness" }, host.id), null, "his own death is not feeding");
  assert.equal(emotionOf({ type: "illnessEased", actor: host.id, illness: 0 }, host.id), "relief");
  assert.equal(emotionOf({ type: "illnessEased", actor: other, illness: 0 }, host.id), null);
  assert.equal(emotionOf({ type: "companionJoined", actor: other, name: "x" }, host.id), "joy");
  assert.equal(emotionOf({ type: "needLow", actor: host.id, need: "hunger", value: 1 }, host.id), null);
});

test("a fright feeds the voice, and the second one the same day pays half", () => {
  const { state, host } = fresh();
  updateFeeding(state, [danger(host)]);
  assert.equal(state.parasite.xp, feedBase("fear"));
  assert.equal(state.parasite.fedCount, 1);
  updateFeeding(state, [danger(host)]);
  assert.equal(state.parasite.xp, feedBase("fear") * 1.5);
  assert.equal(state.parasite.fedCount, 2);
});

test("only the strongest feeling in a step counts", () => {
  const { state, host } = fresh();
  const events: SimEvent[] = [
    { type: "companionJoined", actor: host.id + 1, name: "x" },
    danger(host),
    { type: "actorDied", actor: host.id + 1, cause: "bleed" },
  ];
  updateFeeding(state, events);
  assert.equal(state.parasite.xp, feedBase("grief"));
  assert.equal(state.parasite.fedCount, 1);
});

test("a new day starts the count again", () => {
  const { state, host } = fresh();
  updateFeeding(state, [danger(host)]);
  updateFeeding(state, [danger(host)]);
  assert.equal(state.parasite.fedCount, 2);
  state.step += STEPS_PER_DAY;
  const before = state.parasite.xp;
  updateFeeding(state, [danger(host)]);
  assert.equal(state.parasite.fedCount, 1);
  assert.equal(state.parasite.xp, before + feedBase("fear"));
});

test("a calm host gives little", () => {
  const { state, host } = fresh();
  host.mood = 95;
  updateFeeding(state, [danger(host)]);
  assert.equal(state.parasite.xp, feedBase("fear") * CALM_SHARE);
});

test("nothing is earned with no living host or while adrift, and quiet steps do nothing", () => {
  const { state, host } = fresh();
  updateFeeding(state, []);
  updateFeeding(state, [{ type: "needLow", actor: host.id, need: "hunger", value: 1 }]);
  assert.equal(state.parasite.xp, 0);
  assert.equal(state.parasite.fedCount, 0);
  state.parasite.adrift = { sinceStep: 0 };
  updateFeeding(state, [danger(host)]);
  assert.equal(state.parasite.xp, 0);
  state.parasite.adrift = null;
  host.dead = true;
  updateFeeding(state, [danger(host)]);
  assert.equal(state.parasite.xp, 0);
});

test("the day count survives save and load and the hash; junk drops", () => {
  const { state, host } = fresh();
  updateFeeding(state, [danger(host)]);
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  assert.equal(loaded.state.parasite.fedCount, 1);
  assert.equal(loaded.state.parasite.fedDay, state.parasite.fedDay);
  assert.equal(hashState(loaded.state), hashState(state));
  const junk = cleanParasite({ fedDay: "x", fedCount: -5 });
  assert.equal(junk.fedDay, 0);
  assert.equal(junk.fedCount, 0);
  assert.equal(cleanParasite({}).fedCount, 0, "older saves backfill");
  assert.equal(cleanParasite({ fedCount: 1e9 }).fedCount, 99);
});
