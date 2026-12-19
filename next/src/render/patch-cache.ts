// In-place repaint of a few tiles of the static cache (WORLD-2): a tree
// falls or grows back, so the band holding that tile is redrawn and the
// scene picture is recomposed only around the tile. Rare (one tile per
// chop that drops a tree), so it trades a small cost then for no per-frame
// cost. Throws when offscreen canvases are unavailable; the caller drops
// the cache and rebuilds it.
import type { Grove } from "./grove.ts";
import type { IsoView } from "./iso.ts";
import { TW } from "./iso.ts";
import type { BandCache } from "./static-cache.ts";
import { fillSea } from "./static-cache.ts";
import { drawTile } from "./terrain.ts";

export function patchTiles(
  cache: BandCache, v: IsoView, rows: string[],
  tiles: readonly { i: number; j: number }[], grove: Grove,
): void {
  if (!tiles.length) return;
  const w = (rows[0] as string).length;
  const h = rows.length;
  const sc = cache.scale;
  const s = v.tw / TW;
  // Each affected band is cleared and redrawn once.
  const done = new Set<number>();
  for (const { i, j } of tiles) {
    const index = i + j;
    if (done.has(index)) continue;
    done.add(index);
    const band = cache.bands[index];
    if (!band) continue;
    const bx = band.canvas.getContext("2d");
    if (!bx) throw new Error("no offscreen canvas");
    bx.setTransform(1, 0, 0, 1, 0, 0);
    bx.clearRect(0, 0, band.canvas.width, band.canvas.height);
    bx.setTransform(sc, 0, 0, sc, -band.x0 * sc, -band.y0 * sc);
    const i0 = Math.max(0, index - (h - 1));
    const i1 = Math.min(w - 1, index);
    for (let a = i0; a <= i1; a++) drawTile(bx, v, rows, a, index - a, 0, "static", grove);
  }
  // The scene is the sea plus every band in painter order: redo that
  // inside a clip around each changed tile (trees reach well above it).
  const sx = cache.scene.getContext("2d");
  if (!sx) throw new Error("no offscreen canvas");
  for (const { i, j } of tiles) {
    const cx = v.ox + ((i - j) * v.tw) / 2;
    const cy = v.oy + ((i + j + 1) * v.th) / 2;
    const x0 = cx - 18 * s;
    const x1 = cx + 18 * s;
    const y0 = cy - 44 * s;
    const y1 = cy + 12 * s;
    sx.save();
    sx.setTransform(1, 0, 0, 1, 0, 0);
    sx.beginPath();
    sx.rect(Math.floor(x0 * sc), Math.floor(y0 * sc), Math.ceil((x1 - x0) * sc) + 1, Math.ceil((y1 - y0) * sc) + 1);
    sx.clip();
    sx.setTransform(sc, 0, 0, sc, 0, 0);
    fillSea(sx, v);
    sx.setTransform(1, 0, 0, 1, 0, 0);
    for (const band of cache.bands) {
      if (band.x1 < x0 || band.x0 > x1 || band.y1 < y0 || band.y0 > y1) continue;
      sx.drawImage(band.canvas, Math.round(band.x0 * sc), Math.round(band.y0 * sc));
    }
    sx.restore();
  }
  cache.rev = (cache.rev ?? 0) + 1;
}
