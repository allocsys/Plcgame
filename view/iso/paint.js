// Painter primitives (plan.md R4.4): terrain colours, shading, deterministic per-tile jitter,
// batched same-colour shapes, and where a tile's top sits. Shared by every iso module.
import Iso from "./iso.js";

// Top colour, height above the water line (px) and tree height per terrain code.
export const LOOK = {
  G: { top: "#4a7a42", up: 4 },
  F: { top: "#3a6340", up: 4, tree: 16 },
  S: { top: "#d9c084", up: 3 },
  R: { top: "#8b8d88", up: 11 },
  W: { top: "#2e6b9e", up: 0 },
  M: { top: "#55603e", up: 2 },
  H: { top: "#7a8a4a", up: 9 }
};
export const UNKNOWN = { top: "#000000", up: 0 };

// Darken (f < 1) or lighten (f > 1) a #rrggbb colour. Anything else comes back unchanged.
export function shade(hex, f) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16), c = s => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
  return "#" + [16, 8, 0].map(s => c(s).toString(16).padStart(2, "0")).join("");
}

// Small deterministic variation per tile (0..1), so neighbouring tiles differ a little without any randomness.
export const jitter = (i, j) => { const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return n - Math.floor(n) };
export const j2 = (i, j, k) => jitter(i * 3 + k * 17, j * 5 + k * 29);

export function poly(x, pts, fill) {
  x.beginPath(); pts.forEach((p, k) => k ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)); x.closePath();
  x.fillStyle = fill; x.fill();
}
export function ell(x, cx, cy, rx, ry, fill) { x.beginPath(); x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); x.fillStyle = fill; x.fill() }
export function line(x, a, b, stroke, w) { x.beginPath(); x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); x.strokeStyle = stroke; x.lineWidth = w; x.stroke() }
// Batched same-colour shapes: one path, one fill/stroke, the identical picture for fewer canvas ops
// (the animals repaint every frame, so their legs, spots and claws go through these).
export function polys(x, list, fill) {
  x.beginPath();
  for (const pts of list) { pts.forEach((p, k) => k ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)); x.closePath() }
  x.fillStyle = fill; x.fill();
}
export function ells(x, list, fill) {
  x.beginPath();
  for (const [cx, cy, rx, ry] of list) x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  x.fillStyle = fill; x.fill();
}
export function lines(x, list, stroke, w) {
  x.beginPath();
  for (const [a, b] of list) { x.moveTo(a.x, a.y); x.lineTo(b.x, b.y) }
  x.strokeStyle = stroke; x.lineWidth = w; x.stroke();
}


export const up = (rows, i, j) => (LOOK[rows[j][i]] || UNKNOWN).up;
export function spot(v, rows, i, j) { const p = Iso.toScreen(v, i + .5, j + .5); return { x: p.x, y: p.y - up(rows, i, j) } }
export const pt = (p, s, dx, dy) => ({ x: p.x + dx * s, y: p.y + dy * s });

