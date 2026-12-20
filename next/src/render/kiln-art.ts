// The kiln (plan.md 16, rung 2): a squat dome of fired brick with a
// firebox mouth and a vent, painted like the other camp buildings.

import type { Point } from "./iso.ts";
import type { Ctx } from "./paint.ts";
import { ell, line, poly } from "./paint.ts";

export function drawKiln(x: Ctx, p: Point, s: number, t: number): void {
  const q = (dx: number, dy: number): Point => ({ x: p.x + dx * s, y: p.y + dy * s });
  ell(x, p.x, p.y + 2.4 * s, 11 * s, 3.8 * s, "rgba(0,0,0,.3)");
  poly(x, [q(-8, 2), q(-7, -6), q(-3, -10), q(3, -10), q(7, -6), q(8, 2)], "#b5654a");
  poly(x, [q(-8, 2), q(-7, -6), q(-5, -6), q(-5.5, 2)], "#8e4b36");
  for (const dy of [-6.5, -2.5]) line(x, q(-7.4, dy), q(7.4, dy), "rgba(80,40,28,.45)", 0.8 * s);
  poly(x, [q(-3, 2), q(-3, -2), q(0, -3.6), q(3, -2), q(3, 2)], "#2b1d18");
  const glow = 0.45 + 0.2 * Math.sin(t * 5);
  ell(x, p.x, p.y - 0.2 * s, 1.8 * s, 1.1 * s, `rgba(255,150,50,${glow.toFixed(2)})`);
  poly(x, [q(-1.6, -10), q(-1.2, -13.4), q(1.2, -13.4), q(1.6, -10)], "#7c4130");
  ell(x, p.x, p.y - 13.8 * s, 1.5 * s, 0.7 * s, "rgba(60,60,60,.55)");
}
