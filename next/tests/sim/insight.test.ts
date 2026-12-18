// P6 Insight (plan.md section 7): a skill leap through the voice. Big
// strain, big suspicion when it lands, and he can refuse.
import assert from "node:assert/strict";
import { test } from "node:test";
import { skillLevelFromXp } from "../../src/rules/actions.ts";
import { INSIGHT_SUSPICION, insightFit, insightXp, isSkillName } from "../../src/rules/revelations.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import type { ActorState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function heroOf(seed: number): { state: ReturnType<typeof createState>; hero: ActorState } {
  const state = createState(seed);
  const hero = state.actors[0];
  if (!hero) throw new Error("no hero");
  return { state, hero };
}

const hasNote = (events: SimEvent[], part: string): boolean =>
  events.some((e) => e.type === "note" && e.text.includes(part));

test("insight rules: xp to the next level, fit grows with skill", () => {
  assert.equal(insightXp(0), 10);
  assert.equal(insightXp(undefined), 10);
  assert.equal(insightXp(10), 30);
  assert.equal(insightXp(35), 5);
  assert.equal(insightXp(1000), 0, "a master has nothing left to leap");
  assert.ok(insightFit(0) < insightFit(250), "a veteran takes it more naturally");
  assert.equal(insightFit(0), 0.3);
  assert.ok(isSkillName("fishing"));
  assert.ok(!isSkillName("juggling"));
});

test("an insight either lifts him exactly one level or is refused", () => {
  let landed = 0;
  let refused = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const { state, hero } = heroOf(seed);
    hero.skillXp.fishing = 0;
    step(state, [{ kind: "nudge", actor: hero.id, nudge: "insight", skill: "fishing" }]);
    assert.ok(hero.mind.strain > 40, `strain ${hero.mind.strain}: an insight is dear`);
    assert.equal(hero.mind.recent.length, 1);
    if (skillLevelFromXp(hero.skillXp.fishing) === 1) {
      landed += 1;
      assert.equal(hero.skillXp.fishing, 10, "exactly the start of level 1");
      assert.ok(hero.mind.suspicion > INSIGHT_SUSPICION - 0.5, `suspicion ${hero.mind.suspicion}`);
    } else {
      refused += 1;
      assert.equal(hero.skillXp.fishing, 0, "a refused insight teaches nothing");
      assert.ok(hero.mind.suspicion > 1.9 && hero.mind.suspicion < 2.5, `suspicion ${hero.mind.suspicion}`);
    }
  }
  assert.ok(landed > 0, "some insights land");
  assert.ok(refused > 0, "some are refused");
});

test("a skill already at the top has nothing to teach, and it costs nothing", () => {
  const { state, hero } = heroOf(3);
  hero.skillXp.hunting = 1000;
  const events = step(state, [{ kind: "nudge", actor: hero.id, nudge: "insight", skill: "hunting" }]);
  assert.ok(hasNote(events, "nothing more"));
  assert.equal(hero.mind.strain, 0);
  assert.equal(hero.mind.recent.length, 0);
  assert.equal(hero.skillXp.hunting, 1000);
});

test("an insight needs a real skill", () => {
  const { state, hero } = heroOf(3);
  const events = step(state, [{ kind: "nudge", actor: hero.id, nudge: "insight", skill: "juggling" }]);
  assert.ok(events.some((e) => e.type === "commandRejected"));
  assert.equal(hero.mind.strain, 0);
});

test("a pounding head hears no insight", () => {
  const { state, hero } = heroOf(3);
  hero.skillXp.cooking = 0;
  hero.mind.strain = 90;
  const events = step(state, [{ kind: "nudge", actor: hero.id, nudge: "insight", skill: "cooking" }]);
  assert.ok(hasNote(events, "pounding"));
  assert.ok(hero.mind.strain <= 90);
  assert.equal(hero.skillXp.cooking, 0);
});
