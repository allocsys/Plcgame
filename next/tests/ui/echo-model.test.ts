import assert from "node:assert/strict";
import { test } from "node:test";
import { createState } from "../../src/sim/state.ts";
import { echoModel } from "../../src/ui/echo-model.ts";
import { voiceGroups } from "../../src/ui/voice-groups.ts";
import { voiceModel } from "../../src/ui/voice-model.ts";
import { wantsModel } from "../../src/ui/wants-model.ts";

function groupIds(state: ReturnType<typeof createState>): string[] {
  return voiceGroups(voiceModel(state), wantsModel(state), null, echoModel(state)).map((g) => g.id);
}

test("echo model: a fresh voice remembers nothing and the group stays hidden", () => {
  const state = createState(7);
  const model = echoModel(state);
  assert.equal(model.hasEchoes, false);
  assert.equal(model.rows.length, 0);
  assert.equal(model.food.length, 0);
  assert.equal(groupIds(state).includes("echoes"), false);
});

test("echo model: banked domains show as rows, strongest first", () => {
  const state = createState(7);
  state.parasite.echo.skills.fishing = 35; // level 2
  state.parasite.echo.skills.hunting = 65; // level 3
  state.parasite.echo.skills.building = 5; // below level 1: quiet
  const model = echoModel(state);
  assert.deepEqual(model.rows.map((r) => [r.domain, r.level]), [["hunting", 3], ["fishing", 2]]);
  assert.match(model.rows[0]?.text ?? "", /Hunting: a strong echo/);
});

test("echo model: banked food memory shows by source, good or bad", () => {
  const state = createState(7);
  state.parasite.echo.food.hunt = { score: 2, at: state.step };
  state.parasite.echo.food.fish = { score: -1, at: state.step };
  state.parasite.echo.food.trap = { score: 0.1, at: state.step }; // too faint
  const model = echoModel(state);
  assert.deepEqual(model.food.map((f) => [f.id, f.good]), [["hunt", true], ["fish", false]]);
  assert.equal(model.hasEchoes, true);
});

test("echo group: sits after wants and before stir, summary names the top domains", () => {
  const state = createState(7);
  state.parasite.echo.skills.fishing = 35;
  state.parasite.echo.skills.hunting = 65;
  const ids = groupIds(state);
  assert.ok(ids.indexOf("echoes") >= 0);
  assert.ok(ids.indexOf("echoes") < ids.indexOf("stir"));
  const group = voiceGroups(voiceModel(state), wantsModel(state), null, echoModel(state)).find((g) => g.id === "echoes");
  assert.equal(group?.summary, "Hunting 3 \u00b7 Fishing 2");
  assert.equal(group?.attention, false);
});

test("echo group: only food memory still shows, with a food summary", () => {
  const state = createState(7);
  state.parasite.echo.food.hunt = { score: 2, at: state.step };
  const group = voiceGroups(voiceModel(state), wantsModel(state), null, echoModel(state)).find((g) => g.id === "echoes");
  assert.ok(group);
  assert.match(group.summary, /food/);
});
