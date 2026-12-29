// Canvas renderer (S1-T6, plan.md 6.6): isometric painter, static
// band cache, interpolation, follow camera, viewport culling,
// pixel-ratio cap 2. Reads state, holds no game logic. Per frame
// the static picture is one scene blit (S1-T9); front bands repaint
// clipped to sprite rects so trees still occlude the hero.
import type { SimState } from "../sim/state.ts";
import { AdaptiveRatio } from "./adaptive-ratio.ts";
import { adriftFollowZoom, isAdrift } from "./adrift-view.ts";
import type { Camera, IsoView } from "./iso.ts";
import {
  TW, capPixelRatio, clampCam, clampZoom, toScreen, view, zoomFor,
} from "./iso.ts";
import type { ActorSnapshot } from "./interpolate.ts";
import { interpolateActor } from "./interpolate.ts";
import { drawSkyForState, seaStripColor, skyTintForState } from "./weather.ts";
import { Corpses } from "./corpses.ts";
import { Darkness } from "./darkness.ts"; import { drawFalseLandmark } from "./false-landmark.ts";
import { buildDynamicItems } from "./dynamic-items.ts";
import { withFalls } from "./felling.ts";
import type { TreeChange } from "./grove.ts";
import { groundKey, markGround } from "./ground-marks.ts";
import { GroveLayer } from "./grove-layer.ts";
import { blitScene } from "./scene-blit.ts";
import { repaintOcclusion } from "./occlusion.ts";
import { up } from "./paint.ts";
import type { ViewportRect } from "./terrain.ts";
import { drawSeaSparkle, drawSparkles } from "./terrain.ts";
import { paintDirect } from "./direct-paint.ts";
import { TintLayers } from "./tint-layers.ts";
import type { BandCache, MakeCanvas } from "./static-cache.ts";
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
  // Zoom the follow camera keeps (clamped like a manual zoom); null or
  // absent means the default follow zoom.
  followScale?: number | null;
  // Seconds, for sway, sparkle and the walk cycle.
  time: number;
}


