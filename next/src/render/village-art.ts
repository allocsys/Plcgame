// Village buildings (plan.md 16): the kiln (rung 2, a squat dome of fired
// brick with a firebox mouth and a vent), the mill (rung 5, a hand quern on a
// stone bed) and the well-house (rung 6, a stone ring under a plank roof), painted like the other camp buildings.

import type { Point } from "./iso.ts";
import type { Ctx } from "./paint.ts";
import { ell, line, poly } from "./paint.ts";
import { roofRows, sunShadow, warmWindow } from "./sunlight.ts";

export function drawKiln(x: Ctx, p: Point, s: number, t: number): void {
  const q = (dx: number, dy: number): Point => ({ x: p.x + dx * s, y: p.y + dy * s });
  sunShadow(x, p.x, p.y + 2.4 * s, s, 11, 3.8, .3, 6);
  poly(x, [q(-8, 2), q(-7, -6), q(-3, -10), q(3, -10), q(7, -6), q(8, 2)], "#b5654a");
  poly(x, [q(-8, 2), q(-7, -6), q(-5, -6), q(-5.5, 2)], "#8e4b36");
  for (const dy of [-6.5, -2.5]) line(x, q(-7.4, dy), q(7.4, dy), "rgba(80,40,28,.45)", 0.8 * s);
  poly(x, [q(-3, 2), q(-3, -2), q(0, -3.6), q(3, -2), q(3, 2)], "#2b1d18");
  const glow = 0.45 + 0.2 * Math.sin(t * 5);
  ell(x, p.x, p.y - 0.2 * s, 1.8 * s, 1.1 * s, `rgba(255,150,50,${glow.toFixed(2)})`);
  poly(x, [q(-1.6, -10), q(-1.2, -13.4), q(1.2, -13.4), q(1.6, -10)], "#7c4130");
  ell(x, p.x, p.y - 13.8 * s, 1.5 * s, 0.7 * s, "rgba(60,60,60,.55)");
}

export function drawWellhouse(x: Ctx, p: Point, s: number): void {
  const q = (dx: number, dy: number): Point => ({ x: p.x + dx * s, y: p.y + dy * s });
  sunShadow(x, p.x, p.y + 2.4 * s, s, 11, 3.8, .3, 6);
  poly(x, [q(-7, 2), q(-7, -3), q(-4, -5), q(4, -5), q(7, -3), q(7, 2)], "#9a948a");
  poly(x, [q(-7, 2), q(-7, -3), q(-5, -3.6), q(-5, 2)], "#77716a");
  ell(x, p.x, p.y - 4.4 * s, 4.6 * s, 1.5 * s, "#1c2a33");
  line(x, q(-6, -3), q(-6, -12), "#6b4a2a", 1.4 * s);
  line(x, q(6, -3), q(6, -12), "#6b4a2a", 1.4 * s);
  poly(x, [q(-9, -11), q(0, -17), q(9, -11), q(7, -10), q(0, -14.6), q(-7, -10)], "#8a5a32");
  poly(x, [q(-9, -11), q(0, -17), q(0, -14.6), q(-7, -10)], "#6f4626");
  roofRows(x, q(-9, -11), q(0, -14.6), q(0, -17), q(0, -17), s, "rgba(60,38,18,.5)", 2);
  line(x, q(0, -13), q(0, -7), "rgba(60,44,26,.8)", 0.7 * s); // rope
  poly(x, [q(-1.8, -7), q(1.8, -7), q(1.3, -4.4), q(-1.3, -4.4)], "#7d5836"); // bucket
}

export function drawMill(x: Ctx, p: Point, s: number): void {
  const q = (dx: number, dy: number): Point => ({ x: p.x + dx * s, y: p.y + dy * s });
  sunShadow(x, p.x, p.y + 2.4 * s, s, 11, 3.8, .3, 6);
  // a low stone bed, a round quern on it and a wooden crank
  poly(x, [q(-8, 2), q(-8, -2), q(-5, -4), q(5, -4), q(8, -2), q(8, 2)], "#9a948a");
  poly(x, [q(-8, 2), q(-8, -2), q(-6, -2.8), q(-6, 2)], "#77716a");
  ell(x, p.x, p.y - 5 * s, 6.2 * s, 2.3 * s, "#b9b2a6");
  ell(x, p.x, p.y - 6.2 * s, 5.2 * s, 1.9 * s, "#cfc8bb");
  ell(x, p.x, p.y - 6.4 * s, 1 * s, 0.5 * s, "#5d5850");
  line(x, q(0, -6.4), q(4.6, -10.6), "#6b4a2a", 1.3 * s);
  line(x, q(4.6, -10.6), q(4.6, -12.4), "#8a5a32", 1.6 * s);
  // a sack of grain at the foot
  poly(x, [q(-7.5, 3.6), q(-8.2, 0.4), q(-5.6, -0.4), q(-4.8, 3.2)], "#c9b27c");
}

export function drawVillage(x: Ctx, p: Point, s: number, t: number, kind: string): void {
  if (kind === "kiln") drawKiln(x, p, s, t);
  else if (kind === "mill") drawMill(x, p, s);
  else if (kind === "chest") drawChest(x, p, s);
  else if (kind === "cookpot") drawCookpot(x, p, s);
  else if (kind === "wall" || kind === "gate") drawBarrier(x, p, s, kind === "gate");
  else drawWellhouse(x, p, s);
}

