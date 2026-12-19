// Hero wants (FLOW-6a): the draw, the fit shift, the idle lean and the
// save backfill. rules/wants.ts is pure, so every test is deterministic.
import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultStats } from "../../src/rules/bonds.ts";
import { cleanMind } from "../../src/rules/mind.ts";
import {
  DREAM_FIT, DREAM_LEAN, FEAR_FIT, FEAR_LEAN, adjustFit, cleanWants, drawWants, leanOf, matches,
  revealFit, revealWant, wantChip,
} from "../../src/rules/wants.ts";
import type { Want, WantAct, WantInput } from "../../src/rules/wants.ts";

const input = (over: Partial<WantInput> = {}): WantInput => ({
  traits: [], background: "castaway", stats: defaultStats(), seed: 1, ...over,
});
const act = (over: Partial<WantAct> = {}): WantAct => ({
  t: "do", action: null, targetKind: null, recipe: null, night: false, ...over,
});
const dream = (id: "craft" | "others" | "lookout"): Want => ({ kind: "dream", id });
const fear = (id: "dark" | "water" | "predators"): Want => ({ kind: "fear", id });

test("wants: one dream and one fear, the same for the same person", () => {
  const a = drawWants(input());
  assert.deepEqual(a, drawWants(input()));
  assert.deepEqual(a.map((w) => w.kind), ["dream", "fear"]);
});

test("wants: who he is steers the draw", () => {
  const maker = drawWants(input({ background: "office", stats: { ...defaultStats(), int: 5, dex: 5 } }));
  assert.equal(maker[0]?.id, "craft");
  const loyal = drawWants(input({ traits: ["loyal"], background: "hunter" }));
  assert.equal(loyal[0]?.id, "others");
  assert.notEqual(loyal[1]?.id, "predators", "a hunter does not fear what he hunts");
  const careful = drawWants(input({ traits: ["cautious", "wary"], stats: { ...defaultStats(), intuition: 5 } }));
  assert.equal(careful[0]?.id, "lookout");
  assert.equal(careful[1]?.id, "dark");
});

test("wants: a tie is broken by the seed, and stays broken the same way", () => {
  const seen = new Set<string>();
  for (let seed = 0; seed < 6; seed++) {
    const wants = drawWants(input({ seed, background: "fisher" }));
    assert.deepEqual(wants, drawWants(input({ seed, background: "fisher" })));
    seen.add(`${wants[0]?.id}/${wants[1]?.id}`);
  }
  assert.ok(seen.size > 1, "equal people are not all given the same wants");
});

test("wants: a thought that feeds the dream fits better, one that meets the fear fits worse", () => {
  const make = act({ t: "make", recipe: "spear" });
  assert.ok(matches(dream("craft"), make));
  assert.ok(!matches(dream("others"), make));
  assert.equal(adjustFit([dream("craft")], make, 0.5), 0.5 + DREAM_FIT);
  const fish = act({ action: "fish" });
  assert.ok(matches(fear("water"), fish));
  assert.equal(adjustFit([fear("water")], fish, 0.5), 0.5 + FEAR_FIT);
  assert.equal(adjustFit([dream("craft"), fear("water")], act({ t: "stay" }), 0.5), 0.5, "unrelated thoughts are not moved");
  assert.equal(adjustFit([dream("craft")], make, 0.95), 1, "fit stays within 0..1");
  assert.equal(adjustFit([fear("water")], fish, 0.1), 0, "fit stays within 0..1");
});

test("wants: the dark only bites at night, and safe night work is not feared", () => {
  const walk = act({ t: "go" });
  assert.ok(!matches(fear("dark"), walk));
  assert.ok(matches(fear("dark"), { ...walk, night: true }));
  assert.ok(!matches(fear("dark"), act({ action: "sleep", night: true })));
  assert.ok(matches(fear("dark"), act({ action: "hunt", night: true })));
});

test("wants: lookout and others match their own acts", () => {
  assert.ok(matches(dream("lookout"), act({ t: "make", recipe: "lookout" })));
  assert.ok(matches(dream("lookout"), act({ action: "climb" })));
  assert.ok(matches(dream("others"), act({ action: "search", targetKind: "site" })));
  assert.ok(matches(fear("predators"), act({ action: "hunt" })));
  assert.ok(!matches(fear("water"), act({ action: "drink", targetKind: "water" })), "drinking is not what he fears");
});

test("wants: the idle lean adds up and leaves unrelated work alone", () => {
  assert.equal(leanOf([dream("craft"), fear("water")], act({ t: "make" })), DREAM_LEAN);
  assert.equal(leanOf([dream("craft"), fear("water")], act({ action: "fish" })), FEAR_LEAN);
  assert.equal(leanOf([dream("craft"), fear("water")], act({ action: "chop" })), 0);
  assert.equal(leanOf([], act({ t: "make" })), 0);
});

test("wants: Insight and Hunch feed the craft dream, Hunch the lookout dream", () => {
  assert.deepEqual(revealWant([dream("craft")], "insight", "crafting"), dream("craft"));
  assert.equal(revealWant([dream("craft")], "insight", "fishing"), null);
  assert.deepEqual(revealWant([dream("craft")], "hunch", "spear"), dream("craft"));
  assert.deepEqual(revealWant([dream("lookout")], "hunch", "lookout"), dream("lookout"));
  assert.equal(revealWant([dream("lookout")], "insight", "lookout"), null);
  assert.equal(revealWant([fear("water")], "hunch", "spear"), null, "a fear feeds nothing");
  assert.equal(revealFit([dream("craft")], "hunch", "spear", 0.4), 0.4 + DREAM_FIT);
  assert.equal(revealFit([], "hunch", "spear", 0.4), 0.4);
});

test("wants: the chip says which want a node feeds or crosses", () => {
  assert.equal(wantChip(dream("craft")), "feeds his dream of making things with his hands");
  assert.equal(wantChip(fear("water")), "goes against his fear of the water");
});

test("wants: old saves and junk load safely", () => {
  assert.deepEqual(cleanWants(undefined), []);
  assert.deepEqual(cleanWants("craft"), []);
  assert.deepEqual(
    cleanWants([null, "x", { kind: "dream", id: "nope" }, { kind: "dream", id: "craft" },
      { kind: "dream", id: "others" }, { kind: "fear", id: "water" }]),
    [dream("craft"), fear("water")],
    "junk drops and there is at most one of each kind",
  );
  assert.deepEqual(cleanMind({}).wants, [], "a save from before wants has none");
  assert.deepEqual(cleanMind({ wants: [{ kind: "fear", id: "dark" }] }).wants, [fear("dark")]);
});
