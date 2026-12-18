// P6 Gift (plan.md section 7): a permanent +1 to one stat. Rare, a hard
// cooldown, the biggest strain and the loudest suspicion.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanMind, startMind } from "../../src/rules/mind.ts";
import {
  GIFT_COOLDOWN_STEPS, GIFT_SUSPICION, canGift, giftFit, giftReady, isStatKey,
} from "../../src/rules/revelations.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import type { ActorState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function heroOf(seed: number): { state: ReturnType<typeof createState>; hero: ActorState } {
  const state = createState(seed);
  const hero = state.actors[0];
  if (!hero) throw new Error("no hero");
  hero.stats.will = 3;
  return { state, hero };
}

const ask = (hero: ActorState, stat: string) =>
  [{ kind: "nudge" as const, actor: hero.id, nudge: "gift" as const, stat }];

const hasNote = (events: SimEvent[], part: string): boolean =>
  events.some((e) => e.type === "note" && e.text.includes(part));

// The first seed where the gift lands, so later checks start from a gifted host.
function gifted(): { state: ReturnType<typeof createState>; hero: ActorState } {
  for (let seed = 1; seed <= 200; seed++) {
    const made = heroOf(seed);
    step(made.state, ask(made.hero, "will"));
    if (made.hero.stats.will === 4) return made;
  }
  throw new Error("no seed landed a gift");
}

test("gift rules: fit, cap, cooldown, stat keys", () => {
  assert.ok(Math.abs(giftFit(1) - 0.5) < 1e-9);
  assert.ok(Math.abs(giftFit(3) - 0.3) < 1e-9);
  assert.ok(giftFit(5) >= 0.1 && giftFit(5) < giftFit(1));
  assert.ok(canGift(4));
  assert.ok(!canGift(5), "stats top out at five");
  assert.ok(giftReady(null, 0));
  assert.ok(!giftReady(100, 100 + GIFT_COOLDOWN_STEPS - 1));
  assert.ok(giftReady(100, 100 + GIFT_COOLDOWN_STEPS));
  assert.ok(isStatKey("will") && isStatKey("int"));
  assert.ok(!isStatKey("luck"));
});

test("a gift either raises the stat by one for good or is refused", () => {
  let landed = 0;
  let refused = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const { state, hero } = heroOf(seed);
    step(state, ask(hero, "will"));
    assert.ok(hero.mind.strain > 70, `strain ${hero.mind.strain}: a gift is the dearest thing`);
    assert.equal(hero.mind.recent.length, 1);
    if (hero.stats.will === 4) {
      landed += 1;
      assert.notEqual(hero.mind.lastGift, null, "the cooldown starts");
      assert.ok(hero.mind.suspicion > GIFT_SUSPICION - 0.5, `suspicion ${hero.mind.suspicion}`);
    } else {
      refused += 1;
      assert.equal(hero.stats.will, 3);
      assert.equal(hero.mind.lastGift, null, "a refused gift starts no cooldown");
      assert.ok(hero.mind.suspicion > 1.9 && hero.mind.suspicion < 2.5, `suspicion ${hero.mind.suspicion}`);
    }
  }
  assert.ok(landed > 0, "some gifts land");
  assert.ok(refused > 0, "some are refused");
});

test("the cooldown is hard: no second gift for three days, and asking costs nothing", () => {
  const { state, hero } = gifted();
  hero.mind.strain = 10; // rested enough to hear it, the cooldown is what stops him
  hero.mind.suspicion = 0;
  const int = hero.stats.int;
  const events = step(state, ask(hero, "int"));
  assert.ok(hasNote(events, "so soon"));
  assert.equal(hero.stats.int, int, "int untouched");
  assert.ok(hero.mind.strain <= 10, "no strain for a thought that never took");
  assert.equal(hero.mind.recent.length, 1, "only the first gift was recorded");

  state.step += GIFT_COOLDOWN_STEPS;
  hero.mind.strain = 0;
  const later = step(state, ask(hero, "will")); // 4 after the first gift, under the cap
  assert.ok(!hasNote(later, "so soon"), "the cooldown is over");
  assert.equal(hero.mind.recent.length, 2, "the second gift was weighed");
});

test("a stat at the top cannot be gifted, and it costs nothing", () => {
  const { state, hero } = heroOf(3);
  hero.stats.will = 5;
  const events = step(state, ask(hero, "will"));
  assert.ok(hasNote(events, "any better"));
  assert.equal(hero.mind.strain, 0);
  assert.equal(hero.mind.recent.length, 0);
  assert.equal(hero.stats.will, 5);
});

test("a gift needs a real stat", () => {
  const { state, hero } = heroOf(3);
  const events = step(state, ask(hero, "luck"));
  assert.ok(events.some((e) => e.type === "commandRejected"));
  assert.equal(hero.mind.strain, 0);
});

test("a pounding head hears no gift", () => {
  const { state, hero } = heroOf(3);
  hero.mind.strain = 90;
  const events = step(state, ask(hero, "will"));
  assert.ok(hasNote(events, "pounding"));
  assert.equal(hero.stats.will, 3);
  assert.equal(hero.mind.lastGift, null);
});

test("the gift cooldown survives a save, and an older save has none", () => {
  assert.equal(startMind().lastGift, null);
  assert.equal(cleanMind({ lastGift: 123 }).lastGift, 123);
  assert.equal(cleanMind({ lastGift: "soon" }).lastGift, null);
  assert.equal(cleanMind({ strain: 5 }).lastGift, null);
});
