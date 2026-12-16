// Overlays (plan.md R4.4): the breathing ring on the player's tile, ambient life over the
// island (cloud shadows, pollen, fireflies, birds) and a night predator's eyes.
import Iso from "./iso.js";
import { ell, jitter, line, up } from "./paint.js";

// Outline of the tile the player stands on, breathing gently.
export function ring(x, v, rows, i, j, color = "#e8b04a", t = 0) {
  const o = Iso.toScreen(v, 0, 0), u = up(rows, i, j), d = Iso.diamond(i, j, v.tw, v.th);
  const k = 1 + Math.sin(t * 2.4) * .03, mx = (d[1].x + d[3].x) / 2, my = (d[0].y + d[2].y) / 2;
  x.beginPath();
  d.forEach((q, n) => { const px = o.x + mx + (q.x - mx) * k, py = o.y - u + my + (q.y - my) * k; n ? x.lineTo(px, py) : x.moveTo(px, py) });
  x.closePath(); x.strokeStyle = color; x.lineWidth = 2; x.stroke();
}
// Ambient life over the island: drifting cloud shadows by day, pollen motes, fireflies at night, the odd bird.
// vp, when given, culls whatever cannot reach the visible rect.
export function ambient(x, v, t, dark, vp) {
  const W = v.width, H = v.height;
  const vis = (cx, cy, r) => !vp || (cx + r >= vp.x && cx - r <= vp.x + vp.width && cy + r >= vp.y && cy - r <= vp.y + vp.height);
  if (dark < .7) for (let n = 0; n < 2; n++) {
    const cx = ((t * 6 + n * W * .55) % (W * 1.5)) - W * .25, cy = H * (.24 + n * .34);
    if (vis(cx, cy, W * .17)) ell(x, cx, cy, W * .17, H * .055, "rgba(20,40,30," + (.1 * (1 - dark)).toFixed(3) + ")");
    if (vis(cx + W * .08, cy + H * .02, W * .12)) ell(x, cx + W * .08, cy + H * .02, W * .12, H * .045, "rgba(20,40,30," + (.08 * (1 - dark)).toFixed(3) + ")");
  }
  for (let n = 0; n < 14; n++) {
    const px = (jitter(n, 3) * W + Math.sin(t * .5 + n * 2.1) * 14 + W) % W;
    const py = (jitter(n, 8) * H + Math.cos(t * .4 + n * 1.7) * 10 + H) % H;
    if (!vis(px, py, 4)) continue;
    const tw = .5 + .5 * Math.sin(t * (dark > .5 ? 2.6 : 1.4) + n * 2.4);
    ell(x, px, py, dark > .5 ? 1.7 : 1.3, dark > .5 ? 1.7 : 1.3,
      dark > .5 ? "rgba(255,230,140," + (.75 * tw * dark).toFixed(3) + ")" : "rgba(255,250,215," + (.4 * tw * (1 - dark)).toFixed(3) + ")");
  }
  if (dark > .45) for (let n = 0; n < 26; n++) { // stars come out with the dark
    const sx = jitter(n, 31) * W, sy = jitter(n, 37) * H * .8;
    if (!vis(sx, sy, 4)) continue;
    const tw = .45 + .55 * Math.sin(t * (1 + jitter(n, 21)) + n * 2.7);
    ell(x, sx, sy, 1.15, 1.15, "rgba(235,242,255," + (.8 * tw * dark).toFixed(3) + ")");
  }
  if (dark < .5) for (let n = 0; n < 2; n++) { // butterflies wander the meadow
    const bx = (jitter(n, 41) * W + Math.sin(t * .33 + n * 2.4) * W * .16 + W) % W;
    const by = H * (.3 + n * .22) + Math.sin(t * 1.7 + n * 3) * 16;
    if (!vis(bx, by, 10)) continue;
    const flap = Math.abs(Math.sin(t * 11 + n * 2)) * 3.4 + .8, col = n ? "#e8a7c9" : "#f2d06b";
    ell(x, bx - flap, by, 3.4, 2.3, col); ell(x, bx + flap, by, 3.4, 2.3, col);
    ell(x, bx, by, .9, 2.4, "#3a2e22");
  }
  if (dark < .8) for (let n = 0; n < 7; n++) { // leaves drift down through the trees
    const ph = (t * .07 + jitter(n, 51)) % 1;
    const lx = (jitter(n, 53) * W + Math.sin(ph * 12 + n) * 18 + W) % W, ly = ph * H;
    if (vis(lx, ly, 4)) ell(x, lx, ly, 2.2, 1.3, "rgba(150,180,90," + (.55 * (1 - dark)).toFixed(3) + ")");
  }
  if (dark < .6) { // a bird crosses now and then, wings beating
    const ph = (t % 26) / 26;
    if (ph < .32) {
      const bx = ph / .32 * (W + 60) - 30, by = H * .16 + Math.sin(ph * 40) * 6, flap = Math.sin(t * 10) * 4;
      if (vis(bx, by, 12)) {
        line(x, { x: bx - 7, y: by + flap }, { x: bx, y: by }, "rgba(30,40,36,.75)", 1.8);
        line(x, { x: bx, y: by }, { x: bx + 7, y: by + flap }, "rgba(30,40,36,.75)", 1.8);
      }
    }
  }
}

// A night predator that closed in: two eyes in the dark beside the player, blinking slowly. Drawn after the night
// tint (in finish) so they glow through it; dynamic only, never in the static layers.
export function drawEyes(x, p, s, t, dark) {
  const blink = .55 + .45 * Math.sin(t * 1.7), a = (.85 * dark * Math.max(.25, blink)).toFixed(3);
  for (const dx of [-1.7, 1.7]) ell(x, p.x + dx * s, p.y, 1.15 * s, 1.5 * s, "rgba(255,214,90," + a + ")");
}

