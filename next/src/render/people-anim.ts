// People-animation geometry (visuals task): the pure, allocation-free
// numbers behind figure.ts / action-poses.ts / e3-fx.ts. Everything here
// is scalar math over preallocated constants -- the render hot path must
// not allocate per person per frame (perf hard rule), so helpers return
// numbers, string-literal unions, or shared frozen offsets, never fresh
// objects. Animations are always on (plan s20): no opt-out anywhere.

// The four iso walk directions, named by where the figure heads on
// screen. World facing is an atan2 angle: +x runs screen down-right
// (se), +y down-left (sw), -y up-right (ne), -x up-left (nw). Front
// dirs (se/sw) show the face; back dirs (ne/nw) show hair and shirt
// back, so walking away reads as walking away at phone size.
export type Dir4 = "se" | "sw" | "ne" | "nw";

export function dirOf(facing: number): Dir4 {
  const c = Math.cos(facing);
  const s = Math.sin(facing);
  // Screen x of travel is c - s (i axis down-right, j down-left);
  // screen y (toward the viewer) is c + s.
  if (c + s >= 0) return c - s >= 0 ? "se" : "sw";
  return c - s >= 0 ? "ne" : "nw";
}

export const isFront = (dir: Dir4): boolean => dir === "se" || dir === "sw";
// Local +x of the sprite maps to this screen side.
export const flipOf = (dir: Dir4): number => (dir === "se" || dir === "ne" ? 1 : -1);

// Walk-cycle phase. The position seed desyncs neighbours (no marching
// in lockstep) and advances as the figure actually moves, so the stride
// tracks ground covered instead of wall time alone. Deterministic:
// same t and feet, same phase, on every machine.
export function walkPhase(t: number, feetX: number, feetY: number): number {
  return t * 9 + feetX * 0.021 + feetY * 0.037;
}

// Tool-strike shaping: 0 = raised, 1 = struck. A plain sine spends as
// long striking as recovering, which reads as waving; raising the wave
// to a power keeps the tool up through the wind-up, then snaps it down
// and back, so a chop lands. Periodic and smooth at the wrap.
export function strikeK(t: number, hz: number): number {
  const w = (Math.sin(t * hz) + 1) / 2;
  return w * w * Math.sqrt(w);
}

// Overhead layout: progress ring vs thought bubble. The ring sits over
// the head (centre 20 units up, r 6, entities.ts); the bubble alone
// floats up-right of the head. Together at those offsets the bubble
// edge and its tail dots sat inside the ring, so a working colonist's
// thought hid behind his progress. When the ring is up the bubble
// steps further out and up: centre distance ~19.8 units against
// 6 + 7.4 = 13.4 of radii, clear air between them, tail dots still
// pointing at the head. Offsets are sprite units from the feet.
export interface BubbleOffset { x: number; y: number }
export const BUBBLE_ALONE: BubbleOffset = { x: 11, y: -27 };
export const BUBBLE_WITH_RING: BubbleOffset = { x: 15, y: -33 };
export const bubbleOffset = (ringUp: boolean): BubbleOffset =>
  ringUp ? BUBBLE_WITH_RING : BUBBLE_ALONE;
// Ring geometry the layout is tuned against (entities.ts drawProgressRing).
export const RING_CENTRE_Y = -20;
export const RING_R = 6;
export const BUBBLE_RX = 7.4;
