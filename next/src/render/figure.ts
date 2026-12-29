// The hero figure, ported from the old view/iso/figures.js drawPlayer and
// view/iso/overlays.js ring (S1-T6). Slice 1 needs only the idle and walk
// poses; the work poses, tools and the dog return with the slices that add
// those actions. Dynamic only, never cached. Same colours and proportions
// as the old castaway: red shirt, brown trousers, dark hair.
import type { IsoView, Point } from "./iso.ts";
import { diamond, toScreen } from "./iso.ts";
import type { Ctx } from "./paint.ts";
import { ell, poly, pt, shade, up } from "./paint.ts";
import type { PoseName, PoseNumbers } from "./action-poses.ts";
import { drawProp, workNumbers } from "./action-poses.ts";

// Walk, idle, or a work pose per action kind (action-poses.ts, todo #11).
export type HeroPose = PoseName;

// Every pose is a few numbers over time: a bob, a lean, where each hand is.
// t is seconds.
export function poseOf(pose: HeroPose, t: number): PoseNumbers {
  if (pose !== "walk" && pose !== "idle") return workNumbers(pose, t);
  if (pose === "walk") {
    const swing = Math.sin(t * 9) * 3.3;
    return {
      bob: Math.abs(Math.sin(t * 9)) * 2.3,
      lean: Math.sin(t * 9) * 0.9,
      swing,
      handL: [-4.7, -4.9 - swing * 0.55],
      handR: [4.7, -4.9 + swing * 0.55],
    };
  }
  // Idle: breath, the odd glance about.
  const glance = Math.sin(t * 0.45) > 0.86 ? 1 : Math.sin(t * 0.45) < -0.86 ? -1 : 0;
  return {
    bob: Math.sin(t * 2) * 0.45,
    lean: glance * 0.55,
    swing: 0,
    handL: [-4.7, -4.9],
    handR: [4.7, -4.9],
  };
}

// Draw the castaway with his feet at p (world px), at sprite scale s
// (1 = the old 32px tile). facing flips the figure left/right so he walks
// toward where he is going: screen-right movement faces right.
export interface HeroClothes { body: string; cap: string | null }

export function drawHero(
  x: Ctx, p: Point, s: number, t: number, pose: HeroPose, facing: number,
  clothes: HeroClothes = { body: "#d9573f", cap: null },
): void {
  const { bob, lean, swing, handL, handR } = poseOf(pose, t);
  // Screen x direction of travel: i axis runs down-right, j down-left.
  const flip = Math.cos(facing) - Math.sin(facing) < 0 ? -1 : 1;
  const q = (dx: number, dy: number): Point => pt(p, s, dx * flip, dy);
  ell(x, p.x, p.y + 1.4 * s, 6 * s, 2.6 * s, "rgba(0,0,0,.35)");
  const hipY = -4.6 - bob;
  for (const side of [-1, 1]) { // legs and feet
    const lx = side * 1.7 + (side < 0 ? swing : -swing);
    poly(x, [q(lx - 1.15, hipY), q(lx + 1.15, hipY), q(lx + 1, 0.6), q(lx - 1, 0.6)], "#5a4a3a");
    ell(x, p.x + (lx + 0.7) * flip * s, p.y + 0.9 * s, 1.5 * s, 0.8 * s, "#3a2e22");
  }
  const shY = hipY - 5.6;
  const headY = shY - 3.2; // shoulder and head heights, leaning with the work
  const arm = (side: number, hand: [number, number]): void => {
    poly(x, [
      q(lean + side * 2.7, shY + 0.3), q(lean + side * 4.1, shY + 1),
      q(hand[0] + 0.75, hand[1]), q(hand[0] - 0.75, hand[1]),
    ], "#f0cfa0");
  };
  arm(-1, handL);
  arm(1, handR);
  const shirt = clothes.body;
  poly(x, [q(-3.6, hipY + 0.8), q(3.6, hipY + 0.8), q(lean + 2.9, shY), q(lean - 2.9, shY)], shirt);
  poly(x, [q(0, hipY + 0.8), q(3.6, hipY + 0.8), q(lean + 2.9, shY), q(lean, shY)], shade(shirt, 0.86));
  poly(x, [q(-3.6, hipY + 0.8), q(3.6, hipY + 0.8), q(3.5, hipY - 0.1), q(-3.5, hipY - 0.1)], "#4a3826"); // belt
  ell(x, p.x + lean * flip * s, p.y + headY * s, 3.3 * s, 3.4 * s, "#f0cfa0");
  poly(x, [q(lean - 3.3, headY - 0.8), q(lean + 3.3, headY - 0.8), q(lean + 2.2, headY - 3.5), q(lean - 2.2, headY - 3.5)], "#4a3220");
  if (clothes.cap) { // hide cap over the hair
    poly(x, [q(lean - 3.5, headY - 1.4), q(lean + 3.5, headY - 1.4),
      q(lean + 2.4, headY - 4.2), q(lean - 2.4, headY - 4.2)], clothes.cap);
    ell(x, p.x + (lean + 3.4) * flip * s, p.y + (headY - 1.2) * s, 1.6 * s, 0.6 * s, clothes.cap);
  }
  const blink = t % 3.7 < 0.12;
  for (const side of [-1, 1]) {
    ell(x, p.x + (lean + side * 1.15) * flip * s, p.y + (headY + 0.2) * s, 0.42 * s, (blink ? 0.1 : 0.55) * s, "#33261a");
  }
  drawProp(x, q, s, t, pose, handL, handR);
}

