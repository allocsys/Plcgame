// Dynamic entity painting (S2-T5): campfires and ground items, the
// things the static terrain layer does not draw. Trees, bushes, rocks,
// shore water and swamps are already in the static picture from their
// tile codes, so their entities draw nothing here: no double-draw, and
// the look and the perf gate stay as they were. Also the action
// progress ring over the hero (plan.md 6.4).

import type { Point } from "./iso.ts";
import { drawActionGlyph } from "./action-glyphs.ts";
import type { Ctx } from "./paint.ts";
import { ell, line, poly } from "./paint.ts";

// A campfire: stone ring, crossed logs, and when lit a flickering
// flame with a warm glow. fuelShare 0..1 shrinks the flame as the
// fire burns down; a dead fire is ash and charred logs. p is the
// ground point, s the sprite scale, t seconds.
export function drawCampfire(
  x: Ctx,
  p: Point,
  s: number,
  t: number,
  lit: boolean,
  fuelShare: number,
  signal = false,
): void {
  ell(x, p.x, p.y + 1.2 * s, 8 * s, 3 * s, "rgba(0,0,0,.28)");
  if (lit) {
    const glow = 15 * s * (0.9 + 0.1 * Math.sin(t * 7));
    ell(x, p.x, p.y - 2 * s, glow, glow * 0.42, "rgba(255,150,50,.16)");
    ell(x, p.x, p.y - 2 * s, glow * 0.55, glow * 0.24, "rgba(255,180,80,.20)");
  }
  // Ash bed and stone ring.
  ell(x, p.x, p.y, 6.4 * s, 2.6 * s, lit ? "#4a3428" : "#5c564e");
  for (let n = 0; n < 7; n++) {
    const a = (n / 7) * Math.PI * 2 + 0.4;
    const sx = p.x + Math.cos(a) * 7 * s;
    const sy = p.y + Math.sin(a) * 2.9 * s;
    ell(x, sx, sy, 1.7 * s, 1.2 * s, n % 2 ? "#8a8d88" : "#76786f");
    ell(x, sx - 0.4 * s, sy - 0.4 * s, 0.7 * s, 0.45 * s, "#a9aba2");
  }
  // Crossed logs.
  const log = lit ? "#6b4a2e" : "#3d3630";
  line(x, { x: p.x - 4.6 * s, y: p.y + 0.8 * s }, { x: p.x + 4.2 * s, y: p.y - 1.4 * s }, log, 2.2 * s);
  line(x, { x: p.x + 4.6 * s, y: p.y + 0.8 * s }, { x: p.x - 4.2 * s, y: p.y - 1.4 * s }, log, 2.2 * s);
  if (!lit) {
    ell(x, p.x, p.y - 0.6 * s, 2.6 * s, 1.1 * s, "#8d8578"); // cold ash
    return;
  }
  // Flame: three tongues, heights flickering out of phase, scaled by
  // the fuel left so a dying fire reads at a glance.
  const base = (0.55 + 0.65 * Math.max(0, Math.min(1, fuelShare))) * s;
  const tongue = (dx: number, h: number, w: number, color: string, phase: number): void => {
    const sway = Math.sin(t * 9 + phase) * 1.1 * base;
    poly(x, [
      { x: p.x + (dx - w) * base, y: p.y - 0.8 * s },
      { x: p.x + (dx + w) * base, y: p.y - 0.8 * s },
      { x: p.x + dx * base + sway, y: p.y - (0.8 + h) * base },
    ], color);
  };
  tongue(0, 11, 3.4, "rgba(230,110,40,.92)", 0);
  tongue(-2.2, 7.5, 2.2, "rgba(245,150,50,.92)", 2.1);
  tongue(2.2, 8.5, 2.2, "rgba(245,170,60,.92)", 4.2);
  tongue(0, 6, 1.7, "rgba(255,215,120,.95)", 1.3);
  // Signal fire: a tall smoke column ships can read (S6-T1 B).
  if (signal) {
    for (let n = 0; n < 5; n++) {
      const ph = (t * 0.16 + n / 5) % 1;
      ell(x, p.x + Math.sin(t * 0.9 + n * 1.7) * (1 + ph * 3) * s + ph * 5 * s,
        p.y - (12 + ph * 34) * s, (2 + ph * 4.4) * s, (1.6 + ph * 3.4) * s,
        `rgba(70,72,78,${(0.42 * (1 - ph)).toFixed(3)})`);
    }
  }
  // Embers rising.
  for (let n = 0; n < 3; n++) {
    const ph = (t * 0.45 + n / 3) % 1;
    ell(
      x,
      p.x + Math.sin(t * 3 + n * 2.4) * 2.4 * s,
      p.y - (4 + ph * 9) * s,
      0.55 * s * (1 - ph),
      0.55 * s * (1 - ph),
      `rgba(255,190,90,${(0.85 * (1 - ph)).toFixed(3)})`,
    );
  }
}