function drawChest(x: Ctx, p: Point, s: number): void {
  const q = (dx: number, dy: number): Point => ({ x: p.x + dx * s, y: p.y + dy * s });
  sunShadow(x, p.x, p.y + 2.2 * s, s, 8.5, 3, .3, 6);
  poly(x, [q(-7, 2), q(7, 2), q(7, -4), q(-7, -4)], "#8a6239");
  poly(x, [q(-7, -4), q(7, -4), q(5.6, -8), q(-5.6, -8)], "#a9825a");
  line(x, q(-7, -4), q(7, -4), "#4a2e16", 1.2 * s);
  ell(x, p.x, p.y - 3 * s, 1.1 * s, 1.3 * s, "#e8b04a");
}

// The smithy in the forge village (plan.md 18): a stone hearth and
// chimney under a lean-to, a glowing fire and an anvil out front.
export function drawForge(x: Ctx, p: Point, s: number, t: number): void {
  const q = (dx: number, dy: number): Point => ({ x: p.x + dx * s, y: p.y + dy * s });
  sunShadow(x, p.x, p.y + 2.4 * s, s, 13, 4.2, .32, 6);
  poly(x, [q(-11, 3), q(-1, 3), q(-1, -9), q(-11, -7)], "#7d7f7a");
  poly(x, [q(-9.5, -7), q(-5.5, -7.8), q(-5.5, -18), q(-9.5, -17)], "#8a8f93");
  poly(x, [q(-8.6, 2.4), q(-3.4, 2.4), q(-4, -3.6), q(-8, -3.6)], "#241c14");
  const glow = 0.8 + Math.sin(t * 8) * 0.2;
  ell(x, p.x - 6 * s, p.y + 0.4 * s, 2 * s * glow, 1.6 * s * glow, "#ff8a2a");
  ell(x, p.x - 6 * s, p.y + 0.8 * s, 1 * s, 0.8 * s, "#ffd36b");
  for (const dx of [0, 10]) line(x, q(dx, 3), q(dx, -8), "#6b4a2e", 1.4 * s);
  poly(x, [q(-1, -11), q(12.5, -7), q(12.5, -5.4), q(-1, -9)], "#5d4028");
  roofRows(x, q(-1, -9), q(12.5, -5.4), q(-1, -11), q(12.5, -7), s, "rgba(30,20,10,.55)", 2);
  warmWindow(x, [q(-10.2, -5.6), q(-8.2, -5.9), q(-8.2, -8.6), q(-10.2, -8.3)], s);
  poly(x, [q(3.4, -2.4), q(9.6, -2.4), q(8, -0.8), q(5, -0.8)], "#3b3f44");
  poly(x, [q(5.4, -0.8), q(7.6, -0.8), q(8.4, 3), q(4.6, 3)], "#2b2e32");
}

// The spyglass on the lookout platform (plan.md 20, RN-4).
export function drawGlass(x: Ctx, p: Point, s: number): void {
  const q = (dx: number, dy: number): Point => ({ x: p.x + dx * s, y: p.y + dy * s });
  line(x, q(1, -21), q(1.5, -25), "#5a3d26", 1 * s);
  line(x, q(-1.5, -24.4), q(6.5, -27), "#c9a045", 2.4 * s);
  line(x, q(6, -26.8), q(8, -27.5), "#7fa8c4", 2.8 * s);
}

function drawCookpot(x: Ctx, p: Point, s: number): void {
  sunShadow(x, p.x, p.y + 2.2 * s, s, 7.5, 2.8, .3, 6);
  for (const dx of [-5, 0, 5]) ell(x, p.x + dx * s, p.y + 1.6 * s, 2 * s, 1.4 * s, "#8a8f93");
  ell(x, p.x, p.y - 2.4 * s, 6 * s, 4.6 * s, "#9a5a3c");
  ell(x, p.x, p.y - 6 * s, 4.6 * s, 1.8 * s, "#b9774f");
  ell(x, p.x, p.y - 6 * s, 3.4 * s, 1.2 * s, "#3a2418");
}

function drawBarrier(x: Ctx, p: Point, s: number, gate: boolean): void {
  const q = (dx: number, dy: number): Point => ({ x: p.x + dx * s, y: p.y + dy * s });
  sunShadow(x, p.x, p.y + 2.4 * s, s, 9, 3, .3, 6);
  for (const dx of gate ? [-7, 7] : [-7, -3.5, 0, 3.5, 7]) {
    poly(x, [q(dx - 1.7, 3), q(dx + 1.7, 3), q(dx + 1.7, -9), q(dx, -12), q(dx - 1.7, -9)], "#7a5632");
  }
  line(x, q(-8, -3), q(8, -3), "#4a2e16", 1.6 * s);
  if (gate) {
    line(x, q(-7, -7), q(7, 1), "#a9825a", 1.4 * s);
    line(x, q(-7, 1), q(7, -7), "#a9825a", 1.4 * s);
  }
}
