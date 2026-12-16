import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";

const world = { rows: ["FFFFFFFFFFFF", "FFFFFFFFFFFF", "GGGGGGGGGGGG", "GGGGGGGGGGGG", "WWWWWWWWWWWW"], start: [2, 2], seed: 1 };

test("delegation: an accepted camp-work order is carried out by the companion", () => {
  const g = S.newGame(world, { name: "Hero", bg: "castaway" }, [{ name: "Mara", bg: "fisher" }]);
  const mara = g.actors[1];
  g.shelters = ["2,2"]; mara.inv.wood = 4; mara.inv.stones = 2;
  S.applyProposal(mara, S.makeProposal("do", { act: "bench" }), g.time);
  assert.equal(S.orderFeasible(g, mara, world), true);
  const r = S.runPlan(g, world, S.sanitizePlan({ steps: Array.from({ length: 6 }, () => ({ act: "wait" })) }, world), S.seeded(5));
  assert.equal(g.benches.length, 1, "the workbench went up");
  assert.equal(mara.inv.wood, 0); assert.equal(mara.inv.stones, 0);
  assert.match(r.events.flatMap(e => [e.msg, ...e.notes]).join("\n"), /Mara: building a workbench — as Hero asked/);
});