// A small bundle on the ground for a dropped item stack.
export function drawGroundItem(x: Ctx, p: Point, s: number, t: number): void {
  ell(x, p.x, p.y + 0.8 * s, 4.6 * s, 1.7 * s, "rgba(0,0,0,.25)");
  poly(x, [
    { x: p.x - 3.4 * s, y: p.y },
    { x: p.x, y: p.y - 3.6 * s },
    { x: p.x + 3.4 * s, y: p.y },
    { x: p.x, y: p.y + 1.4 * s },
  ], "#a8844e");
  poly(x, [
    { x: p.x - 3.4 * s, y: p.y },
    { x: p.x, y: p.y - 3.6 * s },
    { x: p.x, y: p.y + 1.4 * s },
  ], "#c9a86a");
  const bob = Math.sin(t * 2.6) * 0.7 * s;
  ell(x, p.x, p.y - 5.6 * s + bob, 1.1 * s, 1.1 * s, "rgba(232,176,74,.9)");
}

// The timed-action progress ring over the actor's head: a dark disc, a
// track, a gold arc filling clockwise from the top, and the action's
// pictogram in the middle (todo #10; a plain dot when it has none).
export function drawProgressRing(
  x: Ctx, p: Point, s: number, progress: number, actionId?: string,
): void {
  const cy = p.y - 20 * s;
  const r = 6 * s;
  ell(x, p.x, cy, r, r, "rgba(10,18,14,.72)");
  x.beginPath();
  x.arc(p.x, cy, r, 0, Math.PI * 2);
  x.strokeStyle = "rgba(10,18,14,.45)";
  x.lineWidth = 2 * s;
  x.stroke();
  const clamped = Math.max(0, Math.min(1, progress));
  if (clamped > 0) {
    x.beginPath();
    x.arc(p.x, cy, r, -Math.PI / 2, -Math.PI / 2 + clamped * Math.PI * 2);
    x.strokeStyle = "#e8b04a";
    x.lineWidth = 2 * s;
    x.lineCap = "round";
    x.stroke();
    x.lineCap = "butt";
  }
  if (!drawActionGlyph(x, p.x, cy, s, actionId)) ell(x, p.x, cy, 1 * s, 1 * s, "rgba(240,231,211,.9)");
}

// The rescue boat waiting offshore of the signal point.
export function drawRescueBoat(x: Ctx, p: Point, s: number, t: number): void {
  const bob = Math.sin(t * 1.8) * 0.8 * s;
  const y = p.y + bob;
  ell(x, p.x, y + 3.4 * s, 15 * s, 3.4 * s, "rgba(0,0,0,.3)");
  poly(x, [
    { x: p.x - 14 * s, y: y - 2 * s }, { x: p.x + 14 * s, y: y - 2 * s },
    { x: p.x + 9 * s, y: y + 3.6 * s }, { x: p.x - 9 * s, y: y + 3.6 * s },
  ], "#5d6e7a");
  poly(x, [
    { x: p.x - 14 * s, y: y - 2 * s }, { x: p.x + 14 * s, y: y - 2 * s },
    { x: p.x + 12 * s, y: y - 0.4 * s }, { x: p.x - 12 * s, y: y - 0.4 * s },
  ], "#7d8f9c");
  line(x, { x: p.x, y: y - 2 * s }, { x: p.x, y: y - 17 * s }, "#6b4a2e", 1.4 * s);
  poly(x, [
    { x: p.x, y: y - 17 * s }, { x: p.x + 7.6 * s, y: y - 4 * s },
    { x: p.x, y: y - 4 * s },
  ], "rgba(240,236,224,.95)");
}

// Sun glint off the signal mirror while flashing.
export function drawMirrorGlint(x: Ctx, p: Point, s: number, t: number): void {
  const cy = p.y - 24 * s;
  const r = (5 + Math.sin(t * 10) * 1.6) * s;
  ell(x, p.x, cy, r, r, "rgba(255,244,190,.85)");
  line(x, { x: p.x - r * 1.7, y: cy }, { x: p.x + r * 1.7, y: cy },
    "rgba(255,244,190,.8)", 1.2 * s);
  line(x, { x: p.x, y: cy - r * 1.7 }, { x: p.x, y: cy + r * 1.7 },
    "rgba(255,244,190,.8)", 1.2 * s);
}
