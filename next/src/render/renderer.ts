// Canvas renderer (S1-T6, plan.md 6.6): isometric painter, static
// band cache, interpolation, follow camera, viewport culling,
// pixel-ratio cap 2. Reads state, holds no game logic. Per frame
// the static picture is one scene blit (S1-T9); front bands repaint
// clipped to sprite rects so trees still occlude the hero.
import type { SimState } from "../sim/state.ts";
import { AdaptiveRatio } from "./adaptive-ratio.ts";
import type { Camera, IsoView } from "./iso.ts";
import {
  TW, capPixelRatio, clampCam, clampZoom, toScreen, view, zoomFor,
} from "./iso.ts";
import type { ActorSnapshot } from "./interpolate.ts";
import { interpolateActor } from "./interpolate.ts";
import { drawSkyForState, seaStripColor, skyTintForState } from "./weather.ts";
import { buildDynamicItems } from "./dynamic-items.ts";
import { repaintOcclusion } from "./occlusion.ts";
import { up } from "./paint.ts";
import type { ViewportRect } from "./terrain.ts";
import { drawSeaSparkle, drawSparkles, drawTile } from "./terrain.ts";
import type { Band, BandCache, MakeCanvas } from "./static-cache.ts";
import { buildStaticCache, layerScaleFor, sliceBuild, staticCacheSteps } from "./static-cache.ts";

export type { MakeCanvas } from "./static-cache.ts";
export { layerScaleFor } from "./static-cache.ts";

const LIFT = 34; // room above the island for trees/hero
// World px across the viewport at follow zoom (plan.md 12.15:
// the world fills the screen, hero reads at phone size).
const FOLLOW_TARGET_PX = 240;


export interface FrameInfo {
  // The camera this frame was drawn with (CSS px space).
  cam: Camera;
  // Follow zoom and fit zoom, for clamping manual gestures.
  followZoom: number;
  fitZoom: number;
  // World picture size in world px.
  worldWidth: number;
  worldHeight: number;
  view: IsoView;
  cssWidth: number;
  cssHeight: number;
}

export interface DrawInput {
  // Actor positions before the last sim step, keyed by actor id.
  prev: Record<number, ActorSnapshot>;
  curr: SimState;
  alpha: number;
  // Manual camera from drag/pinch/wheel, or null to follow the hero.
  manual: Camera | null;
  // Seconds, for sway, sparkle and the walk cycle.
  time: number;
}


interface Layers {
  cache: BandCache;
  tintedScene: HTMLCanvasElement | null;
  tintedKey: string;
  tintedBands: Map<number, HTMLCanvasElement>;
}

const defaultMakeCanvas: MakeCanvas = (width, height) => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
};


