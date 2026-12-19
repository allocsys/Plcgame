// Fallback painter for when no offscreen canvas exists: tiles culled
// to the viewport, dynamic items drawn in band order.
import type { Grove } from "./grove.ts";
import type { IsoView } from "./iso.ts";
import type { ViewportRect } from "./terrain.ts";
import { drawTile } from "./terrain.ts";

export function paintDirect(
  x: CanvasRenderingContext2D, v: IsoView, rows: string[], vp: ViewportRect,
  items: { band: number; draw: () => void }[], grove?: Grove,
): void {
  const w = (rows[0] as string).length;
  const h = rows.length;
  let next = 0;
  for (let band = 0; band <= w + h - 2; band++) {
    const i0 = Math.max(0, band - (h - 1));
    const i1 = Math.min(w - 1, band);
    for (let i = i0; i <= i1; i++) {
      const j = band - i;
      const cx = v.ox + ((i - j) * v.tw) / 2;
      const cy = v.oy + ((i + j + 1) * v.th) / 2;
      if (cx + v.tw < vp.x || cx - v.tw > vp.x + vp.width || cy + v.th * 1.5 < vp.y || cy - v.th * 2.5 > vp.y + vp.height) continue;
      drawTile(x, v, rows, i, j, 0, "static", grove);
    }
    while (next < items.length && (items[next] as { band: number }).band <= band) {
      (items[next] as { draw: () => void }).draw();
      next += 1;
    }
  }
}
