// The canvas renderer (S1-T6, plan.md 6.6): ported isometric painter with
// the static-layer cache (one offscreen canvas per diagonal band, as in the
// old view/iso/scene.js), interpolation between the last two sim states,
// a camera that follows the hero, viewport culling and a pixel-ratio cap
// of 2. It reads state and draws it; it holds no game logic and changes no
// state. Terrain and tile detail (trees, rocks, palms) bake into the
// bands at t=0; water sparkle, the target marker and the hero repaint per
// frame between bands, so front tiles still occlude him exactly.
import type { SimState } from "../sim/state.ts";
import { drawHero, drawRing, drawTargetMarker } from "./figure.ts";
import type { Camera, IsoView } from "./iso.ts";
import {
  TW, capPixelRatio, clampCam, clampZoom, toScreen, view, zoomFor,
} from "./iso.ts";
import type { ActorSnapshot } from "./interpolate.ts";
import { interpolateActor } from "./interpolate.ts";
import { ell, jitter, up } from "./paint.ts";
import type { ViewportRect } from "./terrain.ts";
import { drawSparkle, drawTile } from "./terrain.ts";

// Room above the island picture for trees and the hero, as the old map used.
const LIFT = 34;

// World px across the viewport at follow zoom. The old map was a panel
// above a sheet and used zoomFor's 420 default; the new world fills the
// screen (plan.md 12.15), so follow sits closer and the hero reads at
// phone size instead of leaving sea bands above and below the island.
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

interface Band {
  canvas: HTMLCanvasElement;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  water: [number, number][];
}

interface BandCache {
  key: string;
  scale: number;
  bands: Band[];
}

export type MakeCanvas = (width: number, height: number) => HTMLCanvasElement;

const defaultMakeCanvas: MakeCanvas = (width, height) => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
};

// Render static layers near backing resolution, bucketed so a gliding zoom
// does not rebuild them every frame (old scene.js scale bucketing).
export function layerScaleFor(want: number): number {
  const w = Number.isFinite(want) && want > 0 ? want : 1;
  return Math.min(4, Math.max(0.25, Math.pow(2, Math.round(Math.log2(w) * 8) / 8)));
}

