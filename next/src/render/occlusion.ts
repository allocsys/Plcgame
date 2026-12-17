// Occlusion repaint (S1-T9, grouped per band in S3-T2): front
// static bands over the dynamic sprites behind them, clipped to
// those sprites' rects, so front trees and rocks still cover the
// hero, marker and animals. One blit per band (not per sprite),
// and only when tall detail in that band can actually cover a
// sprite behind it: a viewport of animals must not multiply
// repaint blits (89 per frame before grouping, 21 after).
// Allocation-free per frame (S3-T5 perf): no filter/map/spread in
// the band loop, and bands too far in front to overlap a sprite
// rect (tall detail is 46 sprite units, a band step is 8) skip.

import type { Ctx } from "./paint.ts";
import type { Band, BandCache } from "./static-cache.ts";

export interface OcclusionItem {
  band: number;
  occlude?: boolean;
  rect: { x: number; y: number; width: number; height: number };
}

const MAX_BAND_GAP = 12;

export function repaintOcclusion(
  x: Ctx,
  cache: BandCache,
  items: OcclusionItem[],
  bandCanvas: (bandIdx: number, band: Band) => HTMLCanvasElement = (_i, band) => band.canvas,
): void {
  if (!items.length) return;
  const sc = cache.scale;
  let minBand = Number.POSITIVE_INFINITY;
  let maxBand = 0;
  for (const item of items) {
    if (item.occlude === false) continue;
    if (item.band < minBand) minBand = item.band;
    if (item.band > maxBand) maxBand = item.band;
  }
  const first = Math.max(1, minBand + 1);
  const last = Math.min(cache.bands.length - 1, maxBand + MAX_BAND_GAP);
  for (let bandIdx = first; bandIdx <= last; bandIdx++) {
    const band = cache.bands[bandIdx] as Band;
    if (!band.tall.length) continue;
    let ux = Number.POSITIVE_INFINITY;
    let uy = Number.POSITIVE_INFINITY;
    let ux1 = Number.NEGATIVE_INFINITY;
    let uy1 = Number.NEGATIVE_INFINITY;
    let hasAny = false;
    const clipRects: OcclusionItem["rect"][] = [];
    for (const item of items) {
      if (item.occlude === false) continue;
      if (item.band >= bandIdx || bandIdx - item.band > MAX_BAND_GAP) continue;
      const r = item.rect;
      let overlaps = false;
      for (const t of band.tall) {
        if (t.x < r.x + r.width && t.x + t.width > r.x &&
            t.y < r.y + r.height && t.y + t.height > r.y) {
          overlaps = true;
          break;
        }
      }
      if (!overlaps) continue;
      hasAny = true;
      clipRects.push(r);
      if (r.x < ux) ux = r.x;
      if (r.y < uy) uy = r.y;
      if (r.x + r.width > ux1) ux1 = r.x + r.width;
      if (r.y + r.height > uy1) uy1 = r.y + r.height;
    }
    if (!hasAny) continue;
    const bx = Math.max(band.x0, ux);
    const by = Math.max(band.y0, uy);
    const bw = Math.min(band.x1, ux1) - bx;
    const bh = Math.min(band.y1, uy1) - by;
    if (bw <= 0 || bh <= 0) continue;
    x.save();
    x.beginPath();
    for (const r of clipRects) x.rect(r.x, r.y, r.width, r.height);
    x.clip();
    x.drawImage(bandCanvas(bandIdx, band), (bx - band.x0) * sc, (by - band.y0) * sc, bw * sc, bh * sc, bx, by, bw, bh);
    x.restore();
  }
}
