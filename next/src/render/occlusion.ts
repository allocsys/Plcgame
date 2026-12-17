// Occlusion repaint (S1-T9, grouped per band in S3-T2): front
// static bands over the dynamic sprites behind them, clipped to
// those sprites' rects, so front trees and rocks still cover the
// hero, marker and animals. One blit per band (not per sprite),
// and only when tall detail in that band can actually cover a
// sprite behind it: a viewport of animals must not multiply
// repaint blits (89 per frame before grouping, 21 after).

import type { Ctx } from "./paint.ts";
import type { Band, BandCache } from "./static-cache.ts";

export interface OcclusionItem {
  band: number;
  rect: { x: number; y: number; width: number; height: number };
}

export function repaintOcclusion(
  x: Ctx,
  cache: BandCache,
  items: OcclusionItem[],
  bandCanvas: (bandIdx: number, band: Band) => HTMLCanvasElement = (_i, band) => band.canvas,
): void {
  const sc = cache.scale;
  for (let bandIdx = 1; bandIdx < cache.bands.length; bandIdx++) {
    const band = cache.bands[bandIdx] as Band;
    const rects = items
      .filter(
        (item) =>
          item.band < bandIdx &&
          band.tall.some(
            (r) =>
              r.x < item.rect.x + item.rect.width && r.x + r.width > item.rect.x &&
              r.y < item.rect.y + item.rect.height && r.y + r.height > item.rect.y,
          ),
      )
      .map((item) => item.rect);
    if (!rects.length) continue;
    const ux = Math.min(...rects.map((r) => r.x));
    const uy = Math.min(...rects.map((r) => r.y));
    const ux1 = Math.max(...rects.map((r) => r.x + r.width));
    const uy1 = Math.max(...rects.map((r) => r.y + r.height));
    const bx = Math.max(band.x0, ux);
    const by = Math.max(band.y0, uy);
    const bw = Math.min(band.x1, ux1) - bx;
    const bh = Math.min(band.y1, uy1) - by;
    if (bw <= 0 || bh <= 0) continue;
    x.save();
    x.beginPath();
    for (const r of rects) x.rect(r.x, r.y, r.width, r.height);
    x.clip();
    x.drawImage(bandCanvas(bandIdx, band), (bx - band.x0) * sc, (by - band.y0) * sc, bw * sc, bh * sc, bx, by, bw, bh);
    x.restore();
  }
}