// Outline of the tile the hero stands on, breathing gently (old ring).
export function drawRing(
  x: Ctx, v: IsoView, rows: string[], i: number, j: number, color = "#e8b04a", t = 0,
): void {
  const o = toScreen(v, 0, 0);
  const u = up(rows, i, j);
  const d = diamond(i, j, v.tw, v.th);
  const k = 1 + Math.sin(t * 2.4) * 0.03;
  const mx = ((d[1] as Point).x + (d[3] as Point).x) / 2;
  const my = ((d[0] as Point).y + (d[2] as Point).y) / 2;
  x.beginPath();
  d.forEach((corner, n) => {
    const px = o.x + mx + (corner.x - mx) * k;
    const py = o.y - u + my + (corner.y - my) * k;
    if (n) x.lineTo(px, py);
    else x.moveTo(px, py);
  });
  x.closePath();
  x.strokeStyle = color;
  x.lineWidth = 2;
  x.stroke();
}

// A small pulsing diamond where the hero is walking to, so a tap answers at
// once even before he sets off.
export function drawTargetMarker(x: Ctx, p: Point, s: number, t: number): void {
  const r = (5 + Math.sin(t * 5) * 1.2) * s;
  x.beginPath();
  x.moveTo(p.x, p.y - r * 0.5);
  x.lineTo(p.x + r, p.y);
  x.lineTo(p.x, p.y + r * 0.5);
  x.lineTo(p.x - r, p.y);
  x.closePath();
  x.strokeStyle = "rgba(232,176,74,.9)";
  x.lineWidth = 1.6 * s;
  x.stroke();
  ell(x, p.x, p.y, 1.4 * s, 0.8 * s, "rgba(232,176,74,.9)");
}

// Companions get only a small shirt-colour dot over the head (todo #9):
// the big name pill covered the world. Names live in the Party sheet.
export function drawPartyDot(x: Ctx, p: Point, s: number, color: string): void {
  ell(x, p.x, p.y - 22 * s, 2.6 * s, 2.6 * s, "rgba(10,18,14,.72)");
  ell(x, p.x, p.y - 22 * s, 1.8 * s, 1.8 * s, color);
}

// A newcomer's name tag over their head (Slice 4): a dark pill
// with a colour chip matching their shirt, so the party reads at
// phone size. Text is measured when the canvas supports it.
const nameWidthCache = new Map<string, number>();

export function drawNameTag(
  x: Ctx, p: Point, s: number, name: string, color: string,
): void {
  const fontPx = Math.max(7, 8 * s);
  x.font = `700 ${fontPx}px sans-serif`;
  const cacheKey = `${fontPx}|${name}`;
  let measured = nameWidthCache.get(cacheKey);
  if (measured === undefined) {
    if (nameWidthCache.size > 64) nameWidthCache.clear();
    measured = typeof x.measureText === "function" ? x.measureText(name).width : name.length * fontPx * 0.6;
    nameWidthCache.set(cacheKey, measured);
  }
  const w = measured + 12 * s;
  const h = 11 * s;
  const left = p.x - w / 2;
  const top = p.y - 27 * s;
  x.beginPath();
  if (typeof x.roundRect === "function") x.roundRect(left, top, w, h, h / 2);
  else x.rect(left, top, w, h);
  x.fillStyle = "rgba(10,18,14,.72)";
  x.fill();
  ell(x, left + 5.5 * s, top + h / 2, 2.4 * s, 2.4 * s, color);
  x.fillStyle = "#f0e7d3";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(name, p.x + 3 * s, top + h / 2 + 0.5 * s);
}