interface Layers { cache: BandCache; tint: TintLayers }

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
  // Trees felled or regrown, polled from the sim (WORLD-2).
  private grove = new GroveLayer();
  readonly corpses = new Corpses(); // hunted animals dying; main.ts feeds the events
  // Sky-tinted copies of the scene and bands for the current cache.
  private tint = new TintLayers();
  private darkness = new Darkness();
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
  // Off (?adapt=0): the perf gate measures the full ratio (#243).
  adapt = true;
  // Ratio change in progress (a raise or a drop): cache built a slice per
  // frame at the old ratio, then its tinted layers warmed a few per frame
  // before the swap.
  private raise: { ratio: number; key?: string; steps?: Generator<void, BandCache>;
    built?: BandCache; warm?: TintLayers } | null = null;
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

  // Pixel ratio the backing store is at now (below the base once adapted).
  get ratio(): number {
    return this.pixelRatio;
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
    if (this.adapt && this.adaptive.frame(input.time, this.pixelRatio, this.basePixelRatio)) {
      const next = Math.min(this.basePixelRatio, this.adaptive.cap);
      // Raise or drop, the new ratio swaps in with its cache built a slice
      // per frame (or the kept spare). A drop used to resize and rebuild
      // every band in this one frame: a 300 ms freeze at 4x throttle,
      // right when the frames were already slow.
      if (next !== this.pixelRatio) this.raise = { ratio: next };
      else this.resize(this.cssWidth, this.cssHeight, this.basePixelRatio);
    }
    const x = this.ctx;
    const rows = input.curr.world.tiles;
    if (!x || !rows.length || !rows[0]?.length || this.cssWidth <= 0 || this.cssHeight <= 0) return null;
    markGround(input.curr);
    const v = view(input.curr.world.width, input.curr.world.height, { lift: LIFT });
    const hero = input.curr.actors[0];
    const heroAt = hero ? interpolateActor(input.prev[hero.id], hero, input.alpha) : null;

    const followZoom = zoomFor(this.cssWidth, this.cssHeight, v.width, v.height, {
      target: FOLLOW_TARGET_PX,
    });
    const fitZoom = Math.min(this.cssWidth / v.width, this.cssHeight / v.height);
    const keptZoom = input.followScale != null
      ? clampZoom(input.followScale, followZoom, fitZoom)
      : isAdrift(input.curr) ? adriftFollowZoom(followZoom, fitZoom) : followZoom;
    const focus = heroAt ? toScreen(v, heroAt.x, heroAt.y) : { x: v.width / 2, y: v.height / 2 };
    // Follow centres the hero (clampCam keeps the centre inside
    // the island plus a margin), not the old edge-stopping frame.
    const follow = clampCam(
      {
        zoom: keptZoom,
        tx: this.cssWidth / 2 - focus.x * keptZoom,
        ty: this.cssHeight / 2 - (focus.y - 8) * keptZoom,
      },
      v.width, v.height, this.cssWidth, this.cssHeight,
    );
    const cam = input.manual
      ? clampCam(
          { ...input.manual, zoom: clampZoom(input.manual.zoom, followZoom, fitZoom) },
          v.width, v.height, this.cssWidth, this.cssHeight,
        )
      : follow;

    const tint = skyTintForState(input.curr, input.time);
    if (this.raise) this.advanceRaise(v, rows, cam.zoom, tint);
    const dpr = this.pixelRatio;
    const viewport: ViewportRect = {
      x: -cam.tx / cam.zoom,
      y: -cam.ty / cam.zoom,
      width: this.cssWidth / cam.zoom,
      height: this.cssHeight / cam.zoom,
    };
    const changes = this.grove.poll(input.curr, input.time);
    const cache = this.cacheFailed ? null : this.ensureCache(v, rows, dpr * cam.zoom);
    if (cache && changes.length) this.groveChanged(cache, v, rows, changes);
    x.setTransform(dpr * cam.zoom, 0, 0, dpr * cam.zoom, dpr * cam.tx, dpr * cam.ty);
    this.paintSea(x, v, viewport, cache !== null, tint);
    this.paintWorld(x, v, rows, input, heroAt, viewport, cam, dpr, cache, tint);
    this.darkness.paint(x, this.makeCanvas, v, rows, cam, this.cssWidth, this.cssHeight, dpr, input.curr, heroAt, input.time); drawFalseLandmark(x, v, input.curr); // after dark: he sees it clearly, that is the lie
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

  private paintWorld(
    x: CanvasRenderingContext2D, v: IsoView, rows: string[], input: DrawInput,
    heroAt: ReturnType<typeof interpolateActor> | null, vp: ViewportRect,
    cam: Camera, dpr: number, cache: BandCache | null, tint: string | null,
  ): void {
    const backingZoom = dpr * cam.zoom;
    const s = v.tw / TW;
    const t = input.time;
    const hero = input.curr.actors[0];
    const items = withFalls(
      buildDynamicItems(x, v, rows, input.curr, heroAt, vp, s, t, input.prev, input.alpha, backingZoom),
      this.grove.falls, x, v, rows, t, vp,
    );
    this.corpses.addTo(items, input.curr, x, v, rows, t, vp, s);

    const sky = (): void =>
      drawSkyForState(x, vp, v, rows, input.curr, heroAt, t, s);
    if (!cache) {
      // No offscreen canvas here: paint directly, culled to the
      // viewport, with the tint as a plain fill (fallback path).
      drawSeaSparkle(x, v, rows, vp, t);
      paintDirect(x, v, rows, vp, items, this.grove.trees.lookup);
      if (tint) {
        x.fillStyle = tint;
        x.fillRect(vp.x - 2, vp.y - 2, vp.width + 4, vp.height + 4);
      }
      sky();
      return;
    }
    const scene = this.tint.sceneWith(this.makeCanvas, cache, tint);
    blitScene(x, this.canvas, scene, cache.scale, backingZoom, v, vp, cam, dpr);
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
    repaintOcclusion(x, cache, items, (i, band) => this.tint.band(this.makeCanvas, i, band, tint));
    sky();
  }

  // Geometry key, recomputed only when the rows array changes.
  private geometry(v: IsoView, rows: string[]): string {
    if (this.geometryRows !== rows) {
      this.geometryRows = rows;
      this.geometryKey = [rows.join("/"), v.tw, v.th, v.ox, v.oy, v.width, v.height].join("|");
    }
    return `${this.geometryKey}|${groundKey(rows)}`;
  }

  // Advance the raise; swap ratio and cache together when complete.
  private advanceRaise(v: IsoView, rows: string[], zoom: number, tint: string | null): void {
    const raise = this.raise;
    if (!raise) return;
    if (this.cacheFailed || !this.cache) {
      this.resize(this.cssWidth, this.cssHeight, this.basePixelRatio);
      return;
    }
    const scale = layerScaleFor(raise.ratio * zoom, v);
    const key = `${this.geometry(v, rows)}|${scale}`;
    if (this.spare?.cache.key === key) {
      this.resize(this.cssWidth, this.cssHeight, this.basePixelRatio);
      this.swapSpare();
      this.lastBackingZoom = raise.ratio * zoom;
      return;
    }
    if (raise.key !== key) raise.built = raise.steps = undefined;
    try {
      if (!raise.built) {
        if (!raise.steps) {
          raise.key = key;
          raise.steps = staticCacheSteps(this.makeCanvas, v, rows, key, scale, this.grove.trees.lookup);
        }
        const built = sliceBuild(raise.steps, this.now);
        if (built) {
          raise.built = built;
          raise.warm = new TintLayers();
        }
        return;
      }
      // Warm the tinted layers a few per frame: the swap frame only blits.
      const warm = raise.warm;
      if (!warm || !warm.warm(this.makeCanvas, raise.built, tint, 2)) return;
      const done = raise.built;
      const zoomOnly = raise.ratio === this.pixelRatio; // then free the old copy
      this.resize(this.cssWidth, this.cssHeight, this.basePixelRatio);
      this.spare = zoomOnly ? null : this.layers(this.cache);
      this.cache = done;
      this.tint = warm;
      this.lastBackingZoom = raise.ratio * zoom;
    } catch {
      // Out of canvas memory: a raise stays at the current ratio; a drop
      // takes effect now and builds the smaller cache on the spot.
      const drop = raise.ratio < this.pixelRatio;
      this.raise = null;
      if (drop) this.resize(this.cssWidth, this.cssHeight, this.basePixelRatio);
    }
  }

  private layers(cache: BandCache): Layers { return { cache, tint: this.tint }; }

  // Exchange the current layers with the spare ones.
  private swapSpare(): BandCache {
    const next = this.spare as Layers;
    this.spare = this.cache ? this.layers(this.cache) : null;
    this.cache = next.cache;
    this.tint = next.tint;
    return next.cache;
  }

  // Trees fell or grew back: repaint those tiles in place, and drop the
  // layers made for another ratio (they still show the old trees).
  private groveChanged(cache: BandCache, v: IsoView, rows: string[], changes: TreeChange[]): void {
    this.spare = null;
    if (this.raise?.steps) this.raise = { ratio: this.raise.ratio };
    if (!this.grove.patch(cache, v, rows, changes)) this.cache = null;
  }

  private ensureCache(v: IsoView, rows: string[], backingZoom: number): BandCache | null {
    if (backingZoom === this.lastBackingZoom) this.stableZoomFrames += 1;
    else {
      this.lastBackingZoom = backingZoom;
      this.stableZoomFrames = 0;
    }
    // While the zoom moves, drop a rebuild that is for zoom alone.
    if (this.stableZoomFrames === 0 && this.raise?.ratio === this.pixelRatio) this.raise = null;
    const geometry = this.geometry(v, rows);
    const scale = layerScaleFor(backingZoom, v);
    const current = this.cache?.key.startsWith(`${geometry}|`) ? this.cache : null;
    if (current?.scale === scale) return current;
    if (this.spare?.cache.key === `${geometry}|${scale}`) return this.swapSpare();
    if (current) {
      // Stretch the old picture during a pinch, then rebuild a slice a frame.
      if (this.stableZoomFrames >= 15) this.raise ??= { ratio: this.pixelRatio };
      return current;
    }
    this.spare = null;
    try {
      this.cache = buildStaticCache(this.makeCanvas, v, rows, `${geometry}|${scale}`, scale, this.grove.trees.lookup);
      return this.cache;
    } catch {
      this.cacheFailed = true;
      this.cache = null;
      return null;
    }
  }
}
