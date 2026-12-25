// Dog, predator and trap painting (S3-T5): small code-drawn figures
// in the dynamic layer, culled by the renderer like animals. The
// predator reads as a dark shape with shining eyes at night; the
// dog is a lean brown hound; traps are markers on the ground (a
// snare loop, a woven fish trap) with a glint when they have sat
// long enough to likely hold something. Deterministic in t.
import type { Point } from "./iso.ts";
import type { Ctx } from "./paint.ts";
import { ell, ells, line, lines, poly, polys, pt } from "./paint.ts";

export function drawDog(x: Ctx, p: Point, s: number, t: number, heading: number): void {
  const flip = Math.cos(heading) - Math.sin(heading) < 0 ? -1 : 1;
  const q = (dx: number, dy: number): Point => pt(p, s, dx * flip, dy);
  const wag = Math.sin(t * 7 + p.x) * 1.6;
  const trot = Math.sin(t * 8 + p.x) * 0.8;
  ell(x, p.x, p.y + 1.2 * s, 5.6 * s, 2.2 * s, "rgba(0,0,0,.3)");
  polys(x, [-3.4, -2, 2.2, 3.6].map((dx, n) =>
    [q(dx, -3), q(dx + 1.1, -3), q(dx + 0.8 + (n % 2 ? trot : -trot), 1.4), q(dx - 0.2 + (n % 2 ? trot : -trot), 1.4)]),
    "#6e4f30");
  // Tail up, wagging.
  line(x, q(-5, -5.4), q(-7.4, -8 + wag), "#7d5a36", 1.6 * s);
  ell(x, p.x, p.y - 4.2 * s, 5.4 * s, 3.1 * s, "#8a653c");
  ell(x, p.x - 1 * flip * s, p.y - 5.2 * s, 3.2 * s, 1.7 * s, "#9a7448");
  // Head, snout, floppy ear, eye.
  ell(x, p.x + 5.6 * flip * s, p.y - 6.4 * s, 2.3 * s, 1.9 * s, "#8a653c");
  ell(x, p.x + 7.6 * flip * s, p.y - 5.6 * s, 1.5 * s, 1 * s, "#6e4f30");
  ell(x, p.x + 8.6 * flip * s, p.y - 5.9 * s, 0.55 * s, 0.5 * s, "#241a12");
  poly(x, [q(4.4, -8), q(6, -8.2), q(5.2, -4.8)], "#5d4026");
  ell(x, p.x + 6.2 * flip * s, p.y - 6.8 * s, 0.42 * s, 0.48 * s, "#241a12");
}

