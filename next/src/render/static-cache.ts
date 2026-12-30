// The static-layer cache (S1-T6 bands, S1-T9 composited scene): terrain
// and tile detail baked at t=0 into one offscreen canvas per diagonal band
// plus one composited scene canvas of the whole island picture, all at
// exact backing scale. Per frame the renderer blits the scene once and
// repaints only the bands in front of a sprite, clipped to its rect, so
// occlusion stays exact without blitting every overlapping band.
import type { Grove } from "./grove.ts";
import type { IsoView } from "./iso.ts";
import { TW } from "./iso.ts";
import { drawTile } from "./terrain.ts";

export interface Band {
  canvas: HTMLCanvasElement;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  water: [number, number][];
  // Screen rects of tall detail (trees, crags, hills) in this band:
  // the occlusion repaint only blits a front band when one of these
  // actually overlaps a sprite, so a meadow full of animals costs
  // no repaint blits (S3-T2 perf).
  tall: { x: number; y: number; width: number; height: number }[];
}

export interface BandCache {
  key: string;
  // Bumped each time tiles are repainted in place (patch-cache.ts), so
  // tinted copies of the scene know to rebuild.
  rev?: number;
  scale: number;
  bands: Band[];
  scene: HTMLCanvasElement;
}

export type MakeCanvas = (width: number, height: number) => HTMLCanvasElement;

// Static layers render at exact backing resolution so the per-frame scene
// blit is a 1:1 copy with no resampling filter (S1-T9). The old bucketing
// (nearest 1/8 octave, from scene.js) forced a filtered blit every frame,
// which software canvas raster pays for per pixel. Rebuilds during a pinch
// are avoided by the renderer's settle policy, not by bucketing.
// The whole island is one canvas, so its size is capped: at scale 4 it
// was ~14 MP (55 MB) per copy and pinching in could hang a phone.
export const MAX_SCENE_PIXELS = 10e6;

export function layerScaleFor(want: number, world?: { width: number; height: number }): number {
  const w = Number.isFinite(want) && want > 0 ? want : 1;
  const max = world ? Math.min(4, Math.sqrt(MAX_SCENE_PIXELS / (world.width * world.height))) : 4;
  return Math.min(max, Math.max(0.25, w));
}

// Paint every tile once into its band and once into the scene, in painter
// order. Throws when offscreen canvases are unavailable; the renderer
// catches and falls back to painting directly.
export function buildStaticCache(
  makeCanvas: MakeCanvas, v: IsoView, rows: string[], key: string, scale: number,
  grove?: Grove,
): BandCache {
  const steps = staticCacheSteps(makeCanvas, v, rows, key, scale, grove);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

// The same build, pausing after each band so it can be spread over frames.
// The sea gradient, world-anchored over the picture height, under sx's
// current transform.
export function fillSea(sx: CanvasRenderingContext2D, v: IsoView): void {
  const grad = sx.createLinearGradient(0, 0, 0, v.height);
  grad.addColorStop(0, "#35708f"); // sunlit teal at the horizon
  grad.addColorStop(0.45, "#26597f");
  grad.addColorStop(1, "#14324f"); // deep water toward the viewer
  sx.fillStyle = grad;
  sx.fillRect(0, 0, v.width, v.height);
}

export function* staticCacheSteps(
  makeCanvas: MakeCanvas, v: IsoView, rows: string[], key: string, scale: number,
  grove?: Grove,
): Generator<void, BandCache> {
  const w = (rows[0] as string).length;
  const h = rows.length;
  const s = v.tw / TW;
  const scene = makeCanvas(Math.ceil(v.width * scale), Math.ceil(v.height * scale));
  const sx = scene.getContext("2d");
  if (!sx || typeof sx.setTransform !== "function") throw new Error("no offscreen canvas");
  sx.setTransform(scale, 0, 0, scale, 0, 0);
  // Bake the sea gradient into the scene so it is opaque and the frame
  // needs one blit, not a sea fill plus a scene blit (S1-T9). The
  // gradient is world-anchored over the picture height; the renderer
  // fills the viewport strips outside the picture with the same gradient.
  fillSea(sx, v);
  sx.setTransform(1, 0, 0, 1, 0, 0);
  const bands: Band[] = [];
  // One-pixel canvas the scene is read into to flush its pending draws.
  let scratch: HTMLCanvasElement | null = null;
  for (let band = 0; band <= w + h - 2; band++) {
    const i0 = Math.max(0, band - (h - 1));
    const i1 = Math.min(w - 1, band);
    const cy = v.oy + ((band + 1) * v.th) / 2;
    // The left and top edges sit on whole device pixels, so the band
    // copies into the scene 1:1.
    const snap = (value: number): number => Math.floor(Math.max(0, value) * scale) / scale;
    const x0 = snap(v.ox + ((2 * i0 - band) * v.tw) / 2 - v.tw / 2 - 3 * s);
    const x1 = Math.min(v.width, v.ox + ((2 * i1 - band) * v.tw) / 2 + v.tw / 2 + 3 * s);
    const y0 = snap(cy - 40 * s);
    const y1 = Math.min(v.height, cy + 13 * s);
    const canvas = makeCanvas(Math.ceil((x1 - x0) * scale), Math.ceil((y1 - y0) * scale));
    const bx = canvas.getContext("2d");
    if (!bx || typeof bx.setTransform !== "function") throw new Error("no offscreen canvas");
    bx.setTransform(scale, 0, 0, scale, -x0 * scale, -y0 * scale);
    const water: [number, number][] = [];
    const tall: Band["tall"] = [];
    for (let i = i0; i <= i1; i++) {
      const j = band - i;
      drawTile(bx, v, rows, i, j, 0, "static", grove);
      const code = rows[j]?.[i];
      if (code === "W") water.push([i, j]);
      if (code === "F" || code === "R" || code === "H") {
        const cx = v.ox + ((i - j) * v.tw) / 2;
        const tileCy = v.oy + ((i + j + 1) * v.th) / 2;
        tall.push({ x: cx - 16 * s, y: tileCy - 38 * s, width: 32 * s, height: 46 * s });
      }
    }
    // Compose the scene from the finished band rather than painting the
    // tiles twice: canvas draws are deferred until first use, and this
    // copy rasterizes the band in the frame that built it.
    sx.drawImage(canvas, Math.round(x0 * scale), Math.round(y0 * scale));
    // The scene's copy of this band is still pending, and the scene would
    // raster all of them on its first visible blit: one 200-400 ms frame at
    // 4x throttle. Read one pixel back so each band's copy lands in the
    // frame that built it, which is what makes a spread-out build spread out.
    try {
      scratch ??= makeCanvas(1, 1);
      scratch.getContext("2d")?.drawImage(scene, 0, 0, 1, 1, 0, 0, 1, 1);
    } catch {
      // Best effort: the raster still happens, only later.
    }
    bands.push({ canvas, x0, y0, x1, y1, water, tall });
    yield;
  }
  return { key, scale, bands, scene };
}

// Cache-build time allowed per frame for a spread-out build.
const SLICE_MS = 2;

// Advance a spread-out build by one frame's slice (at least one band);
// the finished cache once done, else null.
export function sliceBuild(
  steps: Generator<void, BandCache>, now: () => number,
): BandCache | null {
  const start = now();
  do {
    const step = steps.next();
    if (step.done) return step.value;
  } while (now() - start < SLICE_MS);
  return null;
}
