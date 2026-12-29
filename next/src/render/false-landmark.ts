// A false landmark (plan.md section 7, thought takeover): a signpost
// that is not there, pointing home the wrong way. Holding resist
// reads the true board underneath ("Nothing here") as the ring
// fills; the comfort setting never draws it (plain label instead).
import { screenDistortion } from "./comfort.ts";
import { toScreen, type IsoView } from "./iso.ts";
import { up } from "./paint.ts";
import { hostOf } from "../sim/colony-roster.ts";
import type { SimState } from "../sim/state.ts";

// Where it stands: a few tiles off the host (C-5: colony.hostId,
// not actors[0]), to the side the slip turns him.
// Fixed for the slip, so it does not swim as he moves a little.
export function landmarkAt(state: SimState): { x: number; y: number } | null {
  const slip = state.daimon?.slip;
  const hero = hostOf(state);
  if (!slip || !hero || screenDistortion(state) !== "landmark") return null;
  const angle = hero.facing + slip.turn * 0.9;
  return { x: hero.x + Math.cos(angle) * 3.5, y: hero.y + Math.sin(angle) * 3.5 };
}

export function drawFalseLandmark(
  x: CanvasRenderingContext2D, v: IsoView, state: SimState,
): void {
  const at = landmarkAt(state);
  const slip = state.daimon?.slip;
  if (!at || !slip) return;
  const p = toScreen(v, at.x, at.y);
  const lift = up(state.world.tiles, Math.floor(at.x), Math.floor(at.y));
  const s = v.tw / 32; // tile scale (TW), as the entity painters use
  const baseY = p.y - lift;
  x.save();
  // Post and board, weathered wood.
  x.fillStyle = "rgba(58,42,28,0.95)";
  x.fillRect(p.x - 2 * s, baseY - 44 * s, 4 * s, 44 * s);
  x.fillStyle = "rgba(96,70,44,0.97)";
  const boardW = 94 * s, boardH = 20 * s, boardY = baseY - 58 * s;
  x.beginPath();
  x.moveTo(p.x - boardW / 2, boardY);
  x.lineTo(p.x + boardW / 2, boardY);
  x.lineTo(p.x + boardW / 2 + 8 * s, boardY + boardH / 2);
  x.lineTo(p.x + boardW / 2, boardY + boardH);
  x.lineTo(p.x - boardW / 2, boardY + boardH);
  x.closePath();
  x.fill();
  x.strokeStyle = "rgba(30,20,12,0.8)";
  x.lineWidth = Math.max(1, s);
  x.stroke();
  // Its words. The true board fades in with the resist ring.
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.font = `600 ${Math.max(8, 10 * s)}px Georgia, serif`;
  x.fillStyle = `rgba(240,231,211,${1 - slip.ring * 0.85})`;
  x.fillText("The village →", p.x, boardY + boardH / 2);
  if (slip.ring > 0) {
    x.fillStyle = `rgba(159,196,232,${slip.ring})`;
    x.fillText("Nothing here", p.x, boardY + boardH / 2);
  }
  x.restore();
}