export function drawPredator(
  x: Ctx, p: Point, s: number, t: number, heading: number, chasing: boolean, winding = false,
): void {
  // About to bite (new play): a red ring underfoot warns him to dodge.
  if (winding) ell(x, p.x, p.y + 1.4 * s, 11 * s, 4.6 * s, "rgba(220,60,40,.55)");
  const flip = Math.cos(heading) - Math.sin(heading) < 0 ? -1 : 1;
  const q = (dx: number, dy: number): Point => pt(p, s, dx * flip, dy);
  const lunge = chasing ? Math.sin(t * 10 + p.x) * 0.7 : Math.sin(t * 2 + p.x) * 0.3;
  ell(x, p.x, p.y + 1.4 * s, 7 * s, 2.7 * s, "rgba(0,0,0,.45)");
  // Legs mid-stride, low dark body, raised hackles.
  polys(x, [-4.4, -2.6, 2.8, 4.6].map((dx, n) =>
    [q(dx, -3.6), q(dx + 1.3, -3.6), q(dx + 0.9 + (n % 2 ? lunge : -lunge), 1.6), q(dx - 0.2 + (n % 2 ? lunge : -lunge), 1.6)]),
    "#23202a");
  poly(x, [q(-6.4, -5.6), q(-9, -3.4 + lunge), q(-5.6, -3.8)], "#2c2836"); // tail
  ell(x, p.x, p.y - 5 * s, 6.6 * s, 3.8 * s, "#322e3e");
  polys(x, [0, 1, 2, 3, 4].map((n) =>
    [q(-4 + n * 2, -8.2), q(-3 + n * 2, -10.2), q(-2 + n * 2, -8.2)]), "#23202a"); // hackles
  // Head low, ears back, pale muzzle, shining eyes.
  ell(x, p.x + 6.8 * flip * s, p.y - 6.2 * s, 2.7 * s, 2.2 * s, "#38334a");
  poly(x, [q(8.4, -6.8), q(11.4, -5.4), q(8.4, -4.4)], "#4a445e");
  polys(x, [
    [q(5, -8), q(4.2, -10.6), q(6.6, -8.4)],
    [q(7, -8.2), q(7.4, -10.8), q(8.6, -8.2)],
  ], "#23202a");
  const glow = chasing ? 0.95 : 0.75;
  ells(x, [6.2, 8].map((dx): [number, number, number, number] =>
    [p.x + dx * flip * s, p.y - 6.8 * s, 0.62 * s, 0.62 * s]),
    `rgba(255,214,90,${glow})`);
  ells(x, [6.2, 8].map((dx): [number, number, number, number] =>
    [p.x + dx * flip * s, p.y - 6.8 * s, 1.15 * s, 1.15 * s]),
    "rgba(255,190,60,.18)");
  if (chasing) {
    // Bared teeth under the muzzle.
    polys(x, [0, 1, 2].map((n) =>
      [q(9 + n * 0.9, -4.6), q(9.45 + n * 0.9, -3.4), q(9.9 + n * 0.9, -4.6)]), "#e8e2d0");
  }
}

export function drawTrap(
  x: Ctx, p: Point, s: number, t: number, kind: string, satShare: number,
): void {
  ell(x, p.x, p.y + 1 * s, 5.4 * s, 2 * s, "rgba(0,0,0,.28)");
  if (kind === "fishtrap") {
    // Woven cone basket on the bank.
    poly(x, [pt(p, s, -5, 0.8), pt(p, s, 5, 0.8), pt(p, s, 2.4, -4.6), pt(p, s, -2.4, -4.6)], "#a8844e");
    lines(x, [-3.6, -1.2, 1.2, 3.6].map((dx): [Point, Point] =>
      [pt(p, s, dx, 0.8), pt(p, s, dx * 0.55, -4.6)]), "#7d5f34", 0.9 * s);
    lines(x, [[pt(p, s, -4.2, -1.4), pt(p, s, 4.2, -1.4)],
      [pt(p, s, -3.2, -3.2), pt(p, s, 3.2, -3.2)]], "#7d5f34", 0.9 * s);
    ell(x, p.x, p.y - 4.6 * s, 2.4 * s, 1 * s, "#5d4026");
  } else {
    // Snare: bent sapling, cord loop on the ground, trigger stick.
    line(x, pt(p, s, -4.6, 1), pt(p, s, -3.4, -7.6), "#6e4f30", 1.5 * s);
    line(x, pt(p, s, -3.4, -7.6), pt(p, s, 1.6, -2.4), "rgba(232,220,190,.85)", 0.8 * s);
    x.beginPath();
    x.ellipse(p.x + 1.8 * s, p.y + 0.4 * s, 3.6 * s, 1.5 * s, 0, 0, Math.PI * 2);
    x.strokeStyle = "rgba(232,220,190,.9)";
    x.lineWidth = 1 * s;
    x.stroke();
    line(x, pt(p, s, 1.6, -2.4), pt(p, s, 3.4, 0.6), "#8a653c", 1.1 * s);
    ell(x, p.x - 4.6 * s, p.y + 1 * s, 1.4 * s, 0.9 * s, "#7a7d76");
  }
  if (satShare > 0.5) {
    const bob = Math.sin(t * 2.6 + p.x) * 0.7 * s;
    ell(x, p.x, p.y - 9 * s + bob, 1.1 * s, 1.1 * s, "rgba(232,176,74,.9)");
  }
}
