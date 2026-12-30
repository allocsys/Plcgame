// The hero figure, ported from the old view/iso/figures.js drawPlayer and
// view/iso/overlays.js ring (S1-T6). Four-direction walk (front dirs
// show the face, back dirs hair and shirt back), bob/lean, work poses
// with tools (action-poses.ts). Dynamic only, never cached, and the
// draw allocates nothing per person (scratch pose/point, scalar quads).
// Same colours and proportions as the old castaway.
import type { IsoView, Point } from "./iso.ts";
import { diamond, toScreen } from "./iso.ts";
import type { Ctx } from "./paint.ts";
import { ell, shade, up } from "./paint.ts";
import type { PoseName, PoseNumbers } from "./action-poses.ts";
import { drawProp, fillWorkNumbers, newPose } from "./action-poses.ts";
import { dirOf, flipOf, isFront, walkPhase } from "./people-anim.ts";

// Walk, idle, or a work pose per action kind (action-poses.ts, todo #11).
export type HeroPose = PoseName;

// Every pose is a few numbers over time: a bob, a lean, where each hand is.
// t is seconds. fillPose writes into a caller-owned record (the draw
// hot path reuses one scratch pose per figure -- no per-frame pose
// allocation); poseOf is the allocating wrapper for tests/one-offs.
// phase seeds the walk cycle per figure so neighbours do not march in
// lockstep (people-anim walkPhase); 0 keeps the plain cycle.
export function fillPose(
  pose: HeroPose, t: number, into: PoseNumbers, phase = 0,
): PoseNumbers {
  if (pose !== "walk" && pose !== "idle") return fillWorkNumbers(pose, t, into);
  if (pose === "walk") {
    const ph = t * 9 + phase;
    const swing = Math.sin(ph) * 3.3;
    into.bob = Math.abs(Math.sin(ph)) * 2.3;
    // Forward lean into the stride plus a sway with each step; local
    // +x is the way he faces, so this leans into travel in every dir.
    into.lean = 0.9 + Math.sin(ph) * 0.35;
    into.swing = swing;
    into.stance = 1.7;
    into.handL[0] = -4.7;
    into.handL[1] = -4.9 - swing * 0.55;
    into.handR[0] = 4.7;
    into.handR[1] = -4.9 + swing * 0.55;
    return into;
  }
  // Idle: breath, the odd glance about.
  const glance = Math.sin(t * 0.45) > 0.86 ? 1 : Math.sin(t * 0.45) < -0.86 ? -1 : 0;
  into.bob = Math.sin(t * 2) * 0.45;
  into.lean = glance * 0.55;
  into.swing = 0;
  into.stance = 1.7;
  into.handL[0] = -4.7;
  into.handL[1] = -4.9;
  into.handR[0] = 4.7;
  into.handR[1] = -4.9;
  return into;
}

export function poseOf(pose: HeroPose, t: number): PoseNumbers {
  return fillPose(pose, t, newPose());
}

// Draw the castaway with his feet at p (world px), at sprite scale s
// (1 = the old 32px tile). facing flips the figure left/right so he walks
// toward where he is going: screen-right movement faces right.
export interface HeroClothes { body: string; cap: string | null }

// Scratch pose + point reused by every figure draw: the hot path
// allocates no pose records, point objects or point arrays per person.
// q reads into numbers at each call site before the next q call.
const scratchPose = newPose();
const scratchPt: Point = { x: 0, y: 0 };
let shadeFor = "";
let shadeOut = "";

