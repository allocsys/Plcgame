// Work poses and held props for the person figure (todo #11). One pose per
// glyph kind from action-glyphs.ts, so every timed action reads on the
// figure itself: swinging an axe, crouching to gather, hand to mouth to
// eat, bow drawn to hunt. Pure numbers over time (t is seconds) plus a
// few cheap shapes for the prop in the hand; figure.ts does the body.

import type { GlyphKind } from "./action-glyphs.ts";
import { glyphOf } from "./action-glyphs.ts";
import type { Point } from "./iso.ts";
import { hasTool, inHand } from "../rules/tools.ts";
import { bowReady } from "../sim/ranged.ts";
import type { ActorState } from "../sim/state.ts";
import type { Ctx } from "./paint.ts";
import { ell } from "./paint.ts";
import { strikeK } from "./people-anim.ts";

// "spear" and "grab" are hunting poses with no ring glyph of their own.
export type WorkKind = GlyphKind | "spear" | "grab";
export type PoseName = "walk" | "idle" | WorkKind;

// What he actually holds for a hunt: a drawn bow needs a bow and an arrow
// (todo #19: the hunt pose used to draw a bow out of thin air).
export interface Held { bow: boolean; spear: boolean }
export function heldOf(actor: ActorState): Held {
  return { bow: bowReady(actor), spear: hasTool(inHand(actor), "spear") };
}
export type Hand = [number, number];
export type Place = (dx: number, dy: number) => Point;

export interface PoseNumbers {
  bob: number;
  lean: number;
  swing: number;
  // Half the planted foot spread: wide for a chop, narrow standing.
  stance: number;
  handL: Hand;
  handR: Hand;
}

// One reused pose record for the render hot path: fill* writes into a
// caller-owned record so drawing a person allocates nothing. The
// allocating wrappers (workNumbers/poseOf) stay for tests and one-off
// callers; figure.ts draws from its own scratch via fillPose.
export const newPose = (): PoseNumbers =>
  ({ bob: 0, lean: 0, swing: 0, stance: 1.7, handL: [0, 0], handR: [0, 0] });

// The pose for what the actor is doing: walking wins, then the action's
// glyph kind, else standing about.
export function poseFor(moving: boolean, actionId?: string, held?: Held): PoseName {
  if (moving) return "walk";
  // Traps are laid and checked crouched over the ground, not with a bow.
  if (actionId === "settrap" || actionId === "checktrap") return "leaf";
  if (actionId === "hunt") return held?.bow ? "arrow" : held?.spear ? "spear" : "grab";
  return glyphOf(actionId) ?? "idle";
}

const wave = (t: number, hz: number): number => (Math.sin(t * hz) + 1) / 2; // 0..1
let out: PoseNumbers | null = null;
const mk = (bob: number, lean: number, lx: number, ly: number, rx: number, ry: number,
  stance = 1.7): PoseNumbers => {
  const o = out as PoseNumbers;
  o.bob = bob; o.lean = lean; o.swing = 0; o.stance = stance;
  o.handL[0] = lx; o.handL[1] = ly; o.handR[0] = rx; o.handR[1] = ry;
  return o;
};

