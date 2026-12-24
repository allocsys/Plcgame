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
import { ell, line, poly } from "./paint.ts";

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
  handL: Hand;
  handR: Hand;
}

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
const mk = (bob: number, lean: number, handL: Hand, handR: Hand): PoseNumbers =>
  ({ bob, lean, swing: 0, handL, handR });

// Negative bob lowers the hips: a crouch.
export function workNumbers(kind: WorkKind, t: number): PoseNumbers {
  switch (kind) {
    case "spear": { // lunge and thrust, spear along the right arm
      const k = wave(t, 2.4);
      return mk(-0.4, 0.5 + k * 0.7, [3.4, -8], [4.4 + 2.4 * k, -10.5 + k * 1.2]);
    }
    case "grab": // low, reaching lunge, empty hands
      return mk(-1.2 + Math.sin(t * 2) * 0.2, 1.1, [4.4, -6.4], [5.8, -6 + wave(t, 2) * 1.4]);
    case "axe": { // big two-handed chop
      const k = wave(t, 5.2);
      return mk(k * 0.6, 0.3 + k * 0.9, [2.8 + 1.5 * k, -9.5 + 3.5 * k], [3.5 + 2 * k, -14 + 8.8 * k]);
    }
    case "hammer": { // quicker, smaller strike, other hand steadies
      const k = wave(t, 7);
      return mk(k * 0.4, 0.2 + k * 0.6, [4.6, -6.2], [3.8 + 1.4 * k, -12.5 + 6 * k]);
    }
    case "drop": { // cupped hands to the mouth
      const k = wave(t, 3);
      return mk(0, -0.3 * k, [-1.4, -11.2 - k * 0.8], [1.4, -11.2 - k * 0.8]);
    }
    case "apple": { // one hand to the mouth, chewing
      const k = wave(t, 4);
      return mk(k * 0.3, 0, [-4.7, -4.9], [1.6, -11.6 - k * 0.8]);
    }
    case "pot": { // stirring
      return mk(0, 0.4, [-1.8, -6], [3.2 + Math.sin(t * 4) * 1.2, -6.5]);
    }
    case "leaf": { // crouched, reaching to the ground
      return mk(-1.8, 1, [-3.2, -2.4 + Math.cos(t * 4) * 0.6], [4.5 + Math.sin(t * 4), -1.8]);
    }
    case "fish": // both hands on the rod
      return mk(Math.sin(t * 1.3) * 0.2, 0.2, [3, -7.4], [4.6, -8.4]);
    case "arrow": // bow arm out, string hand drawn back
      return mk(0, 0.3, [7.5, -9.6], [2 + wave(t, 1.6) * 0.8, -9.6]);
    case "flame": // low over the fire
      return mk(-1.4, 0.8, [3.5, -2.2], [5, -2.6 + Math.sin(t * 6) * 0.5]);
    case "cross": // kneeling over the patient
      return mk(-1.2, 0.6, [3, -6.2], [4.5, -6.6 + Math.sin(t * 3) * 0.5]);
    case "sack": // bending to pick up
      return mk(-1.2, 1, [3.2, -2.8], [4.4, -2.4]);
    case "glass": // hand shading the eyes, looking out
      return mk(0, 0.5, [-4.7, -4.9], [2.6, -14.6]);
    case "spark": // arm up, mirror to the sun
      return mk(0, 0.2, [-4.7, -4.9], [5, -15.5 + Math.sin(t * 8) * 0.6]);
    case "paw": // crouched to the dog
      return mk(-1, 0.6, [-4.7, -4.9], [5, -4]);
  }
}

