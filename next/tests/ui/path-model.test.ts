import assert from "node:assert/strict";
import { test } from "node:test";
import { BRANCHES, BRANCH_LEVELS } from "../../src/rules/branches.ts";
import { XP_AT } from "../../src/rules/parasite.ts";
import type { SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { BRANCH_INFO, BRANCH_LABEL, pathModel } from "../../src/ui/path-model.ts";
import { voiceModel } from "../../src/ui/voice-model.ts";

function at(level: number): SimState {
  const state = createState(101);
  state.parasite.level = level;
  state.parasite.xp = XP_AT[level - 1] ?? 0;
  return state;
}
const rejected = (events: ReturnType<typeof step>): boolean => events.some((e) => e.type === "commandRejected");

test("paths: nothing is open before level 3, and the first level is named", () => {
  const model = pathModel(at(1));
  assert.deepEqual(model.tiers.map((t) => t.open), [false, false, false]);
  assert.ok(model.tiers.every((t) => t.options.length === 0 && t.picked === null));
  assert.equal(model.nextLevel, BRANCH_LEVELS[0]);
  assert.equal(model.respec, false);
});

test("paths: level 3 opens the first tier with all four paths, each with a label and what it gives", () => {
  const model = pathModel(at(3));
  assert.deepEqual(model.tiers.map((t) => t.open), [true, false, false]);
  assert.equal(model.nextLevel, BRANCH_LEVELS[1]);
  const tier = model.tiers[0];
  assert.ok(tier);
  assert.deepEqual(tier.options.map((o) => o.branch), [...BRANCHES]);
  for (const option of tier.options) {
    assert.equal(option.reason, null);
    assert.equal(option.label, BRANCH_LABEL[option.branch]);
    assert.equal(option.info, BRANCH_INFO[option.branch]);
    assert.match(option.info, /\d+%/, "the numbers come from the rules");
  }
  assert.deepEqual(model.tiers[1]?.options, [], "a closed tier offers nothing");
});

test("paths: choosing sends a command the sim takes, and then the tier is locked until a rebirth", () => {
  const state = at(3);
  const option = pathModel(state).tiers[0]?.options.find((o) => o.branch === "scholar");
  assert.ok(option);
  assert.equal(rejected(step(state, [option.command])), false);
  const after = pathModel(state);
  assert.equal(after.tiers[0]?.picked, "scholar");
  const options = after.tiers[0]?.options ?? [];
  assert.equal(options.find((o) => o.branch === "scholar")?.active, true);
  assert.match(options.find((o) => o.branch === "scholar")?.reason ?? "", /already walks/);
  for (const other of options.filter((o) => o.branch !== "scholar")) {
    assert.match(other.reason ?? "", /rebirth/);
  }
});

test("paths: a rebirth reopens a picked tier for one change", () => {
  const state = at(6);
  state.parasite.branches.picks[0] = "whisperer";
  state.parasite.branches.picks[1] = "chorus";
  state.parasite.branches.respec = true;
  const model = pathModel(state);
  assert.equal(model.respec, true);
  const swap = model.tiers[0]?.options.find((o) => o.branch === "puppeteer");
  assert.equal(swap?.reason, null);
  assert.equal(rejected(step(state, [swap?.command as never])), false);
  assert.equal(pathModel(state).tiers[0]?.picked, "puppeteer");
  assert.equal(pathModel(state).respec, false, "the change is spent");
});

test("paths: the top level opens every tier and leaves no next level; the Voice sheet model carries it", () => {
  const top = at(9);
  const model = pathModel(top);
  assert.deepEqual(model.tiers.map((t) => t.open), [true, true, true]);
  assert.equal(model.nextLevel, null);
  assert.deepEqual(voiceModel(top).paths, model);
});
