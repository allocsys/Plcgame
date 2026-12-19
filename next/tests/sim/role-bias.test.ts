// Role bias (FLOW-2): the same situation reads differently by person.
import assert from "node:assert/strict";
import { test } from "node:test";
import { LENDING } from "../../src/rules/companions.ts";
import type { Job } from "../../src/sim/party-ai.ts";
import { applyRoles, roleFor } from "../../src/sim/role-bias.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { daylightAtStep } from "../../src/rules/weather.ts";
import { party } from "./purger-helpers.ts";

function crew(): { state: SimState; a: ActorState; b: ActorState } {
  const p = party(7);
  while (daylightAtStep(p.state.step) < 0.7) p.state.step += 200;
  for (const m of p.crew) { m.traits = []; m.skillXp = {}; m.background = "castaway"; }
  return { state: p.state, a: p.crew[0], b: p.crew[1] };
}
const job = (act: string, score: number, extra: Partial<Job> = {}): Job =>
  ({ act, score, reason: "r", ...extra });
const scoreOf = (jobs: Job[], act: string): number | undefined =>
  jobs.find((j) => j.act === act)?.score;

test("role bias: a fisher takes fish over chop when both are short", () => {
  const { state, a } = crew();
  a.skillXp.fishing = 400;
  assert.equal(roleFor(a), "fisher");
  const ranked = applyRoles(state, a, [job("fish", 74), job("chop", 74)]);
  assert.ok((scoreOf(ranked, "fish") ?? 0) > (scoreOf(ranked, "chop") ?? 99));
});

test("role bias: a builder takes chop over fish", () => {
  const { state, a } = crew();
  a.skillXp.building = 400;
  assert.equal(roleFor(a), "builder");
  const ranked = applyRoles(state, a, [job("fish", 74), job("chop", 74)]);
  assert.ok((scoreOf(ranked, "chop") ?? 0) > (scoreOf(ranked, "fish") ?? 99));
});

test("role bias: a stubborn non-builder skips a build unless ordered or urgent", () => {
  const { state, a } = crew();
  a.skillXp.fishing = 400;
  a.traits = ["stubborn"];
  assert.equal(applyRoles(state, a, [job("shelter", 52)]).length, 0, "refused");
  assert.equal(applyRoles(state, a, [job("shelter", 52, { ordered: true })]).length, 1, "ordered");
  assert.equal(applyRoles(state, a, [job("shelter", 95)]).length, 1, "urgent");
  a.traits = ["loyal"];
  assert.equal(applyRoles(state, a, [job("shelter", 52)]).length, 1, "others still build");
});

test("role bias: two fishers spread, the second fishes less eagerly", () => {
  const { state, a, b } = crew();
  a.skillXp.fishing = 400;
  b.skillXp.fishing = 400;
  const alone = scoreOf(applyRoles(state, a, [job("fish", 74)]), "fish") as number;
  b.task = {
    act: "fish", reason: "x", claim: null, target: null, x: null, y: null,
    phase: "work", ordered: false, atStep: state.step,
  };
  const shared = scoreOf(applyRoles(state, a, [job("fish", 74)]), "fish") as number;
  assert.equal(alone - shared, 10);
});

test("role bias: loyal people lend a hand more, the cautious avoid the night", () => {
  const { state, a } = crew();
  a.traits = ["loyal"];
  assert.equal(scoreOf(applyRoles(state, a, [job("wait", 30, { reason: LENDING })]), "wait"), 34);
  a.traits = ["cautious"];
  const noon = scoreOf(applyRoles(state, a, [job("hunt", 60)]), "hunt") as number;
  state.step += 40000;
  while (daylightAtStep(state.step) >= 0.35) state.step += 200;
  const dark = scoreOf(applyRoles(state, a, [job("hunt", 60)]), "hunt") as number;
  assert.equal(noon - dark, 10);
});

test("role bias: needs and the same state give the same answer", () => {
  const { state, a } = crew();
  const jobs = [job("drink", 120), job("fish", 74), job("chop", 70)];
  assert.deepEqual(applyRoles(state, a, jobs), applyRoles(state, a, jobs));
  assert.equal(scoreOf(applyRoles(state, a, jobs), "drink"), 120, "urgent untouched");
});

test("role bias: companions with different skills do different work", () => {
  const { state, a, b } = crew();
  a.skillXp.fishing = 400;
  b.skillXp.building = 400;
  const pick = (who: ActorState): string =>
    applyRoles(state, who, [job("fish", 74), job("chop", 74), job("forage", 74)])
      .sort((x, y) => y.score - x.score)[0]?.act ?? "";
  assert.notEqual(pick(a), pick(b));
});