export class Renderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private makeCanvas: MakeCanvas;
  private cssWidth = 0;
  private cssHeight = 0;
  private pixelRatio = 1;
  private cache: BandCache | null = null;
  private cacheFailed = false;
  // Tinted copy of the static scene (sky tint baked in), rebuilt
  // only when the tint bucket or scene changes.
  private tintedScene: HTMLCanvasElement | null = null;
  private tintedKey = "";
  private tintedBands = new Map<number, HTMLCanvasElement>();
  // Backing-zoom settle tracking for the exact-scale cache (see ensureCache).
  private lastBackingZoom = 0;
  private stableZoomFrames = 0;
  // Caches: geometry key (rows.join per frame allocated a whole
  // island string) and the flattened sparkle water-tile list.
  private geometryRows: string[] | null = null;
  private geometryKey = "";
  private sparkleCache: BandCache | null = null;
  private sparkleWater: [number, number][] = [];
  private basePixelRatio = 1;
  private adaptive = new AdaptiveRatio();
  // Raise in progress: cache built a slice per frame at the old ratio.
  private raise: { ratio: number; key?: string; steps?: Generator<void, BandCache> } | null = null;
  // The layers from the other side of a raise, kept so dropping back
  // (or raising again) swaps them in without rebuilding.
  private spare: Layers | null = null;
  private now: () => number;

  constructor(canvas: HTMLCanvasElement, makeCanvas: MakeCanvas = defaultMakeCanvas,
    now: () => number = () => performance.now()) {
    this.now = now;
    this.canvas = canvas;
    // Opaque canvas (sea paints every pixel): alpha:false skips
    // compositor blending (S1-T9: missed frames 27% -> 10%).
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.makeCanvas = makeCanvas;
  }

  // Size the backing store to the CSS size at the capped pixel ratio.
  // Resizing reallocates (and clears) it, so only do it on a real change.
  resize(cssWidth: number, cssHeight: number, devicePixelRatio: number): void {
    this.raise = null;
    this.cssWidth = Math.max(0, Math.floor(cssWidth));
    this.cssHeight = Math.max(0, Math.floor(cssHeight));
    this.basePixelRatio = capPixelRatio(devicePixelRatio);
    this.pixelRatio = Math.min(this.basePixelRatio, this.adaptive.cap);
    const bw = Math.round(this.cssWidth * this.pixelRatio);
    const bh = Math.round(this.cssHeight * this.pixelRatio);
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
    }
  }

  draw(input: DrawInput): FrameInfo | null {
    if (this.adaptive.frame(input.time, this.pixelRatio, this.basePixelRatio)) {
      const next = Math.min(this.basePixelRatio, this.adaptive.cap);
      // Dropping is urgent; raising can wait for its cache.
      if (next > this.pixelRatio) this.raise = { ratio: next };
      else this.resize(this.cssWidth, this.cssHeight, this.basePixelRatio);
    }
    const x = this.ctx;
    const rows = input.curr.world.tiles;
    if (!x || !rows.length || !rows[0]?.length || this.cssWidth <= 0 || this.cssHeight <= 0) return null;
    const v = view(input.curr.world.width, input.curr.world.height, { lift: LIFT });
    const hero = input.curr.actors[0];
    const heroAt = hero ? interpolateActor(input.prev[hero.id], hero, input.alpha) : null;

    const followZoom = zoomFor(this.cssWidth, this.cssHeight, v.width, v.height, {
      target: FOLLOW_TARGET_PX,
    });
    const fitZoom = Math.min(this.cssWidth / v.width, this.cssHeight / v.height);
    const focus = heroAt ? toScreen(v, heroAt.x, heroAt.y) : { x: v.width / 2, y: v.height / 2 };
    // Follow centres the hero (clampCam keeps the centre inside
    // the island plus a margin), not the old edge-stopping frame.
    const follow = clampCam(
      {
        zoom: followZoom,
        tx: this.cssWidth / 2 - focus.x * followZoom,
        ty: this.cssHeight / 2 - (focus.y - 8) * followZoom,
      },
      v.width, v.height, this.cssWidth, this.cssHeight,
    );
    const cam = input.manual
      ? clampCam(
          { ...input.manual, zoom: clampZoom(input.manual.zoom, followZoom, fitZoom) },
          v.width, v.height, this.cssWidth, this.cssHeight,
        )
      : follow;

    if (this.raise) this.advanceRaise(v, rows, cam.zoom);
    const dpr = this.pixelRatio;
    const viewport: ViewportRect = {
      x: -cam.tx / cam.zoom,
      y: -cam.ty / cam.zoom,
      width: this.cssWidth / cam.zoom,
      height: this.cssHeight / cam.zoom,
    };
    const cache = this.cacheFailed ? null : this.ensureCache(v, rows, dpr * cam.zoom);
    const tint = skyTintForState(input.curr, input.time);
    x.setTransform(dpr * cam.zoom, 0, 0, dpr * cam.zoom, dpr * cam.tx, dpr * cam.ty);
    this.paintSea(x, v, viewport, cache !== null, tint);
    this.paintWorld(x, v, rows, input, heroAt, viewport, cam, dpr, cache, tint);
    return {
      cam,
      followZoom,
      fitZoom,
      worldWidth: v.width,
      worldHeight: v.height,
      view: v,
      cssWidth: this.cssWidth,
      cssHeight: this.cssHeight,
    };
  }

  // Sea: baked into the scene with the cache, so per frame only
  // viewport strips outside the picture fill (S1-T9).
  private paintSea(
    x: CanvasRenderingContext2D, v: IsoView, vp: ViewportRect, baked: boolean,
    tint: string | null,
  ): void {
    const strips: [number, number, number, number][] = [];
    if (!baked) {
      strips.push([vp.x, vp.y, vp.width, vp.height]);
    } else {
      if (vp.y < 0) strips.push([vp.x, vp.y, vp.width, -vp.y]);
      const below = vp.y + vp.height - v.height;
      if (below > 0) strips.push([vp.x, v.height, vp.width, below]);
      if (vp.x < 0) strips.push([vp.x, 0, -vp.x, v.height]);
      const right = vp.x + vp.width - v.width;
      if (right > 0) strips.push([v.width, 0, right, v.height]);
    }
    if (!strips.length) return;
    x.fillStyle = seaStripColor(tint);
    for (const [sx, sy, sw, sh] of strips) x.fillRect(sx, sy, sw, sh);
  }

  // The static scene with the sky tint baked in, rebuilt only when
  // the tint bucket or the scene itself changes.
  private sceneWithTint(cache: BandCache, tint: string | null): HTMLCanvasElement {
    if (!tint) return cache.scene;
    const key = `${cache.key}|${tint}`;
    if (this.tintedScene && this.tintedKey === key) return this.tintedScene;
    this.tintedBands.clear();
    try {
      const canvas = this.makeCanvas(cache.scene.width, cache.scene.height);
      const cx = canvas.getContext("2d");
      if (!cx) return cache.scene;
      cx.drawImage(cache.scene, 0, 0);
      cx.fillStyle = tint;
      cx.fillRect(0, 0, canvas.width, canvas.height);
      this.tintedScene = canvas;
      this.tintedKey = key;
      return canvas;
    } catch {
      return cache.scene;
    }
  }

  private paintWorld(
    x: CanvasRenderingContext2D, v: IsoView, rows: string[], input: DrawInput,
    heroAt: ReturnType<typeof interpolateActor> | null, vp: ViewportRect,
    cam: Camera, dpr: number, cache: BandCache | null, tint: string | null,
  ): void {
    const backingZoom = dpr * cam.zoom;
    const s = v.tw / TW;
    const t = input.time;
    const hero = input.curr.actors[0];
    const items = buildDynamicItems(x, v, rows, input.curr, heroAt, vp, s, t, input.prev, input.alpha, backingZoom);

    const sky = (): void =>
      drawSkyForState(x, vp, v, rows, input.curr, heroAt, t, s);
    if (!cache) {
      // No offscreen canvas here: paint directly, culled to the
      // viewport, with the tint as a plain fill (fallback path).
      drawSeaSparkle(x, v, rows, vp, t);
      this.paintDirect(x, v, rows, vp, items);
      if (tint) {
        x.fillStyle = tint;
        x.fillRect(vp.x - 2, vp.y - 2, vp.width + 4, vp.height + 4);
      }
      sky();
      return;
    }
    const scene = this.sceneWithTint(cache, tint);
    const sc = cache.scale;
    // One blit of the static picture, clipped to the viewport:
    // 1:1 integer-aligned at exact backing scale, else filtered.
    if (Math.abs(sc - backingZoom) < 1e-9) {
      const offsetX = Math.round(dpr * cam.tx);
      const offsetY = Math.round(dpr * cam.ty);
      const sx = Math.max(0, -offsetX);
      const sy = Math.max(0, -offsetY);
      const sw = Math.min(scene.width - sx, this.canvas.width - (offsetX + sx));
      const sh = Math.min(scene.height - sy, this.canvas.height - (offsetY + sy));
      if (sw > 0 && sh > 0) {
        x.save();
        x.setTransform(1, 0, 0, 1, 0, 0);
        x.drawImage(scene, sx, sy, sw, sh, offsetX + sx, offsetY + sy, sw, sh);
        x.restore();
      }
    } else {
      const dx = Math.max(0, vp.x);
      const dy = Math.max(0, vp.y);
      const dw = Math.min(v.width, vp.x + vp.width) - dx;
      const dh = Math.min(v.height, vp.y + vp.height) - dy;
      if (dw > 0 && dh > 0) {
        x.drawImage(scene, dx * sc, dy * sc, dw * sc, dh * sc, dx, dy, dw, dh);
      }
    }
    drawSeaSparkle(x, v, rows, vp, t);
    // Water sparkle over the static picture (S1-T9 tradeoff).
    if (this.sparkleCache !== cache) {
      this.sparkleCache = cache;
      this.sparkleWater = cache.bands.flatMap((band) => band.water);
    }
    const sparkleTiles: [number, number][] = [];
    for (const [i, j] of this.sparkleWater) {
      const cx = v.ox + ((i - j) * v.tw) / 2;
      const cy = v.oy + ((i + j + 1) * v.th) / 2;
      if (cx + 24 >= vp.x && cx - 24 <= vp.x + vp.width && cy + 24 >= vp.y && cy - 24 <= vp.y + vp.height) {
        sparkleTiles.push([i, j]);
      }
    }
    if (sparkleTiles.length) drawSparkles(x, v, rows, sparkleTiles, t);
    for (const item of items) item.draw();
    // Occlusion bands get the scene's baked tint, lazily per band.
    repaintOcclusion(x, cache, items, (bandIdx, band) => {
      if (!tint) return band.canvas;
      let canvas = this.tintedBands.get(bandIdx);
      if (!canvas) {
        try {
          canvas = this.makeCanvas(band.canvas.width, band.canvas.height);
          const cx = canvas.getContext("2d");
          if (!cx) return band.canvas;
          cx.drawImage(band.canvas, 0, 0);
          cx.globalCompositeOperation = "source-atop";
          cx.fillStyle = tint;
          cx.fillRect(0, 0, canvas.width, canvas.height);
          this.tintedBands.set(bandIdx, canvas);
        } catch {
          return band.canvas;
        }
      }
      return canvas;
    });
    sky();
  }

  private paintDirect(
    x: CanvasRenderingContext2D, v: IsoView, rows: string[], vp: ViewportRect,
    items: { band: number; draw: () => void }[],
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
        drawTile(x, v, rows, i, j, 0, "static");
      }
      while (next < items.length && (items[next] as { band: number }).band <= band) {
        (items[next] as { draw: () => void }).draw();
        next += 1;
      }
    }
  }

  // Build/reuse static bands + scene; null when offscreen fails.
  private geometry(v: IsoView, rows: string[]): string {
    if (this.geometryRows !== rows) {
      this.geometryRows = rows;
      this.geometryKey = [rows.join("/"), v.tw, v.th, v.ox, v.oy, v.width, v.height].join("|");
    }
    return this.geometryKey;
  }

  // Advance the raise; swap ratio and cache together when complete.
  private advanceRaise(v: IsoView, rows: string[], zoom: number): void {
    const raise = this.raise;
    if (!raise) return;
    if (this.cacheFailed || !this.cache) {
      this.resize(this.cssWidth, this.cssHeight, this.basePixelRatio);
      return;
    }
    const scale = layerScaleFor(raise.ratio * zoom);
    const key = `${this.geometry(v, rows)}|${scale}`;
    if (this.spare?.cache.key === key) {
      this.resize(this.cssWidth, this.cssHeight, this.basePixelRatio);
      this.swapSpare();
      this.lastBackingZoom = raise.ratio * zoom;
      return;
    }
    if (!raise.steps || raise.key !== key) {
      raise.key = key;
      raise.steps = staticCacheSteps(this.makeCanvas, v, rows, key, scale);
    }
    try {
      const built = sliceBuild(raise.steps, this.now);
      if (!built) return;
      this.resize(this.cssWidth, this.cssHeight, this.basePixelRatio);
      this.spare = this.layers(this.cache);
      this.cache = built;
      this.tintedScene = null;
      this.tintedBands = new Map();
      this.lastBackingZoom = raise.ratio * zoom;
    } catch {
      // Out of canvas memory: stay at the current ratio.
      this.raise = null;
    }
  }

  private layers(cache: BandCache): Layers {
    return { cache, tintedScene: this.tintedScene, tintedKey: this.tintedKey, tintedBands: this.tintedBands };
  }

  // Exchange the current layers with the spare ones.
  private swapSpare(): BandCache {
    const next = this.spare as Layers;
    this.spare = this.cache ? this.layers(this.cache) : null;
    this.cache = next.cache;
    this.tintedScene = next.tintedScene;
    this.tintedKey = next.tintedKey;
    this.tintedBands = next.tintedBands;
    return next.cache;
  }

  private ensureCache(v: IsoView, rows: string[], backingZoom: number): BandCache | null {
    // Settle policy: during a pinch keep the stale scale until
    // the zoom is stable for a few frames.
    if (backingZoom === this.lastBackingZoom) this.stableZoomFrames += 1;
    else {
      this.lastBackingZoom = backingZoom;
      this.stableZoomFrames = 0;
    }
    const geometry = this.geometry(v, rows);
    if (this.cache && this.cache.key.startsWith(`${geometry}|`)) {
      const drift = Math.abs(this.cache.scale / layerScaleFor(backingZoom) - 1);
      if (drift < 1e-9) return this.cache;
      if (drift <= 0.08 && this.stableZoomFrames < 15) return this.cache;
    }
    const scale = layerScaleFor(backingZoom);
    if (this.spare?.cache.key === `${geometry}|${scale}`) return this.swapSpare();
    this.spare = null;
    try {
      this.cache = buildStaticCache(this.makeCanvas, v, rows, `${geometry}|${scale}`, scale);
      return this.cache;
    } catch {
      this.cacheFailed = true;
      this.cache = null;
      return null;
    }
  }
}
