// The Whisper brain model (WHEEL-1): three lobes, real odds and costs, and
// the reasons a lobe is barred. Pure model, no DOM.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SKILLS } from "../../src/rules/actions.ts";
import { STAT_KEYS } from "../../src/rules/bonds.ts";
import { STAT_MAX } from "../../src/rules/character.ts";
import { GATED_RECIPES } from "../../src/rules/hunch.ts";
import { GIFT_SUSPICION, INSIGHT_SUSPICION } from "../../src/rules/revelations.ts";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import { createState } from "../../src/sim/state.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { NODE_MAX, brainModel } from "../../src/ui/brain-model.ts";
import type { BrainLobe, LobeId } from "../../src/ui/brain-model.ts";

function setup(): { state: SimState; hero: ActorState } {
  const state = createState(7);
  return { state, hero: state.actors[0] as ActorState };
}

function lobeOf(state: SimState, id: LobeId): BrainLobe {
  const found = brainModel(state).lobes.find((l) => l.id === id);
  assert.ok(found, `${id} lobe`);
  return found;
}

test("brain: three lobes, nodes capped, odds and costs are real numbers", () => {
  const { state } = setup();
  const model = brainModel(state);
  assert.deepEqual(model.lobes.map((l) => l.id), ["insight", "gift", "hunch"]);
  for (const lobe of model.lobes) {
    assert.ok(lobe.nodes.length > 0 && lobe.nodes.length <= NODE_MAX, lobe.id);
    for (const node of lobe.nodes) {
      assert.ok(node.chance >= 0.05 && node.chance <= 0.95, `${node.id} chance ${node.chance}`);
      assert.ok(Number.isInteger(node.strain) && node.strain > 0, `${node.id} strain ${node.strain}`);
      assert.ok(node.suspicion > 0);
    }
  }
  assert.equal(lobeOf(state, "insight").nodes[0]?.suspicion, INSIGHT_SUSPICION);
  assert.equal(lobeOf(state, "gift").nodes[0]?.suspicion, GIFT_SUSPICION);
});

test("brain: insight lists the skills he can still learn, most worked first, with the command", () => {
  const { state, hero } = setup();
  for (const s of SKILLS) hero.skillXp[s] = 0;
  hero.skillXp.fishing = 40;
  hero.skillXp.cooking = 5;
  hero.skillXp.hunting = 1e6;
  const ids = lobeOf(state, "insight").nodes.map((n) => n.id);
  assert.equal(ids[0], "insight-fishing");
  assert.equal(ids[1], "insight-cooking");
  assert.ok(!ids.includes("insight-hunting"), "a mastered skill is not offered");
  assert.deepEqual(lobeOf(state, "insight").nodes[0]?.command,
    { kind: "nudge", actor: hero.id, nudge: "insight", skill: "fishing" });
});

test("brain: gift skips topped-out stats; hunch skips recipes he already has", () => {
  const { state, hero } = setup();
  hero.stats.int = STAT_MAX;
  const gift = lobeOf(state, "gift").nodes.map((n) => n.id);
  assert.ok(!gift.includes("gift-int"));
  assert.equal(gift.length, STAT_KEYS.length - 1);
  hero.mind.known = ["spear"];
  const hunch = lobeOf(state, "hunch");
  assert.ok(!hunch.nodes.some((n) => n.id === "hunch-spear"));
  assert.deepEqual(hunch.nodes.find((n) => n.id === "hunch-bow")?.command,
    { kind: "nudge", actor: hero.id, nudge: "hunch", recipe: "bow" });
  hero.mind.known = [...GATED_RECIPES];
  const done = lobeOf(state, "hunch");
  assert.equal(done.nodes.length, 0);
  assert.equal(done.barred, "He has thought of every recipe.");
});

test("brain: a strained host costs more per whisper, and past the refuse line he hears nothing", () => {
  const { state, hero } = setup();
  const calm = lobeOf(state, "insight").nodes[0];
  hero.mind.strain = 50;
  const strained = lobeOf(state, "insight").nodes[0];
  assert.ok(calm && strained);
  assert.ok(strained.strain > calm.strain, "the same whisper costs more while he is strained");
  assert.ok(strained.chance < calm.chance, "and lands less often");
  hero.mind.strain = 90;
  const model = brainModel(state);
  assert.equal(model.band, "refusing");
  for (const lobe of model.lobes) {
    assert.equal(lobe.barred, "His head is pounding. He hears nothing.", lobe.id);
    assert.ok(lobe.nodes.every((n) => n.chance === 0));
  }
});

test("brain: a Gift too soon after the last one is barred and says when it is ready", () => {
  const { state, hero } = setup();
  hero.mind.lastGift = state.step;
  assert.match(lobeOf(state, "gift").barred ?? "", /ready in 3 days/);
  assert.equal(lobeOf(state, "insight").barred, null, "the other lobes are not held back");
  state.step += 3 * STEPS_PER_DAY - STEPS_PER_DAY / 2;
  assert.match(lobeOf(state, "gift").barred ?? "", /ready in 1 day\./);
  state.step += 3 * STEPS_PER_DAY;
  assert.equal(lobeOf(state, "gift").barred, null);
});

test("brain: a dead or adrift voice has no lobes", () => {
  const { state, hero } = setup();
  hero.dead = true;
  assert.deepEqual(brainModel(state).lobes, []);
  hero.dead = false;
  state.parasite.adrift = { sinceStep: 0 };
  assert.deepEqual(brainModel(state).lobes, []);
});

test("brain: a node that feeds his dream carries the chip and a better chance", () => {
  const { state, hero } = setup();
  for (const s of SKILLS) hero.skillXp[s] = 0;
  hero.skillXp.crafting = 40;
  hero.mind.wants = [{ kind: "dream", id: "others" }, { kind: "fear", id: "water" }];
  const before = lobeOf(state, "hunch").nodes[0];
  const insightBefore = lobeOf(state, "insight").nodes.find((n) => n.id === "insight-crafting");
  assert.ok(before && insightBefore);
  assert.equal(before.want, undefined, "no chip while the dream is elsewhere");
  assert.equal(insightBefore.want, undefined);
  hero.mind.wants = [{ kind: "dream", id: "craft" }, { kind: "fear", id: "water" }];
  const after = lobeOf(state, "hunch").nodes.find((n) => n.id === before.id);
  const insightAfter = lobeOf(state, "insight").nodes.find((n) => n.id === "insight-crafting");
  assert.ok(after && insightAfter);
  assert.equal(after.want, "feeds his dream of making things with his hands");
  assert.ok(after.chance > before.chance, "the dream makes a Hunch easier to take");
  assert.equal(insightAfter.want, "feeds his dream of making things with his hands");
  assert.ok(insightAfter.chance > insightBefore.chance);
  assert.equal(lobeOf(state, "gift").nodes.every((n) => n.want === undefined), true, "a Gift feeds no dream");
});

test("brain: the lookout dream marks only the lookout Hunch", () => {
  const { state, hero } = setup();
  hero.mind.wants = [{ kind: "dream", id: "lookout" }, { kind: "fear", id: "dark" }];
  hero.mind.known = [];
  const marked = lobeOf(state, "hunch").nodes.filter((n) => n.want !== undefined).map((n) => n.id);
  assert.ok(marked.length <= 1);
  for (const id of marked) assert.equal(id, "hunch-lookout");
});
