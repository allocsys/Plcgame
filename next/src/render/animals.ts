// Animal painting (S3-T2): code-drawn figures per species in the
// dynamic layer, ported from the old view/iso/animals.js silhouettes
// and colours (deer/boar/goat graze, crabs scuttle, snakes coil,
// turtles plod, birds hop by the nest, shoals ripple). Culled to
// the viewport by the renderer and capped at spawn, so the frame
// cost is a handful of small shapes. Deterministic in t + position.

import type { Point } from "./iso.ts";
import type { Ctx } from "./paint.ts";
import { ell, ells, line, lines, poly, polys, pt, shade } from "./paint.ts";

export function drawAnimal(x: Ctx, p: Point, s: number, kind: string, t: number, winding = false): void {
  // About to charge (new play): the same red ring as the wolf.
  if (winding) ell(x, p.x, p.y + 1.4 * s, 11 * s, 4.6 * s, "rgba(220,60,40,.55)");
  if (kind === "fish") {
    const leap = (t * 0.23 + (p.x % 5) * 0.17) % 1;
    if (leap < 0.16) {
      const k = leap / 0.16;
      const jx = p.x + (k - 0.5) * 13 * s;
      const jy = p.y - Math.sin(k * Math.PI) * 7 * s;
      ell(x, jx, jy, 3.4 * s, 1.7 * s, "#a8dcea");
      poly(x, [pt({ x: jx, y: jy }, s, -3.2, 0), pt({ x: jx, y: jy }, s, -5.6, -2), pt({ x: jx, y: jy }, s, -5.6, 2)], "#7ab8d4");
      ell(x, jx + 1.8 * s, jy - 0.4 * s, 0.45 * s, 0.45 * s, "#1d3442");
    }
    for (const [dx, dy] of [[-4, -1], [4, 2]] as [number, number][]) {
      const ph = (t * 0.5 + (dx + 4) * 0.09) % 1;
      x.beginPath();
      x.ellipse(p.x + dx * s, p.y + dy * s, (3 + ph * 5) * s, (1.2 + ph * 2) * s, 0, 0, Math.PI * 2);
      x.strokeStyle = `rgba(200,235,250,${(0.55 * (1 - ph)).toFixed(3)})`;
      x.lineWidth = 1 * s;
      x.stroke();
      poly(x, [pt(p, s, dx - 3, dy), pt(p, s, dx + 2, dy - 2.4), pt(p, s, dx + 2, dy + 2)], "#a8dcea");
    }
    return;
  }
  if (kind === "crab") {
    const scuttle = Math.sin(t * 2.2 + p.x) * 2.4;
    const snap = Math.sin(t * 6 + p.x) > 0.6 ? 1 : 0;
    ell(x, p.x + scuttle * s, p.y + 1.4 * s, 5 * s, 1.8 * s, "rgba(0,0,0,.28)");
    const legs: [Point, Point][] = [];
    for (const side of [-1, 1]) {
      for (let n = 0; n < 3; n++) {
        legs.push([pt(p, s, scuttle + side * 3.4, -0.6 + n * 0.9), pt(p, s, scuttle + side * (6 + n * 0.7), 1.8 + n * 0.5)]);
      }
    }
    lines(x, legs, "#a83e2a", 1.1 * s);
    ells(x, [-1, 1].map((side): [number, number, number, number] =>
      [p.x + (scuttle + side * 5.6) * s, p.y - (3.4 + snap) * s, 2 * s, 1.6 * s]), "#c2543f");
    ell(x, p.x + scuttle * s, p.y - 1.6 * s, 4.2 * s, 2.6 * s, "#c2543f");
    ell(x, p.x + (scuttle - 1.2) * s, p.y - 2.6 * s, 2.2 * s, 1.2 * s, "#d96a4a");
    return;
  }
  if (kind === "snake") {
    const sway = Math.sin(t * 2.6 + p.x);
    ell(x, p.x, p.y + 1.6 * s, 6.4 * s, 2.2 * s, "rgba(0,0,0,.3)");
    for (let n = 0; n < 5; n++) {
      const cx = -5 + n * 2.4;
      const cy = -1 - Math.sin(n * 1.1 + t * 2.6 + p.x) * 0.9 - (n === 4 ? 2.2 : 0);
      ell(x, p.x + cx * s, p.y + cy * s, 2.5 * s, 1.7 * s, n % 2 ? "#5a6e35" : "#6e8440");
    }
    const hx = 6.4 + sway * 0.8;
    const hy = -5.4 + Math.sin(t * 1.8 + p.x) * 0.7;
    ell(x, p.x + hx * s, p.y + hy * s, 2.1 * s, 1.5 * s, "#6e8440");
    ell(x, p.x + (hx + 0.7) * s, p.y + (hy - 0.4) * s, 0.4 * s, 0.45 * s, "#1d2412");
    if (Math.sin(t * 3.4 + p.x) > 0.55) {
      line(x, pt(p, s, hx + 1.8, hy + 0.4), pt(p, s, hx + 4, hy + 0.7), "#c94a5a", 0.8 * s);
    }
    return;
  }
  if (kind === "turtle") {
    const bob = Math.sin(t * 1.7 + p.x) * 0.6;
    ell(x, p.x, p.y + 1.6 * s, 6.6 * s, 2.4 * s, "rgba(0,0,0,.3)");
    ells(x, ([[-4.6, 0.8], [3.8, 0.8], [-3.4, 2], [4.8, 2]] as [number, number][])
      .map(([dx, dy]): [number, number, number, number] => [p.x + dx * s, p.y + dy * s, 1.7 * s, 1.1 * s]), "#7a8a5a");
    ell(x, p.x + 6.6 * s, p.y + (-2.6 + bob) * s, 1.9 * s, 1.5 * s, "#8a9a68");
    ell(x, p.x, p.y - 2.8 * s, 6.2 * s, 3.9 * s, "#5d7040");
    ell(x, p.x - 0.8 * s, p.y - 4 * s, 4.2 * s, 2.4 * s, "#6e8448");
    ells(x, ([[-3, -3.4], [0, -4.6], [2.8, -3.2], [-1.4, -1.8], [1.6, -1.6]] as [number, number][])
      .map(([dx, dy]): [number, number, number, number] => [p.x + dx * s, p.y + dy * s, 1.3 * s, 0.95 * s]), "rgba(52,66,34,.65)");
    return;
  }
  if (kind === "bird") {
    const hop = Math.abs(Math.sin(t * 3 + p.x)) * 1.5;
    const flap = Math.sin(t * 9 + p.x) * 1.6;
    ell(x, p.x - 5.4 * s, p.y + 2.2 * s, 3.6 * s, 1.5 * s, "#8a6d46"); // nest
    ells(x, [-6.4, -4.6].map((dx): [number, number, number, number] =>
      [p.x + dx * s, p.y + 1.2 * s, 0.95 * s, 1.15 * s]), "#e8e2d0"); // eggs
    ell(x, p.x + 1.6 * s, p.y + 1.6 * s, 3.4 * s, 1.4 * s, "rgba(0,0,0,.28)");
    poly(x, [pt(p, s, -2.4, -5.4 - hop), pt(p, s, -6.2, -7.6 - hop + flap * 0.4), pt(p, s, -2.8, -3.6 - hop)], "#4a6e8a");
    ell(x, p.x + 1.4 * s, p.y - (4.6 + hop) * s, 3.9 * s, 2.9 * s, "#5d84a3");
    ell(x, p.x + 2.2 * s, p.y - (3.8 + hop) * s, 2.4 * s, 1.8 * s, "#d9e2e8");
    poly(x, [pt(p, s, -0.6, -6.4 - hop), pt(p, s, -3.4, -8.6 - hop - flap), pt(p, s, 1.6, -4.6 - hop)], "#4a6e8a");
    const hx = 5;
    const hy = -7.4 - hop;
    ell(x, p.x + hx * s, p.y + hy * s, 2 * s, 1.8 * s, "#5d84a3");
    poly(x, [pt(p, s, hx + 1.6, hy - 0.4), pt(p, s, hx + 4, hy + 0.5), pt(p, s, hx + 1.6, hy + 0.9)], "#e8a13a");
    ell(x, p.x + (hx + 0.6) * s, p.y + (hy - 0.5) * s, 0.42 * s, 0.45 * s, "#1d2a36");
    return;
  }
  // Deer, goat, boar: body, legs, head, species marks.
  const goat = kind === "goat";
  const deer = kind === "deer";
  const body = deer ? "#b98555" : goat ? "#b8b0a2" : "#4a3b35";
  const dark = deer ? "#9a6c42" : goat ? "#8f8676" : "#382b26";
  const graze = deer || goat ? Math.max(0, Math.sin(t * 0.7 + p.x)) * 2.2 : Math.sin(t * 1.3 + p.x) * 0.5;
  ell(x, p.x, p.y + 1.2 * s, 6.4 * s, 2.6 * s, "rgba(0,0,0,.3)");
  polys(x, [-4, -2.4, 2.6, 4.2].map((dx) =>
    [pt(p, s, dx, -3.4), pt(p, s, dx + 1.3, -3.4), pt(p, s, dx + 0.9, 1.6), pt(p, s, dx - 0.2, 1.6)]), dark);
  ell(x, p.x, p.y - 4.8 * s, 6 * s, 3.7 * s, body);
  ell(x, p.x - 1.4 * s, p.y - 6 * s, 3.6 * s, 2 * s, shade(body, 1.12));
  if (deer) {
    ells(x, ([[-2.6, -5.6], [0.4, -4.4], [-0.8, -6.8]] as [number, number][])
      .map(([dx, dy]): [number, number, number, number] => [p.x + dx * s, p.y + dy * s, 0.8 * s, 0.6 * s]),
      "rgba(240,225,195,.75)");
  }
  const hx = 6.2;
  const hy = (deer ? -8.6 : goat ? -7.4 : -5.2) + graze;
  poly(x, [pt(p, s, 3.4, -6.4), pt(p, s, hx - 1, hy + 1.6), pt(p, s, hx + 1.4, hy + 2.4), pt(p, s, 4.6, -3.6)], body);
  ell(x, p.x + hx * s, p.y + hy * s, 2.5 * s, 2.1 * s, body);
  ell(x, p.x + (hx + 2) * s, p.y + (hy + 0.8) * s, 1.2 * s, 0.95 * s, dark);
  ell(x, p.x + (hx + 0.6) * s, p.y + (hy - 0.5) * s, 0.42 * s, 0.5 * s, "#241a12");
  if (deer) {
    polys(x, [
      [pt(p, s, hx - 0.4, hy - 1.8), pt(p, s, hx - 1.4, hy - 6.4), pt(p, s, hx + 0.8, hy - 2)],
      [pt(p, s, hx + 0.8, hy - 1.8), pt(p, s, hx + 1.6, hy - 6), pt(p, s, hx + 1.9, hy - 1.8)],
    ], "#e6d3ac"); // antlers
    const wag = Math.sin(t * 5.4 + p.x) * 1.3;
    poly(x, [pt(p, s, -5.8, -6.4), pt(p, s, -7.4 + wag, -4.4), pt(p, s, -5.2, -4)], "#e6d3ac");
  } else if (goat) {
    poly(x, [pt(p, s, hx - 0.8, hy - 1.8), pt(p, s, hx - 3.2, hy - 5.2), pt(p, s, hx - 1.2, hy - 5.8), pt(p, s, hx + 0.6, hy - 2.2)], "#e6dcc4");
    poly(x, [pt(p, s, hx + 1.2, hy + 2), pt(p, s, hx + 2.2, hy + 4.6), pt(p, s, hx + 2.8, hy + 1.8)], dark); // beard
    const wag = Math.sin(t * 6.2 + p.x) * 1.1;
    poly(x, [pt(p, s, -5.8, -6.2), pt(p, s, -7 + wag, -8.2), pt(p, s, -4.8, -5.4)], dark);
  } else {
    poly(x, [pt(p, s, hx + 2.4, hy + 0.8), pt(p, s, hx + 4.2, hy - 0.8), pt(p, s, hx + 3, hy + 1.8)], "#eee6d2"); // tusk
    polys(x, [0, 1, 2, 3].map((n) =>
      [pt(p, s, -3 + n * 2.2, -8), pt(p, s, -2 + n * 2.2, -9.6), pt(p, s, -1 + n * 2.2, -8)]), dark); // bristles
  }
}
