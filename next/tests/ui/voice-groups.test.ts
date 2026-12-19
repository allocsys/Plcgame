import assert from "node:assert/strict";
import { test } from "node:test";
import { LEVEL_CAP, XP_AT } from "../../src/rules/parasite.ts";
import { createState } from "../../src/sim/state.ts";
import { defaultOpenGroup, levelLabel, voiceGroups } from "../../src/ui/voice-groups.ts";
import { voiceModel } from "../../src/ui/voice-model.ts";
import { wantsModel } from "../../src/ui/wants-model.ts";

function groupsOf(state: ReturnType<typeof createState>) {
  return voiceGroups(voiceModel(state), wantsModel(state));
}

test("groups: stir and paths are always there, in that order", () => {
  const ids = groupsOf(createState(7)).map((g) => g.id);
  assert.ok(ids.includes("stir"));
  assert.equal(ids[ids.length - 1], "paths");
  assert.ok(ids.indexOf("stir") < ids.indexOf("paths"));
});

test("groups: every group has a title and a one-line summary", () => {
  for (const group of groupsOf(createState(7))) {
    assert.ok(group.title.length > 0);
    assert.ok(group.summary.length > 0);
    assert.equal(group.summary.includes("\n"), false);
  }
});

test("groups: before level 3 the paths summary says when they open", () => {
  const paths = groupsOf(createState(7)).find((g) => g.id === "paths");
  assert.ok(paths);
  assert.match(paths.summary, /Paths open at level \d/);
  assert.equal(paths.attention, false);
});

test("groups: nothing wants an answer on a fresh game, so none starts open", () => {
  assert.equal(defaultOpenGroup(groupsOf(createState(7))), null);
});

test("groups: the first group that wants an answer is the one that opens", () => {
  const picked = defaultOpenGroup([
    { id: "wants", title: "a", summary: "a", attention: false },
    { id: "stir", title: "b", summary: "b", attention: true },
    { id: "paths", title: "c", summary: "c", attention: true },
  ]);
  assert.equal(picked, "stir");
});

test("level label: bar text shows the share to the next level", () => {
  const state = createState(7);
  state.parasite.xp = ((XP_AT[0] ?? 0) + (XP_AT[1] ?? 30)) / 2;
  const label = levelLabel(voiceModel(state));
  assert.equal(label.level, "Level 1");
  assert.equal(label.next, "50% to level 2");
  assert.equal(label.hosts, "1 host carried");
});

test("level label: the cap and an adrift voice read plainly", () => {
  const state = createState(7);
  state.parasite.level = LEVEL_CAP;
  const label = levelLabel(voiceModel(state));
  assert.match(label.level, /the height of it/);
  assert.equal(label.next, "No higher to climb");
});
