// E-3 graphics/animation (plan.md s20): bold, phone-readable
// overlays. Reserved info colours, used for nothing else:
// gold = host, violet = daimon/possession, amber = noise,
// red = danger (darkness.ts), white = thought. Animations are
// always on; every effect is a few ellipses, no cached layers.
import { colonyNoise } from "../sim/colony-defence.ts";
import type { ActorState, SimState } from "../sim/state.ts";
import { drawActionGlyph, glyphOf } from "./action-glyphs.ts";
import type { Point } from "./iso.ts";
import type { Ctx } from "./paint.ts";
import { ell } from "./paint.ts";
import { bubbleOffset } from "./people-anim.ts";

export const INFO = {
  host: "#e8b04a",
  daimon: "#b79cff",
  noise: "#ffb84a",
  danger: "#ff6a5c",
  thought: "#f6efdd",
} as const;

// --- Noise rings: a loud act visibly pushes sound out. Radius in
// sprite units grows with the act's noise; two rings per source,
// phase-offset, fading as they expand. Pure for tests.
export interface NoiseRing { r: number; alpha: number }
export function noiseRings(noise: number, t: number): NoiseRing[] {
  if (noise <= 0) return [];
  const max = 10 + noise * 7; // noise 1..4 -> 17..38 units
  return [0, 0.5].map((off) => {
    const ph = (t * 0.55 + off) % 1;
    return { r: 4 + ph * max, alpha: 0.55 * (1 - ph) };
  });
}

export function drawNoiseRings(x: Ctx, p: Point, s: number, noise: number, t: number): void {
  for (const ring of noiseRings(noise, t)) {
    x.beginPath();
    x.ellipse(p.x, p.y + 1 * s, ring.r * s, ring.r * 0.5 * s, 0, 0, Math.PI * 2);
    x.strokeStyle = INFO.noise;
    x.globalAlpha = ring.alpha;
    x.lineWidth = Math.max(1, 1.8 * s);
    x.stroke();
    x.globalAlpha = 1;
  }
}

// Noise sources in world tiles, for dynamic-items to place rings.
export const noiseSources = (state: SimState) => colonyNoise(state).sources;

// --- Host lagging shadow: the daimon's shadow trails the host,
// stretched toward where he was a beat ago. lag is the screen
// offset from feet to the lag point, clamped so it never detaches.
export function lagOffset(feet: Point, lagFeet: Point, s: number): Point {
  const dx = lagFeet.x - feet.x;
  const dy = (lagFeet.y - feet.y) * 0.6;
  const len = Math.hypot(dx, dy);
  const max = 9 * s;
  const k = len > max ? max / len : 1;
  return { x: dx * k, y: dy * k };
}

export function drawLaggingShadow(
  x: Ctx, feet: Point, lagFeet: Point, s: number, t: number,
): void {
  const o = lagOffset(feet, lagFeet, s);
  const sway = Math.sin(t * 2.2) * 0.8 * s;
  // Stretched violet-dark smear from feet to the lag point, plus a
  // head blob: a shadow that has not quite caught up.
  for (let n = 0; n <= 3; n++) {
    const k = n / 3;
    ell(x, feet.x + o.x * k + sway * k, feet.y + 1.4 * s + o.y * k,
      (6.5 - k * 1.6) * s, (2.8 - k * 0.7) * s, "rgba(38,26,66,.42)");
  }
  ell(x, feet.x + o.x * 1.15 + sway, feet.y - 2.5 * s + o.y,
    3.4 * s, 4.6 * s, "rgba(38,26,66,.38)");
  ell(x, feet.x + o.x * 1.15 + sway, feet.y - 8.5 * s + o.y,
    2.2 * s, 2.4 * s, "rgba(38,26,66,.38)");
}