// What is held or happening at the hands. q maps sprite units to screen
// (it already flips the figure), s is the sprite scale.
export function drawProp(
  x: Ctx, q: Place, s: number, t: number, kind: PoseName, handL: Hand, handR: Hand,
): void {
  const at = (h: Hand, dx = 0, dy = 0): Point => q(h[0] + dx, h[1] + dy);
  // A tool along an angle from the hand: handle plus a head at the tip.
  const tool = (len: number, theta: number, headHalf: number, headDepth: number,
    headColor: string): void => {
    const sx = Math.sin(theta);
    const cx = Math.cos(theta);
    const top = (n: number): Point => q(handR[0] + sx * n, handR[1] - cx * n);
    line(x, at(handR), top(len), "#8a5a34", 1.1 * s);
    const side = (n: number, w: number): Point =>
      q(handR[0] + sx * n + cx * w, handR[1] - cx * n + sx * w);
    poly(x, [side(len - headDepth, -headHalf), side(len + 0.4, -headHalf),
      side(len + 0.4, headHalf), side(len - headDepth, headHalf)], headColor);
  };
  switch (kind) {
    case "axe": {
      const k = wave(t, 5.2);
      tool(6.5, -0.7 + 1.6 * k, 1.6, 2, "#c8ccc8");
      break;
    }
    case "hammer": {
      const k = wave(t, 7);
      tool(5, -0.5 + 1.3 * k, 1.8, 2.2, "#9aa09a");
      break;
    }
    case "pot": {
      const a = at(handR);
      const b = at(handR, Math.sin(t * 4) * 0.8, 3.4);
      line(x, a, b, "#8a5a34", 0.8 * s);
      ell(x, b.x, b.y, 1 * s, 0.7 * s, "#8a5a34");
      break;
    }
    case "fish": {
      const tip = at(handR, 9, -9 + Math.sin(t * 1.3) * 0.8);
      line(x, at(handR), tip, "#8a5a34", 0.9 * s);
      const bobber = q(handR[0] + 9.5, handR[1] + 4 + Math.sin(t * 2) * 0.5);
      line(x, tip, bobber, "rgba(240,231,211,.7)", 0.4 * s);
      ell(x, bobber.x, bobber.y, 0.9 * s, 0.9 * s, "#d9573f");
      break;
    }
    case "spear": {
      const k = wave(t, 2.4);
      tool(11, 1.15 + 0.3 * k, 0.9, 2.2, "#c8ccc8");
      break;
    }
    case "arrow": {
      const top = at(handL, 0.8, -4.2);
      const mid = at(handL, 1.6, 0);
      const bot = at(handL, 0.8, 4.2);
      line(x, top, mid, "#8a5a34", 1 * s);
      line(x, mid, bot, "#8a5a34", 1 * s);
      const pull = at(handR);
      line(x, top, pull, "rgba(240,231,211,.8)", 0.4 * s);
      line(x, pull, bot, "rgba(240,231,211,.8)", 0.4 * s);
      line(x, pull, at(handL, 1.8), "#c9a86a", 0.7 * s);
      break;
    }
    case "apple": {
      const a = at(handR);
      ell(x, a.x, a.y, 1.1 * s, 1.1 * s, "#d9573f");
      break;
    }
    case "flame": {
      const f = wave(t, 9);
      const a = at(handR, 1, -1.5);
      ell(x, a.x, a.y, (0.9 + f * 0.5) * s, (1.5 + f) * s, "rgba(232,116,44,.9)");
      ell(x, a.x, a.y + 0.4 * s, 0.5 * s, 0.9 * s, "rgba(255,215,120,.95)");
      break;
    }
    case "leaf": {
      if (wave(t, 4) > 0.5) {
        const a = at(handR, 0.8, -0.6);
        ell(x, a.x, a.y, 1.2 * s, 0.6 * s, "#8fbf6f");
      }
      break;
    }
    case "cross": {
      const a = at(handR, -0.5, -0.5);
      ell(x, a.x, a.y, 1.3 * s, 1.1 * s, "#f0e7d3");
      ell(x, a.x, a.y, 0.4 * s, 0.4 * s, "#d9573f");
      break;
    }
    case "spark": {
      const a = at(handR, 0, -1);
      poly(x, [{ x: a.x, y: a.y - 1.8 * s }, { x: a.x + 1.4 * s, y: a.y },
        { x: a.x, y: a.y + 1.8 * s }, { x: a.x - 1.4 * s, y: a.y }], "#fff4be");
      break;
    }
    case "drop": {
      const a = at(handR, 0, 1 + wave(t, 3) * 3);
      ell(x, a.x, a.y, 0.5 * s, 0.7 * s, "rgba(111,180,232,.85)");
      break;
    }
    default:
      break;
  }
}