export function drawHero(
  x: Ctx, p: Point, s: number, t: number, pose: HeroPose, facing: number,
  clothes: HeroClothes = { body: "#d9573f", cap: null },
): void {
  const dir = dirOf(facing);
  const front = isFront(dir);
  const flip = flipOf(dir);
  const phase = pose === "walk" ? walkPhase(0, p.x, p.y) : 0;
  const n = fillPose(pose, t, scratchPose, phase);
  const bob = n.bob;
  const lean = n.lean;
  const swing = n.swing;
  const q = (dx: number, dy: number): Point => {
    scratchPt.x = p.x + dx * flip * s;
    scratchPt.y = p.y + dy * s;
    return scratchPt;
  };
  // One quad in sprite units, scalar locals only.
  const quad = (ax: number, ay: number, bx: number, by: number,
    cx: number, cy: number, dx: number, dy: number, fill: string): void => {
    x.beginPath();
    x.moveTo(p.x + ax * flip * s, p.y + ay * s);
    x.lineTo(p.x + bx * flip * s, p.y + by * s);
    x.lineTo(p.x + cx * flip * s, p.y + cy * s);
    x.lineTo(p.x + dx * flip * s, p.y + dy * s);
    x.closePath();
    x.fillStyle = fill;
    x.fill();
  };
  ell(x, p.x, p.y + 1.4 * s, 6 * s, 2.6 * s, "rgba(0,0,0,.35)");
  const hipY = -4.6 - bob;
  const walking = pose === "walk";
  const stride = walking ? Math.sin(t * 9 + phase) : 0;
  for (let side = -1; side <= 1; side += 2) { // legs and feet
    // Walk: legs swing along the stride and the trailing foot lifts;
    // front/back dirs swing narrower (toward/away) than the old
    // side-on swing. Work/idle: feet planted at the pose stance, the
    // lead foot a step toward the work when the stance is wide.
    const step = walking ? (side < 0 ? swing : -swing) * 0.62 : 0;
    const lx = side * n.stance + step;
    const lift = walking ? Math.max(0, side < 0 ? stride : -stride) * 1.15 : 0;
    const footY = 0.6 - lift;
    const lead = !walking && n.stance > 2 && side > 0 ? 1.1 : 0;
    quad(lx - 1.15, hipY, lx + 1.15, hipY,
      lx + lead + 1, footY, lx + lead - 1, footY, front ? "#5a4a3a" : "#4c3e30");
    ell(x, p.x + (lx + lead + 0.7) * flip * s, p.y + (footY + 0.3) * s,
      1.5 * s, 0.8 * s, "#3a2e22");
  }
  const shY = hipY - 5.6;
  // Head rides the bob with a small counter-sway on the stride.
  const headY = shY - 3.2 + (walking ? Math.sin(t * 18 + phase * 2) * 0.18 : 0);
  const arm = (side: number, hand: [number, number]): void => {
    quad(lean + side * 2.7, shY + 0.3, lean + side * 4.1, shY + 1,
      hand[0] + 0.75, hand[1], hand[0] - 0.75, hand[1],
      front ? "#f0cfa0" : "#dfb98c");
  };
  arm(-1, n.handL);
  arm(1, n.handR);
  const shirt = clothes.body;
  if (shadeFor !== shirt) { shadeFor = shirt; shadeOut = shade(shirt, 0.86); }
  quad(-3.6, hipY + 0.8, 3.6, hipY + 0.8, lean + 2.9, shY, lean - 2.9, shY, shirt);
  // Side shade on the trailing half; from behind the whole back is the
  // darker tone, so away-facing reads at a glance.
  if (front) {
    quad(0, hipY + 0.8, 3.6, hipY + 0.8, lean + 2.9, shY, lean, shY, shadeOut);
    quad(-3.6, hipY + 0.8, 3.6, hipY + 0.8, 3.5, hipY - 0.1, -3.5, hipY - 0.1, "#4a3826"); // belt
  } else {
    quad(-3.6, hipY + 0.8, 3.6, hipY + 0.8, lean + 2.9, shY, lean - 2.9, shY, shadeOut);
  }
  ell(x, p.x + lean * flip * s, p.y + headY * s, 3.3 * s, 3.4 * s,
    front ? "#f0cfa0" : "#4a3220");
  if (front) {
    quad(lean - 3.3, headY - 0.8, lean + 3.3, headY - 0.8,
      lean + 2.2, headY - 3.5, lean - 2.2, headY - 3.5, "#4a3220");
  } else {
    // Hair covers the back of the head down to the shoulders.
    quad(lean - 3.3, headY + 1.6, lean + 3.3, headY + 1.6,
      lean + 2.2, headY - 3.5, lean - 2.2, headY - 3.5, "#4a3220");
  }
  if (clothes.cap) { // hide cap over the hair; brim leads the facing
    quad(lean - 3.5, headY - 1.4, lean + 3.5, headY - 1.4,
      lean + 2.4, headY - 4.2, lean - 2.4, headY - 4.2, clothes.cap);
    ell(x, p.x + (lean + 3.4) * flip * s, p.y + (headY - 1.2) * s,
      1.6 * s, 0.6 * s, clothes.cap);
  }
  if (front) {
    const blink = t % 3.7 < 0.12;
    for (let side = -1; side <= 1; side += 2) {
      // Eyes shifted toward travel: he looks where he is going.
      ell(x, p.x + (lean + side * 1.15 + 0.35) * flip * s, p.y + (headY + 0.2) * s,
        0.42 * s, (blink ? 0.1 : 0.55) * s, "#33261a");
    }
  }
  drawProp(x, q, s, t, pose, n.handL, n.handR);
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
