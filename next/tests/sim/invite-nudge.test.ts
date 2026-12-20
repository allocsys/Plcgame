// Charisma recruiting by nudge (plan.md 8b, P7c-3): a thought that he
// should hear out the castaway waiting at camp. The hero decides; when
// he takes it up his pitch lands a little better.
import assert from "node:assert/strict";
import { test } from "node:test";
import { INVITE_NUDGE_BONUS } from "../../src/rules/mind.ts";
import { toNudge } from "../../src/app/nudge-input.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import type { SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function withNewcomer(seed: number): SimState {
  const state = createState(seed);
  const h = state.actors[0];
  assert.ok(h);
  state.newcomer = {
    kind: "neighbour", name: "Testa", age: 30, background: "fisher", traits: [],
    stats: { int: 3, intuition: 3, strength: 3, endurance: 3, dex: 3, will: 3 },
    rel: { bond: 35, respect: 40, grievance: 0, together: 0, meals: 0 }, mood: 50,
    x: h.x + 1, y: h.y, arrivedStep: 0, leavesStep: 36000, askWaitStep: 0, counter: false,
  };
  return state;
}
const joined = (events: SimEvent[]): boolean => events.some((e) => e.type === "companionJoined");

test("an invite nudge needs somebody waiting and room in the party", () => {
  const state = createState(3);
  const h = state.actors[0];
  assert.ok(h);
  const events = step(state, [{ kind: "nudge", actor: h.id, nudge: "invite" }]);
  const hit = events.find((e) => e.type === "commandRejected");
  assert.ok(hit && hit.type === "commandRejected" && /nobody is waiting/.test(hit.reason));
});

test("he can take it up: the invite nudge ends in an invite", () => {
  let seen = false;
  for (let seed = 1; seed <= 60 && !seen; seed++) {
    const state = withNewcomer(seed);
    const h = state.actors[0];
    assert.ok(h);
    step(state, [{ kind: "nudge", actor: h.id, nudge: "invite" }]);
    if (!h.mind.pending || h.mind.pending.waitIdle) continue;
    assert.deepEqual(h.mind.pending.act, { t: "invite" });
    const events: SimEvent[] = [];
    for (let n = 0; n < 200 && !state.newcomer?.askWaitStep && state.newcomer; n++) {
      events.push(...step(state, []));
    }
    assert.ok(events.some((e) => e.type === "companionJoined" || e.type === "companionRefused"),
      "the pitch was made");
    seen = true;
  }
  assert.ok(seen, "some seed takes it up");
});

test("a nudged pitch is never worse and lands more often", () => {
  let plain = 0;
  let nudged = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const a = withNewcomer(seed);
    const b = withNewcomer(seed);
    const ha = a.actors[0];
    const hb = b.actors[0];
    assert.ok(ha && hb);
    const okPlain = joined(step(a, [{ kind: "invite", actor: ha.id }]));
    const okNudged = joined(step(b, [{ kind: "invite", actor: hb.id, nudged: true }]));
    if (okPlain) assert.ok(okNudged, `seed ${seed}: the bonus never turns a yes into a no`);
    plain += okPlain ? 1 : 0;
    nudged += okNudged ? 1 : 0;
  }
  assert.ok(nudged > plain, `nudged ${nudged} should beat plain ${plain}`);
  assert.ok(nudged - plain <= 300 * (INVITE_NUDGE_BONUS + 0.05), "about the bonus, no more");
});

test("in the real app the Invite button plants a thought", () => {
  const cmd = toNudge({ kind: "invite", actor: 5 }, 5, true);
  assert.deepEqual(cmd, { kind: "nudge", actor: 5, nudge: "invite" });
  assert.deepEqual(toNudge({ kind: "invite", actor: 5 }, 5, false), { kind: "invite", actor: 5 });
});
