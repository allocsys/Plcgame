import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";

// Regression tests for #179 (minor companion tick/doAct polish). Each was
// confirmed failing before its fix.
const world = { rows: ["FFFFFFFFFFFF", "FFFFFFFFFFFF", "GGGGGGGGGGGG", "GGGGGGGGGGGG", "WWWWWWWWWWWW"],
  start: [2, 2], seed: 1 };
const party = (comps = [{ name: "Mara", bg: "fisher" }], hero = { name: "Hero", bg: "castaway" }) =>
  S.newGame(world, hero, comps);
const task = over => ({ act: "chop", reason: "as asked", claim: null, x: null, y: null, item: null,
  phase: "work", left: 5, wait: 0, trek: 0, at: 0, until: 99, ordered: true, helpId: null, ...over });

test("#179 companion notes are third person, not \"Mara: You are starving.\"", () => {
  const g = party();
  g.actors[1].hunger = 20.2; // crosses LOW this tick
  const notes = S.tick(g, "work", () => 0.99, world);
  assert.ok(notes.some(n => n === "Mara: They are starving."), notes.join(" | "));
  assert.ok(!notes.some(n => /^Mara: .*(\bYou\b|\byou\b|\bYour\b|\byour\b)/.test(n)), notes.join(" | "));
  // The rewording itself: subjects, objects, possessives, fragments untouched.
  const mara = g.actors[1];
  assert.equal(S.companionNote(mara, "You can barely stay awake."), "Mara: They can barely stay awake.");
  assert.equal(S.companionNote(mara, "Your torch goes out as you settle to sleep."),
    "Mara: Their torch goes out as they settle to sleep.");
  assert.equal(S.companionNote(mara, "Something lunges out of the dark and mauls you before you can wake. You drive it off, hurt."),
    "Mara: Something lunges out of the dark and mauls them before they can wake. They drive it off, hurt.");
  assert.equal(S.companionNote(mara, "drops the old order — too much time has passed."),
    "Mara: drops the old order — too much time has passed.");
});

test("#179 the companion promoted on the hero's death still gets a personal tick", () => {
  const g = party();
  const mara = g.actors[1];
  mara.hunger = 60; mara.energy = 60;
  Object.assign(g.actors[0], { hp: 1, thirst: 0, hunger: 0, warmth: 0 }); // dies this tick
  S.tick(g, "work", () => 0.99, world);
  assert.equal(g.actors[0], mara, "Mara is promoted");
  assert.ok(mara.hunger < 60, "her needs drained on the death tick, not skipped: " + mara.hunger);
});

test("#179 a companion at zero energy collapses and sleeps it off", () => {
  const g = party();
  const mara = g.actors[1];
  mara.energy = 0.3; mara.task = task({}); // ordered labour: no planner rescue
  const notes = S.tick(g, "work", () => 0.99, world);
  assert.ok(notes.some(n => /Mara collapses from exhaustion/.test(n)), notes.join(" | "));
  assert.equal(mara.task?.act, "sleep", "collapse puts her to sleep, dropping the job");
  const drained = mara.energy;
  S.tick(g, "work", () => 0.99, world);
  assert.ok(mara.energy > drained, "the collapse sleep actually restores energy");
});

test("#179 rel.together counts only ticks spent near the hero", () => {
  const far = party();
  far.actors[1].x = 11; far.actors[1].y = 2; // 9 tiles from the hero at 2,2
  far.actors[1].task = task({ x: 11, y: 2 });
  far.actors[1].rel.together = 0;
  S.tick(far, "work", () => 0.99, world);
  assert.equal(far.actors[1].rel.together, 0, "a tick across the island is not time together");

  const near = party();
  near.actors[1].x = 3; near.actors[1].y = 2;
  near.actors[1].task = task({ x: 3, y: 2 });
  near.actors[1].rel.together = 0;
  S.tick(near, "work", () => 0.99, world);
  assert.equal(near.actors[1].rel.together, 1, "a tick beside the hero counts");
});

test("#179 a shared meal shares the item eaten, not the first edible in the pack", () => {
  const g = party();
  g.inv.berries = 2; g.inv.salted = 2; g.hunger = 60; // berries sort first in Items order
  const ev = S.doAct(g, world, "eat", () => 0.99, { item: "salted" });
  assert.ok(ev.ok, ev.msg);
  assert.ok(g.actors[1].inv.salted >= 1, "Mara's share is salted, like the meal: " + JSON.stringify(g.actors[1].inv));
  assert.equal(g.actors[1].inv.berries || 0, 0, "no berries moved");
});

