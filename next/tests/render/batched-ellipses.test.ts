// todo #18: ellipse() connects the current point to its start with a line,
// so a batch of ellipses in one path fills as big wedges unless each one
// starts with a moveTo. Guard the batching helpers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ells } from "../../src/render/paint.ts";
import { drawSeaSparkle, drawSparkles } from "../../src/render/terrain.ts";

function recorder(): { ctx: never; log: string[] } {
  const log: string[] = [];
  const ctx = {
    beginPath: () => log.push("begin"),
    moveTo: () => log.push("move"),
    lineTo: () => log.push("line"),
    ellipse: () => log.push("ellipse"),
    fill: () => log.push("fill"),
    set fillStyle(_v: string) { /* ignored */ },
  };
  return { ctx: ctx as never, log };
}

function assertEveryEllipseStartsAfterMove(log: string[]): void {
  assert.ok(log.includes("ellipse"), "drew ellipses");
  log.forEach((op, k) => {
    if (op === "ellipse") assert.equal(log[k - 1], "move", `ellipse #${k} follows a moveTo`);
  });
}

test("ells starts a new subpath for each ellipse", () => {
  const { ctx, log } = recorder();
  ells(ctx, [[10, 10, 3, 1], [40, 20, 3, 1], [70, 30, 3, 1]], "#fff");
  assertEveryEllipseStartsAfterMove(log);
});

test("water sparkles start a new subpath for each glint", () => {
  const rows = ["WWWW", "WWWW", "WWWW", "WWWW"];
  const v = { ox: 0, oy: 0, tw: 32, th: 16, width: 200, height: 100 } as never;
  const { ctx, log } = recorder();
  drawSparkles(ctx, v, rows, [[0, 0], [1, 1], [2, 2]], 0.4);
  assertEveryEllipseStartsAfterMove(log);
  const sea = recorder();
  drawSeaSparkle(sea.ctx, v, rows, { x: -200, y: -200, width: 400, height: 400 }, 0.4);
  assertEveryEllipseStartsAfterMove(sea.log);
});