export class Renderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private makeCanvas: MakeCanvas;
  private cssWidth = 0;
  private cssHeight = 0;
  private pixelRatio = 1;
  private cache: BandCache | null = null;
  private cacheFailed = false;

  constructor(canvas: HTMLCanvasElement, makeCanvas: MakeCanvas = defaultMakeCanvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.makeCanvas = makeCanvas;
  }

  // Size the backing store to the CSS size at the capped pixel ratio.
  // Resizing reallocates (and clears) it, so only do it on a real change.
  resize(cssWidth: number, cssHeight: number, devicePixelRatio: number): void {
    this.cssWidth = Math.max(0, Math.floor(cssWidth));
    this.cssHeight = Math.max(0, Math.floor(cssHeight));
    this.pixelRatio = capPixelRatio(devicePixelRatio);
    const bw = Math.round(this.cssWidth * this.pixelRatio);
    const bh = Math.round(this.cssHeight * this.pixelRatio);
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
    }
  }

  draw(input: DrawInput): FrameInfo | null {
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
    // Follow centres the hero (clampCam holds the centre inside the island
    // plus a margin), rather than the old panel's edge-stopping frame: on
    // a full-screen portrait phone the island picture is shorter than the
    // viewport, and edge-stopping would strand the hero off-centre.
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

    const dpr = this.pixelRatio;
    x.setTransform(1, 0, 0, 1, 0, 0);
    this.paintSea(x);
    x.setTransform(dpr * cam.zoom, 0, 0, dpr * cam.zoom, dpr * cam.tx, dpr * cam.ty);
    const viewport: ViewportRect = {
      x: -cam.tx / cam.zoom,
      y: -cam.ty / cam.zoom,
      width: this.cssWidth / cam.zoom,
      height: this.cssHeight / cam.zoom,
    };
    this.paintWorld(x, v, rows, input, heroAt, viewport, dpr * cam.zoom);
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

  // The sea beyond the island picture, in screen space.
  private paintSea(x: CanvasRenderingContext2D): void {
    const bw = this.canvas.width;
    const bh = this.canvas.height;
    const grad = x.createLinearGradient(0, 0, 0, bh);
    grad.addColorStop(0, "#2a5f8a");
    grad.addColorStop(1, "#173a5c");
    x.fillStyle = grad;
    x.fillRect(0, 0, bw, bh);
  }

  private paintWorld(
    x: CanvasRenderingContext2D, v: IsoView, rows: string[], input: DrawInput,
    heroAt: ReturnType<typeof interpolateActor> | null, vp: ViewportRect, backingZoom: number,
  ): void {
    const s = v.tw / TW;
    const t = input.time;
    const hero = input.curr.actors[0];
    this.paintSeaSparkle(x, vp, t);
    // Dynamic items in painter order, interleaved with the static bands.
    interface Item { band: number; draw: () => void }
    const items: Item[] = [];
    if (hero?.order?.kind === "moveTo") {
      const target = hero.order;
      const band = Math.floor(target.x) + Math.floor(target.y);
      items.push({
        band,
        draw: () => {
          const p = toScreen(v, target.x, target.y);
          const ti = Math.floor(target.x);
          const tj = Math.floor(target.y);
          drawTargetMarker(x, { x: p.x, y: p.y - up(rows, ti, tj) }, s, t);
        },
      });
    }
    if (hero && heroAt) {
      const ti = Math.floor(heroAt.x);
      const tj = Math.floor(heroAt.y);
      items.push({
        band: ti + tj,
        draw: () => {
          drawRing(x, v, rows, ti, tj, "#e8b04a", t);
          const p = toScreen(v, heroAt.x, heroAt.y);
          drawHero(
            x, { x: p.x, y: p.y - up(rows, ti, tj) }, s, t,
            heroAt.moving ? "walk" : "idle", heroAt.facing,
          );
        },
      });
    }
    items.sort((a, b) => a.band - b.band);

    const bands = this.cacheFailed ? null : this.ensureBands(v, rows, backingZoom);
    if (!bands) {
      // No offscreen canvas here: paint directly, culled to the viewport.
      this.paintDirect(x, v, rows, vp, items);
      return;
    }
    let next = 0;
    const drawItemsUpTo = (band: number): void => {
      while (next < items.length && (items[next] as Item).band <= band) {
        (items[next] as Item).draw();
        next += 1;
      }
    };
    const sc = (this.cache as BandCache).scale;
    bands.forEach((band, bandIdx) => {
      const dx = Math.max(band.x0, vp.x);
      const dy = Math.max(band.y0, vp.y);
      const dw = Math.min(band.x1, vp.x + vp.width) - dx;
      const dh = Math.min(band.y1, vp.y + vp.height) - dy;
      if (dw > 0 && dh > 0) {
        x.drawImage(band.canvas, (dx - band.x0) * sc, (dy - band.y0) * sc, dw * sc, dh * sc, dx, dy, dw, dh);
      }
      for (const [i, j] of band.water) {
        const cx = v.ox + ((i - j) * v.tw) / 2;
        const cy = v.oy + ((i + j + 1) * v.th) / 2;
        if (cx + 24 >= vp.x && cx - 24 <= vp.x + vp.width && cy + 24 >= vp.y && cy - 24 <= vp.y + vp.height) {
          drawSparkle(x, v, rows, i, j, t);
        }
      }
      drawItemsUpTo(bandIdx);
    });
    drawItemsUpTo(Number.POSITIVE_INFINITY);
  }

  // Sparkle on the open sea beyond the island picture, in world space so
  // it pans with the camera. A coarse jittered grid over the viewport;
  // the island bands paint over the middle of it.
  private paintSeaSparkle(x: CanvasRenderingContext2D, vp: ViewportRect, t: number): void {
    const spacing = 44;
    const i0 = Math.floor(vp.x / spacing);
    const i1 = Math.ceil((vp.x + vp.width) / spacing);
    const j0 = Math.floor(vp.y / spacing);
    const j1 = Math.ceil((vp.y + vp.height) / spacing);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const ph = (t * 0.3 + jitter(i, j)) % 1;
        const sx = i * spacing + jitter(i * 3, j) * 26 + ph * 8;
        const sy = j * spacing + jitter(i, j * 3) * 26;
        ell(x, sx, sy, 3.2 - ph * 1.6, 1, `rgba(190,225,250,${(0.34 * (1 - ph)).toFixed(3)})`);
      }
    }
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

  // Build (or reuse) the static bands. Rebuilt only when the island, the
  // view geometry or the backing-scale bucket changes; time, camera and
  // the hero never rebuild. Returns null when offscreen canvases fail, so
  // the caller paints directly and does not retry every frame.
  private ensureBands(v: IsoView, rows: string[], backingZoom: number): Band[] | null {
    const scale = layerScaleFor(backingZoom);
    const key = [rows.join("/"), v.tw, v.th, v.ox, v.oy, v.width, v.height, scale].join("|");
    if (this.cache?.key === key) return this.cache.bands;
    try {
      const w = (rows[0] as string).length;
      const h = rows.length;
      const s = v.tw / TW;
      const bands: Band[] = [];
      for (let band = 0; band <= w + h - 2; band++) {
        const i0 = Math.max(0, band - (h - 1));
        const i1 = Math.min(w - 1, band);
        const cy = v.oy + ((band + 1) * v.th) / 2;
        const x0 = Math.max(0, v.ox + ((2 * i0 - band) * v.tw) / 2 - v.tw / 2 - 3 * s);
        const x1 = Math.min(v.width, v.ox + ((2 * i1 - band) * v.tw) / 2 + v.tw / 2 + 3 * s);
        const y0 = Math.max(0, cy - 36 * s);
        const y1 = Math.min(v.height, cy + 13 * s);
        const canvas = this.makeCanvas(Math.ceil((x1 - x0) * scale), Math.ceil((y1 - y0) * scale));
        const bx = canvas.getContext("2d");
        if (!bx || typeof bx.setTransform !== "function") throw new Error("no offscreen canvas");
        bx.setTransform(scale, 0, 0, scale, -x0 * scale, -y0 * scale);
        const water: [number, number][] = [];
        for (let i = i0; i <= i1; i++) {
          const j = band - i;
          drawTile(bx, v, rows, i, j, 0, "static");
          if (rows[j]?.[i] === "W") water.push([i, j]);
        }
        bands.push({ canvas, x0, y0, x1, y1, water });
      }
      this.cache = { key, scale, bands };
      return bands;
    } catch {
      this.cacheFailed = true;
      this.cache = null;
      return null;
    }
  }
}
