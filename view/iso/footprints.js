// Footprints (plan.md R4.4): the recent trail, scene-only — the view remembers where he
// walked; nothing is saved. Grouped by alpha so a frame batches same-colour prints.
import { ells, line, spot } from "./paint.js";

// ---- Footprints (brainstorm 6): the recent trail, scene-only (the view remembers where he walked; nothing is
// saved). o.prints is oldest-first [{ x, y, age (seconds), dog }], capped here at the last 18 however many are
// passed. Prints hold in sand and mud, faint on grass and forest, none on rock or water; winter snow holds
// them stronger, rain washes them out. Grouped by diagonal band so front tiles occlude them exactly, and
// batched by alpha bucket within a band, so a full trail costs a few dozen ops at most.
const PRINT_ALPHA = [.14, .24, .36, .52];
export function printGroups(v, rows, o, s, vp) {
  const list = (Array.isArray(o.prints) ? o.prints : []).filter(q => q && Number.isInteger(q.x) && Number.isInteger(q.y)
    && q.y >= 0 && q.y < rows.length && q.x >= 0 && q.x < rows[0].length).slice(-18);
  const groups = new Map(), ground = { S: 1, M: 1, G: .55, F: .5, H: .45 };
  const sky = { drizzle: .65, rain: .4, storm: .25, thunder: .25, fog: .85 }[o.weather] ?? 1;
  const season = o.season === "winter" ? 1.35 : o.season === "autumn" ? .9 : 1;
  list.forEach((q, idx) => {
    const g = ground[rows[q.y][q.x]]; if (!g) return;
    const age = Number.isFinite(q.age) && q.age > 0 ? q.age : 0;
    const a = .58 * g * season * sky * Math.max(0, 1 - age / 90) * (.35 + .65 * (idx + 1) / list.length);
    if (a < .04) return;
    const p = spot(v, rows, q.x, q.y);
    if (vp && (p.x + 8 < vp.x || p.x - 8 > vp.x + vp.width || p.y + 8 < vp.y || p.y - 8 > vp.y + vp.height)) return;
    const prev = list[idx - 1], next = list[idx + 1]; // step sideways off the line of travel, alternating feet
    let dx = (next ? next.x : q.x) - (prev ? prev.x : q.x), dy = (next ? next.y : q.y) - (prev ? prev.y : q.y);
    const m = Math.hypot(dx, dy) || 1; dx /= m; dy /= m;
    const side = (idx % 2 ? 1 : -1) * (q.dog ? 1.4 : 2.3) * s;
    const cx = p.x + (dx - dy) * side * .7, cy = p.y + (dx + dy) * side * .35 + 1.2 * s;
    const bucket = a < .19 ? 0 : a < .30 ? 1 : a < .44 ? 2 : 3, band = q.x + q.y;
    if (!groups.has(band)) groups.set(band, [[], [], [], []]);
    groups.get(band)[bucket].push([cx, cy, (q.dog ? 1.5 : 2.4) * s, (q.dog ? .8 : 1.2) * s]);
  });
  return groups;
}
export function drawPrintGroup(x, group) {
  if (!group) return;
  group.forEach((list, b) => { if (list.length) ells(x, list, "rgba(58,42,26," + PRINT_ALPHA[b] + ")") });
}