// Negative bob lowers the hips: a crouch.
export function fillWorkNumbers(kind: WorkKind, t: number, into: PoseNumbers): PoseNumbers {
  out = into;
  switch (kind) {
    case "spear": { // lunge and thrust, spear along the right arm
      const k = strikeK(t, 2.4);
      return mk(-0.4, 0.5 + k * 0.7, 3.4, -8, 4.4 + 2.4 * k, -10.5 + k * 1.2, 2.6);
    }
    case "grab": // low, reaching lunge, empty hands
      return mk(-1.2 + Math.sin(t * 2) * 0.2, 1.1, 4.4, -6.4, 5.8, -6 + wave(t, 2) * 1.4, 2.4);
    case "axe": { // big two-handed chop, planted wide
      const k = strikeK(t, 5.2);
      return mk(k * 0.6, 0.3 + k * 0.9, 2.8 + 1.5 * k, -9.5 + 3.5 * k, 3.5 + 2 * k, -14 + 8.8 * k, 2.7);
    }
    case "hammer": { // quicker, smaller strike, other hand steadies
      const k = strikeK(t, 7);
      return mk(k * 0.4, 0.2 + k * 0.6, 4.6, -6.2, 3.8 + 1.4 * k, -12.5 + 6 * k, 2.4);
    }
    case "drop": { // cupped hands to the mouth
      const k = wave(t, 3);
      return mk(0, -0.3 * k, -1.4, -11.2 - k * 0.8, 1.4, -11.2 - k * 0.8);
    }
    case "apple": { // one hand to the mouth, chewing
      const k = wave(t, 4);
      return mk(k * 0.3, 0, -4.7, -4.9, 1.6, -11.6 - k * 0.8);
    }
    case "pot": { // stirring
      return mk(0, 0.4, -1.8, -6, 3.2 + Math.sin(t * 4) * 1.2, -6.5);
    }
    case "leaf": { // crouched, reaching to the ground
      return mk(-1.8, 1, -3.2, -2.4 + Math.cos(t * 4) * 0.6, 4.5 + Math.sin(t * 4), -1.8);
    }
    case "fish": // both hands on the rod
      return mk(Math.sin(t * 1.3) * 0.2, 0.2, 3, -7.4, 4.6, -8.4);
    case "arrow": // bow arm out, string hand drawn back
      return mk(0, 0.3, 7.5, -9.6, 2 + wave(t, 1.6) * 0.8, -9.6, 2.5);
    case "flame": // low over the fire
      return mk(-1.4, 0.8, 3.5, -2.2, 5, -2.6 + Math.sin(t * 6) * 0.5);
    case "cross": // kneeling over the patient
      return mk(-1.2, 0.6, 3, -6.2, 4.5, -6.6 + Math.sin(t * 3) * 0.5);
    case "sack": // bending to pick up
      return mk(-1.2, 1, 3.2, -2.8, 4.4, -2.4);
    case "glass": // hand shading the eyes, looking out
      return mk(0, 0.5, -4.7, -4.9, 2.6, -14.6);
    case "spark": // arm up, mirror to the sun
      return mk(0, 0.2, -4.7, -4.9, 5, -15.5 + Math.sin(t * 8) * 0.6);
    case "paw": // crouched to the dog
      return mk(-1, 0.6, -4.7, -4.9, 5, -4);
  }
}

export function workNumbers(kind: WorkKind, t: number): PoseNumbers {
  return fillWorkNumbers(kind, t, newPose());
}

