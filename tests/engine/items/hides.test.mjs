import test from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import P from "../../../engine/planning/planner.js";

const s = { inv: { wood: 0, leaves: 0, hides: 0 } };
const q = fit => ({ fit: () => fit, travels: () => true, hasNear: () => true, acts: S.ACTS });
const todo = [{ act: "make", item: "hidecoat" }];

test("hides for a planned coat are gathered ahead by someone fit", () => {
  assert.deepEqual(P.shortfalls(s, todo, q(true)).map(x => [x.item, x.total]), [["hides", 3]]);
});

test("someone hurt or worn out does not hunt ahead", () => assert.deepEqual(P.shortfalls(s, todo, q(false)), []));
