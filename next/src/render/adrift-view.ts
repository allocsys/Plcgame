// Camera while the voice is adrift (plan.md 8a, 14.3). There is no
// controlled actor: the camera stays on the fallen host and pulls back
// so the living minds in leap reach are in frame. A pinch or wheel
// zoom the player already chose still wins (renderer.ts).
import type { SimState } from "../sim/state.ts";

// Share of the normal follow zoom kept while adrift.
export const ADRIFT_ZOOM_SHARE = 0.6;

export function isAdrift(state: SimState): boolean {
  return state.parasite.adrift !== null;
}

// Follow zoom while adrift: wider than the host view, never past the
// zoom that fits the whole island.
export function adriftFollowZoom(followZoom: number, fitZoom: number): number {
  return Math.max(fitZoom, followZoom * ADRIFT_ZOOM_SHARE);
}
