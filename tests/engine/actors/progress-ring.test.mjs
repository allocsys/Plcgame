import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import Hud from "../../../engine/story/hud.js";
import Iso from "../../../view/iso/iso.js";
import V from "../../../view/iso/isoview.js";
import { chips, colourFor } from "../../../view/ui/party-model.js";

// Circular progress indicator for companions: fraction math, scene data,
// painter arc, party chip.
const world = { rows: ["FFFFFFFFFFFF", "FFFFFFFFFFFF", "GGGGGGGGGGGG", "GGGGGGGGGGGG", "WWWWWWWWWWWW"],
  start: [2, 2], seed: 1 };
const party = () => S.newGame(world, { name: "Hero", bg: "castaway" },
  [{ name: "Mara", bg: "fisher" }, { name: "Ivo", bg: "hunter" }]);
const task = over => ({ act: "chop", reason: "", claim: null, x: null, y: null, item: null,
  phase: "work", left: 2, total: 4, wait: 0, trek: 0, at: 0, until: 99, ordered: false, helpId: null, ...over });

test("progress: work fraction from left/total, clamped, never NaN", () => {
  const a = { x: 2, y: 2, task: task({}) };
  assert.equal(S.taskProgress(a, 10), 0.5, "half the ticks spent");
  a.task = task({ left: 4 }); assert.equal(S.taskProgress(a, 10), 0, "just started");
  a.task = task({ left: 0 }); assert.equal(S.taskProgress(a, 10), 1, "done");
  a.task = task({ left: 9 }); assert.equal(S.taskProgress(a, 10), 0, "left past total clamps");
  a.task = task({ act: "sleep", left: 3, total: 6 });
  assert.equal(S.taskProgress(a, 10), 0.5, "sleeping counts as doing something");
});

test("progress: travel counts steps taken against steps to go", () => {
  const a = { x: 2, y: 2, task: task({ act: "goto", phase: "travel", x: 6, y: 2, trek: 0, left: 1, total: 1 }) };
  assert.equal(S.taskProgress(a, 0), 0, "not set off yet");
  a.x = 4; a.task.trek = 2;
  assert.equal(S.taskProgress(a, 0), 0.5, "halfway there");
  a.x = 6; a.task.trek = 4;
  assert.equal(S.taskProgress(a, 0), 1, "arrived");
});

test("progress: idle and waiting show no ring; old tasks without total fall back", () => {
  assert.equal(S.taskProgress({ x: 0, y: 0, task: null }, 5), null);
  assert.equal(S.taskProgress({ x: 0, y: 0, task: task({ act: "wait" }) }, 5), null, "waiting is idle");
  const old = { x: 2, y: 2, task: task({ total: null, left: 2, at: 8 }) };
  assert.equal(S.taskProgress(old, 10), 0.5, "elapsed since assigned stands in for total");
  const junk = { x: 2, y: 2, task: task({ total: null, left: 0, at: 10 }) };
  assert.ok(Number.isFinite(S.taskProgress(junk, 10)), "never NaN");
});

test("progress: assigned tasks carry total; cleanTask keeps trek/total", () => {
  const g = party();
  S.tick(g, "work", () => 0.99, world);
  for (const a of g.actors.slice(1)) if (a.task && a.task.act !== "wait")
    assert.ok(a.task.total >= 1, a.char.name + " task total recorded");
  const cleaned = S.cleanTask(task({ trek: 3, total: 7 }), 10);
  assert.equal(cleaned.trek, 3); assert.equal(cleaned.total, 7);
  assert.equal(S.cleanTask(task({ total: "lots" }), 10).total, null, "junk total dropped");
});

test("progress: scene and party data carry it; chip model passes it through", () => {
  const g = party();
  g.actors[1].task = task({ left: 1, total: 4 }); // 75%
  g.actors[2].task = task({ act: "wait" });
  const scene = Hud.scene(g, world);
  assert.equal(scene.actors[0].progress, 0.75);
  assert.equal(scene.actors[1].progress, null, "waiting companion has no ring");
  const list = chips(Hud.party(g, world));
  assert.equal(list[0].progress, 0.75, "chip carries progress for the conic ring");
  assert.equal(list[1].progress, null);
});

test("painter draws the progress arc in the companion colour, absent when idle", () => {
  const rec = () => {
    const log = [], x = { log, strokes: [] };
    for (const m of ["beginPath", "closePath", "save", "restore", "ellipse", "drawImage", "setTransform", "clearRect", "fillRect", "fillText", "rect", "roundRect"]) x[m] = () => log.push(m);
    x.moveTo = () => {}; x.lineTo = () => {}; x.fill = () => {};
    x.arc = (cx, cy, r, a0, a1) => log.push(["arc", r, a0, a1]);
    x.stroke = () => x.strokes.push(x.strokeStyle);
    return x;
  };
  const rows = Array(7).fill("GGGGGGG"), v = Iso.view(7, 7, { lift: 34 });
  const draw = actors => { const x = rec(); V.drawScene(x, v, rows, { player: { x: 0, y: 0 }, time: 1, actors }); return x; };
  const busy = draw([{ id: 1, name: "Mara", x: 3, y: 3, worn: {}, stance: "work", act: "chop", progress: 0.5 }]);
  const arcs = busy.log.filter(e => Array.isArray(e) && e[0] === "arc");
  assert.ok(arcs.length >= 2, "track + progress arc painted");
  assert.ok(busy.strokes.includes(colourFor(1)), "arc in companion colour");
  const prog = arcs.at(-1);
  assert.ok(Math.abs((prog[3] - prog[2]) - Math.PI) < 1e-9, "half progress sweeps half a circle");
  const idle = draw([{ id: 1, name: "Mara", x: 3, y: 3, worn: {}, stance: "follow", act: null, progress: null }]);
  const idleArcs = idle.log.filter(e => Array.isArray(e) && e[0] === "arc");
  assert.equal(arcs.length, idleArcs.length + 2, "track + arc only when busy (ground ring strokes either way)");
});