// What is held or happening at the hands. q maps sprite units to screen
// (it already flips the figure), s is the sprite scale. Scalar locals
// only: q may return a reused point, so each call is read into numbers
// before the next -- no per-frame point/array allocations here.
export function drawProp(
  x: Ctx, q: Place, s: number, t: number, kind: PoseName, handL: Hand, handR: Hand,
): void {
  const seg = (ax: number, ay: number, bx: number, by: number,
    stroke: string, w: number): void => {
    x.beginPath();
    x.moveTo(ax, ay);
    x.lineTo(bx, by);
    x.strokeStyle = stroke;
    x.lineWidth = w;
    x.stroke();
  };
  const quad = (ax: number, ay: number, bx: number, by: number,
    cx: number, cy: number, dx: number, dy: number, fill: string): void => {
    x.beginPath();
    x.moveTo(ax, ay);
    x.lineTo(bx, by);
    x.lineTo(cx, cy);
    x.lineTo(dx, dy);
    x.closePath();
    x.fillStyle = fill;
    x.fill();
  };
  // A tool along an angle from the right hand: handle plus a head.
  const tool = (len: number, theta: number, headHalf: number, headDepth: number,
    headColor: string): void => {
    const sx = Math.sin(theta);
    const cx = Math.cos(theta);
    let p = q(handR[0], handR[1]);
    const hx = p.x;
    const hy = p.y;
    p = q(handR[0] + sx * len, handR[1] - cx * len);
    seg(hx, hy, p.x, p.y, "#8a5a34", 1.1 * s);
    p = q(handR[0] + sx * (len - headDepth) - cx * headHalf,
      handR[1] - cx * (len - headDepth) - sx * headHalf);
    const ax = p.x;
    const ay = p.y;
    p = q(handR[0] + sx * (len + 0.4) - cx * headHalf,
      handR[1] - cx * (len + 0.4) - sx * headHalf);
    const bx = p.x;
    const by = p.y;
    p = q(handR[0] + sx * (len + 0.4) + cx * headHalf,
      handR[1] - cx * (len + 0.4) + sx * headHalf);
    const gx = p.x;
    const gy = p.y;
    p = q(handR[0] + sx * (len - headDepth) + cx * headHalf,
      handR[1] - cx * (len - headDepth) + sx * headHalf);
    quad(ax, ay, bx, by, gx, gy, p.x, p.y, headColor);
  };
  switch (kind) {
    case "axe":
      tool(6.5, -0.7 + 1.6 * strikeK(t, 5.2), 1.6, 2, "#c8ccc8");
      break;
    case "hammer":
      tool(5, -0.5 + 1.3 * strikeK(t, 7), 1.8, 2.2, "#9aa09a");
      break;
    case "spear":
      tool(11, 1.15 + 0.3 * strikeK(t, 2.4), 0.9, 2.2, "#c8ccc8");
      break;
    case "pot": {
      let p = q(handR[0], handR[1]);
      const ax = p.x;
      const ay = p.y;
      p = q(handR[0] + Math.sin(t * 4) * 0.8, handR[1] + 3.4);
      seg(ax, ay, p.x, p.y, "#8a5a34", 0.8 * s);
      ell(x, p.x, p.y, 1 * s, 0.7 * s, "#8a5a34");
      break;
    }
    case "fish": {
      let p = q(handR[0], handR[1]);
      const ax = p.x;
      const ay = p.y;
      p = q(handR[0] + 9, handR[1] - 9 + Math.sin(t * 1.3) * 0.8);
      const tx = p.x;
      const ty = p.y;
      seg(ax, ay, tx, ty, "#8a5a34", 0.9 * s);
      p = q(handR[0] + 9.5, handR[1] + 4 + Math.sin(t * 2) * 0.5);
      seg(tx, ty, p.x, p.y, "rgba(240,231,211,.7)", 0.4 * s);
      ell(x, p.x, p.y, 0.9 * s, 0.9 * s, "#d9573f");
      break;
    }
    case "arrow": {
      let p = q(handL[0] + 0.8, handL[1] - 4.2);
      const tx = p.x;
      const ty = p.y;
      p = q(handL[0] + 1.6, handL[1]);
      const mx = p.x;
      const my = p.y;
      p = q(handL[0] + 0.8, handL[1] + 4.2);
      const bx = p.x;
      const by = p.y;
      seg(tx, ty, mx, my, "#8a5a34", 1 * s);
      seg(mx, my, bx, by, "#8a5a34", 1 * s);
      p = q(handR[0], handR[1]);
      const px = p.x;
      const py = p.y;
      seg(tx, ty, px, py, "rgba(240,231,211,.8)", 0.4 * s);
      seg(px, py, bx, by, "rgba(240,231,211,.8)", 0.4 * s);
      p = q(handL[0] + 1.8, handL[1]);
      seg(px, py, p.x, p.y, "#c9a86a", 0.7 * s);
      break;
    }
    case "apple": {
      const p = q(handR[0], handR[1]);
      ell(x, p.x, p.y, 1.1 * s, 1.1 * s, "#d9573f");
      break;
    }
    case "flame": {
      const f = wave(t, 9);
      const p = q(handR[0] + 1, handR[1] - 1.5);
      ell(x, p.x, p.y, (0.9 + f * 0.5) * s, (1.5 + f) * s, "rgba(232,116,44,.9)");
      ell(x, p.x, p.y + 0.4 * s, 0.5 * s, 0.9 * s, "rgba(255,215,120,.95)");
      break;
    }
    case "leaf":
      if (wave(t, 4) > 0.5) {
        const p = q(handR[0] + 0.8, handR[1] - 0.6);
        ell(x, p.x, p.y, 1.2 * s, 0.6 * s, "#8fbf6f");
      }
      break;
    case "cross": {
      const p = q(handR[0] - 0.5, handR[1] - 0.5);
      ell(x, p.x, p.y, 1.3 * s, 1.1 * s, "#f0e7d3");
      ell(x, p.x, p.y, 0.4 * s, 0.4 * s, "#d9573f");
      break;
    }
    case "spark": {
      const p = q(handR[0], handR[1] - 1);
      quad(p.x, p.y - 1.8 * s, p.x + 1.4 * s, p.y,
        p.x, p.y + 1.8 * s, p.x - 1.4 * s, p.y, "#fff4be");
      break;
    }
    case "drop": {
      const p = q(handR[0], handR[1] + 1 + wave(t, 3) * 3);
      ell(x, p.x, p.y, 0.5 * s, 0.7 * s, "rgba(111,180,232,.85)");
      break;
    }
    default:
      break;
  }
}