test("#179 ration effects do not apply when there is no food to share", () => {
  // Direct: a zero total is a no-op — no pending-policy judgement, no
  // relation event, no ignore roll.
  const g = party();
  S.setRation(g, "heroFirst"); S.setRation(g, "equal"); // pending: equal
  g.actors[1].rel.bond = 10; g.actors[1].rel.grievance = 50; // would roll to ignore
  let rolls = 0;
  const out = S.applyRation(g, 0, "hunger", () => { rolls++; return 0; });
  assert.deepEqual(out.ignored, []);
  assert.equal(rolls, 0, "no ignore roll when nothing is shared");
  assert.equal(g.actors[1].rel.bond, 10, "no shared-meal warmth from an empty share");
  assert.equal(g.conduct.pending, "equal", "the pending policy waits for a real shared meal");

  // Through doAct: the hero eats the only portion beside Mara. The pool is
  // one, so her share is zero — no bond, and the pending policy is not spent.
  const m = party();
  S.setRation(m, "heroFirst"); S.setRation(m, "equal");
  m.inv.berries = 1; m.hunger = 60; m.actors[1].hunger = 30;
  const bond0 = m.actors[1].rel.bond;
  const ev = S.doAct(m, world, "eat", () => 0.99, { item: "berries" });
  assert.ok(ev.ok, ev.msg);
  assert.equal(m.actors[1].inv.berries || 0, 0, "nothing existed to move to her");
  assert.equal(m.actors[1].rel.bond, bond0, "no shared-meal bond from a share of zero");
  assert.equal(m.conduct.pending, "equal", "pending policy not judged on an unshared meal");
});

test("#179 campDuplicate fire threshold matches the planner: FIRE_LOW + distance", () => {
  const g = party();
  g.inv.wood = 2;
  // Six tiles away with 10 ticks left: the planner (FIRE_LOW + d = 12) calls
  // it low and stokes; the old flat 8 sent the actor to just go there.
  g.fires = [{ x: 8, y: 2, until: g.time + 10 }];
  assert.equal(S.campDuplicate(g, g.actors[0], "fire")?.act, "stoke");
  // Beside the actor with 7 ticks left: above FIRE_LOW, so go to it, don't
  // waste a log yet (the old flat 8 stoked).
  g.fires = [{ x: 2, y: 2, until: g.time + 7 }];
  assert.equal(S.campDuplicate(g, g.actors[0], "fire")?.act, "goto");
});

test("#179 reopened: object 'you' becomes 'them', even before an adjective or noun", () => {
  const mara = party().actors[1];
  for (const [input, want] of [
    ["The fire keeps you warm.", "Mara: The fire keeps them warm."],
    ["It gives you strength.", "Mara: It gives them strength."],
    ["The cold wakes you early.", "Mara: The cold wakes them early."],
    ["A proper meal leaves you well-fed.", "Mara: A proper meal leaves them well-fed."],
    ["It makes you ill.", "Mara: It makes them ill."],
    ["The find leaves you inspired.", "Mara: The find leaves them inspired."],
    ["can make you ill, so you gather it first", "Mara: can make them ill, so they gather it first"],
    ["unless you boil it first", "Mara: unless they boil it first"],
    ["knows you chose not to fight", "Mara: knows they chose not to fight"],
    ["a fire next to you runs low", "Mara: a fire next to them runs low"]
  ]) assert.equal(S.companionNote(mara, input), want, input);
});

test("#193 companion notes: real engine strings survive thirdPerson", () => {
  const mara = party().actors[1];
  for (const [input, want] of [
    ["Your arrow misses and the boar crashes off through the trees, too far to charge you.",
     "Mara: Their arrow misses and the boar crashes off through the trees, too far to charge them."],
    ["Milestone: a month cast away. The island is becoming a place you know.",
     "Mara: Milestone: a month cast away. The island is becoming a place they know."],
    ["They dream of faces at a table, laughing at something you cannot hear, and wake to the empty island.",
     "Mara: They dream of faces at a table, laughing at something they cannot hear, and wake to the empty island."],
    ["Strange tracks cross your path, too large for anything you hunt.",
     "Mara: Strange tracks cross their path, too large for anything they hunt."],
    ["Predators hunt after dark and no fire burns near you; a fire keeps you away.",
     "Mara: Predators hunt after dark and no fire burns near them; a fire keeps them away."],
    ["berries (you have 3)", "Mara: berries (they have 3)"],
    ["He sits, watching you go.", "Mara: He sits, watching them go."]
  ]) assert.equal(S.companionNote(mara, input), want, input);
});