// --- Possession grammar: gold ring = this body is the host,
// violet inner ring + rising motes = the daimon rides him.
// Same marks every frame, so a glance says who is possessed.
export function drawPossession(x: Ctx, feet: Point, s: number, t: number): void {
  const pulse = 1 + Math.sin(t * 3) * 0.07;
  x.beginPath();
  x.ellipse(feet.x, feet.y + 1.2 * s, 10.5 * s * pulse, 5.2 * s * pulse, 0, 0, Math.PI * 2);
  x.strokeStyle = INFO.host;
  x.lineWidth = Math.max(1.2, 2.2 * s);
  x.stroke();
  x.beginPath();
  x.ellipse(feet.x, feet.y + 1.2 * s, 7.6 * s / pulse, 3.8 * s / pulse, 0, 0, Math.PI * 2);
  x.strokeStyle = INFO.daimon;
  x.lineWidth = Math.max(1, 1.6 * s);
  x.stroke();
  for (let n = 0; n < 4; n++) {
    const ph = (t * 0.4 + n / 4) % 1;
    const a = n * 1.7 + t * 0.9;
    ell(x, feet.x + Math.cos(a) * 6 * s, feet.y - ph * 18 * s,
      1.1 * s * (1 - ph * 0.5), 1.1 * s * (1 - ph * 0.5),
      `rgba(183,156,255,${(0.85 * (1 - ph)).toFixed(3)})`);
  }
}

// --- Thought bubbles: icon of what a colonist is doing (or the
// need driving them) in a white bubble, tail dots to the head.
// Replaces guessing from the progress ring alone at phone size.
export type Thought = { actionId: string } | { zzz: true } | null;
export function thoughtFor(actor: ActorState): Thought {
  if (actor.dead) return null;
  if (actor.asleep) return { zzz: true };
  const act = actor.action?.actionId;
  if (act && glyphOf(act)) return { actionId: act };
  if (actor.needs.hunger <= 25) return { actionId: "eat" };
  if (actor.needs.thirst <= 25) return { actionId: "drink" };
  return null;
}

// ringUp: the progress ring is over his head, so the bubble steps
// further out (people-anim overhead layout) instead of hiding behind
// the ring; tail dots stretch from head to bubble either way.
export function drawThoughtBubble(
  x: Ctx, feet: Point, s: number, t: number, thought: Thought, ringUp = false,
): void {
  if (!thought) return;
  const bob = Math.sin(t * 2.6) * 0.9 * s;
  const off = bubbleOffset(ringUp);
  const cx = feet.x + off.x * s;
  const cy = feet.y + off.y * s + bob;
  ell(x, feet.x + off.x * 0.42 * s, feet.y + (off.y + 8) * s + bob * 0.5,
    1.5 * s, 1.5 * s, INFO.thought);
  ell(x, feet.x + off.x * 0.68 * s, feet.y + (off.y + 4.5) * s + bob * 0.75,
    2.2 * s, 2.2 * s, INFO.thought);
  ell(x, cx, cy, 7.4 * s, 6.6 * s, "rgba(10,18,14,.35)");
  ell(x, cx, cy - 0.7 * s, 7.4 * s, 6.6 * s, INFO.thought);
  if ("zzz" in thought) {
    x.fillStyle = "#4a5a6a";
    x.font = `700 ${Math.max(8, 9 * s)}px sans-serif`;
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.fillText("z", cx, cy - 0.5 * s);
  } else {
    drawActionGlyph(x, cx, cy - 0.7 * s, s * 1.15, thought.actionId);
  }
}

// --- Roof fade (cheap): a building/hut fades while someone stands
// behind it, same rule the home houses already use.
export function behindBuilding(
  actors: ActorState[], band: number, p: Point, s: number,
  screenOf: (a: ActorState) => Point,
): boolean {
  return actors.some((a) => {
    if (a.dead || Math.floor(a.x) + Math.floor(a.y) >= band) return false;
    const at = screenOf(a);
    return Math.abs(at.x - p.x) < 22 * s && at.y > p.y - 34 * s && at.y < p.y + 6 * s;
  });
}
export const ROOF_FADE_ALPHA = 0.42;
