// Render interpolation (plan.md 6.6): the renderer draws between the last
// two sim states at alpha, so motion is smooth at the display rate while
// the sim steps at a fixed 20 Hz. Pure functions over plain positions; the
// renderer reads state and never mutates it.

export interface ActorSnapshot {
  x: number;
  y: number;
  facing: number;
}

export interface InterpolatedActor extends ActorSnapshot {
  // True while the actor is actually moving between the two states, so the
  // figure walks instead of idling.
  moving: boolean;
}

// Past this many tiles in one step it was a teleport (new game, load), not
// a walk: snap to the current position instead of streaking across.
export const SNAP_DISTANCE = 2;

export function clampAlpha(alpha: number): number {
  return Number.isFinite(alpha) ? Math.max(0, Math.min(1, alpha)) : 0;
}

export function lerp(a: number, b: number, alpha: number): number {
  return a + (b - a) * alpha;
}

// Shortest-arc angle blend, so facing never spins the long way round.
export function lerpAngle(a: number, b: number, alpha: number): number {
  let delta = (b - a) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return a + delta * alpha;
}

export function interpolateActor(
  prev: ActorSnapshot | undefined, curr: ActorSnapshot, alpha: number,
): InterpolatedActor {
  const a = clampAlpha(alpha);
  if (!prev || Math.hypot(curr.x - prev.x, curr.y - prev.y) > SNAP_DISTANCE) {
    return { x: curr.x, y: curr.y, facing: curr.facing, moving: false };
  }
  const moving = prev.x !== curr.x || prev.y !== curr.y;
  return {
    x: lerp(prev.x, curr.x, a),
    y: lerp(prev.y, curr.y, a),
    facing: lerpAngle(prev.facing, curr.facing, a),
    moving,
  };
}

// Refresh the previous-frame snapshot map from live actor positions.
export function snapshotActors(
  actors: Iterable<{ id: number; x: number; y: number; facing: number }>,
  snap: Record<number, ActorSnapshot>,
): Record<number, ActorSnapshot> {
  for (const actor of actors) {
    const existing = snap[actor.id];
    if (existing) { existing.x = actor.x; existing.y = actor.y; existing.facing = actor.facing; }
    else snap[actor.id] = { x: actor.x, y: actor.y, facing: actor.facing };
  }
  return snap;
}
