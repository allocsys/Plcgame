// Tiny pictograms for the centre of the action progress ring (todo #10),
// so a glance at a ring says what the actor is doing. Every action id in
// rules/actions.ts maps to a glyph kind (a test keeps the table complete);
// the same kinds are the icon set todo #11 builds the per-action art on.
// Drawn in sprite units: g is the sprite scale, glyphs fit within about
// +-3.4 units of the centre.

import type { Point } from "./iso.ts";
import type { Ctx } from "./paint.ts";
import { ell, line, poly } from "./paint.ts";

export type GlyphKind =
  | "drop" | "apple" | "pot" | "axe" | "leaf" | "fish" | "arrow"
  | "flame" | "hammer" | "cross" | "sack" | "glass" | "spark" | "paw";

export const ACTION_GLYPHS: Readonly<Record<string, GlyphKind>> = {
  drink: "drop", fill: "drop",
  eat: "apple",
  boil: "pot", cook: "pot", dry: "pot", salt: "pot", cure: "pot",
  stoke: "flame", fire: "flame", light: "flame", firepit: "flame", hearth: "flame",
  forage: "leaf", gather: "leaf", dig: "leaf", plant: "leaf", harvest: "leaf", garden: "leaf",
  chop: "axe",
  fish: "fish",
  hunt: "arrow", settrap: "arrow", checktrap: "arrow",
  shelter: "hammer", hut: "hammer", expand: "hammer", insulate: "hammer", storage: "hammer",
  lookout: "hammer", bench: "hammer", kiln: "hammer", wellhouse: "hammer", mill: "hammer", chest: "hammer", cookpot: "hammer", wall: "hammer", gate: "hammer", well: "hammer", forge: "hammer", rack: "hammer", bed: "hammer", raft: "hammer",
  enlarge: "hammer", make: "hammer", repair: "hammer", launch: "hammer",
  treat: "cross",
  pickup: "sack", stash: "sack", retrieve: "sack", collect: "sack", wear: "sack",
  search: "glass", inspect: "glass", climb: "glass",
  feeddog: "paw", dogstay: "paw", dogfollow: "paw",
};

export function glyphOf(actionId: string | undefined): GlyphKind | undefined {
  return actionId !== undefined && Object.hasOwn(ACTION_GLYPHS, actionId)
    ? ACTION_GLYPHS[actionId]
    : undefined;
}

// Draw the glyph for an action centred at (cx, cy). Returns false when the
// action has no glyph, so the caller can fall back to its plain dot.
export function drawActionGlyph(
  x: Ctx, cx: number, cy: number, g: number, actionId: string | undefined,
): boolean {
  const kind = glyphOf(actionId);
  if (kind === undefined) return false;
  const P = (dx: number, dy: number): Point => ({ x: cx + dx * g, y: cy + dy * g });
  const shape = (pts: [number, number][], fill: string): void =>
    poly(x, pts.map(([dx, dy]) => P(dx, dy)), fill);
  const stroke = (ax: number, ay: number, bx: number, by: number, color: string, w: number): void =>
    line(x, P(ax, ay), P(bx, by), color, w * g);
  switch (kind) {
    case "drop":
      shape([[0, -3.2], [2, 0.4], [-2, 0.4]], "#6fb4e8");
      ell(x, cx, cy + 0.9 * g, 2 * g, 1.8 * g, "#6fb4e8");
      break;
    case "apple":
      ell(x, cx, cy + 0.6 * g, 2.5 * g, 2.4 * g, "#d9573f");
      stroke(0, -1.8, 0.6, -3, "#6b4a2e", 0.7);
      ell(x, cx + 1.5 * g, cy - 2.4 * g, 1 * g, 0.5 * g, "#8fbf6f");
      break;
    case "pot":
      ell(x, cx, cy + 0.8 * g, 2.8 * g, 2 * g, "#6a645c");
      ell(x, cx, cy - 0.8 * g, 3 * g, 0.9 * g, "#a9aba2");
      stroke(-1, -1.8, -1.4, -3.2, "rgba(240,231,211,.8)", 0.6);
      stroke(1, -1.8, 1.4, -3.2, "rgba(240,231,211,.8)", 0.6);
      break;
    case "axe":
      stroke(-2.4, 2.8, 1.6, -2.4, "#8a5a34", 0.9);
      shape([[0.4, -3], [3, -1.6], [2.4, 0.2], [1, -0.6]], "#c8ccc8");
      break;
    case "leaf":
      shape([[0, -3.2], [2.6, -0.4], [0, 2.6], [-2.6, -0.4]], "#8fbf6f");
      stroke(0, 2.6, 0, -1.6, "#3a6340", 0.5);
      break;
    case "fish":
      ell(x, cx - 0.4 * g, cy, 2.6 * g, 1.5 * g, "#9fc4d8");
      shape([[1.8, 0], [3.4, -1.5], [3.4, 1.5]], "#9fc4d8");
      ell(x, cx - 1.8 * g, cy - 0.3 * g, 0.35 * g, 0.35 * g, "#33261a");
      break;
    case "arrow":
      stroke(-3, 2.6, 2.4, -2.4, "#c9a86a", 0.8);
      shape([[3, -3], [0.9, -2.3], [2.3, -0.9]], "#c8ccc8");
      break;
    case "flame":
      shape([[0, -3.4], [2.4, 0.4], [1.4, 2.6], [-1.4, 2.6], [-2.4, 0.4]], "#e8742c");
      shape([[0, -0.8], [1.2, 1], [0.7, 2.4], [-0.7, 2.4], [-1.2, 1]], "#ffd778");
      break;
    case "hammer":
      stroke(-2.2, 2.8, 1, -1.2, "#8a5a34", 0.9);
      shape([[-0.8, -1.8], [2.6, -3.4], [3.4, -1.6], [0, 0]], "#c8ccc8");
      break;
    case "cross":
      ell(x, cx, cy, 3.2 * g, 3.2 * g, "#f0e7d3");
      shape([[-0.7, -2.2], [0.7, -2.2], [0.7, 2.2], [-0.7, 2.2]], "#d9573f");
      shape([[-2.2, -0.7], [2.2, -0.7], [2.2, 0.7], [-2.2, 0.7]], "#d9573f");
      break;
    case "sack":
      ell(x, cx, cy + 1 * g, 2.8 * g, 2.4 * g, "#a8844e");
      shape([[-1, -1.2], [1, -1.2], [0.8, -2.4], [-0.8, -2.4]], "#c9a86a");
      stroke(-1, -1.3, 1, -1.3, "#5a4a3a", 0.5);
      break;
    case "glass":
      x.beginPath();
      x.arc(cx - 0.6 * g, cy - 0.6 * g, 2.2 * g, 0, Math.PI * 2);
      x.strokeStyle = "#f0e7d3";
      x.lineWidth = 0.8 * g;
      x.stroke();
      stroke(1, 1, 3, 3, "#f0e7d3", 1);
      break;
    case "spark":
      shape([[0, -3.4], [0.9, -0.9], [3.4, 0], [0.9, 0.9], [0, 3.4], [-0.9, 0.9], [-3.4, 0], [-0.9, -0.9]], "#fff4be");
      break;
    case "paw":
      ell(x, cx, cy + 1 * g, 2.2 * g, 1.8 * g, "#c9a86a");
      for (const [dx, dy] of [[-2.2, -1.2], [-0.8, -2.6], [0.8, -2.6], [2.2, -1.2]] as const) {
        ell(x, cx + dx * g, cy + dy * g, 0.8 * g, 0.8 * g, "#c9a86a");
      }
      break;
  }
  return true;
}
