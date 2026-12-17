// The canvas renderer (S1-T6, plan.md 6.6): ported isometric painter with
// the static-layer cache (one offscreen canvas per diagonal band, as in the
// old view/iso/scene.js), interpolation between the last two sim states,
// a camera that follows the hero, viewport culling and a pixel-ratio cap
// of 2. It reads state and draws it; it holds no game logic and changes no
// state. Terrain and tile detail (trees, rocks, palms) bake into the
// bands at t=0; water sparkle, the target marker and the hero repaint per
// frame, so front tiles still occlude him exactly.
//
// Per frame the static picture is one blit of a pre-composited scene canvas
// (S1-T9: blitting every overlapping band each frame cost ~24 ms of
// software-canvas time at phone size, 96% of draw). Occlusion stays exact
// where it can be seen: after the hero and marker are drawn, the bands in
// front of each are repainted clipped to that sprite's rect, so a tree in
// front still covers him and nothing outside the rect is touched.
import type { SimState } from "../sim/state.ts";
import { drawCampfire, drawGroundItem, drawProgressRing } from "./entities.ts";
import { drawHero, drawRing, drawTargetMarker } from "./figure.ts";
import type { Camera, IsoView } from "./iso.ts";
import {
  TW, capPixelRatio, clampCam, clampZoom, toScreen, view, zoomFor,
} from "./iso.ts";
import type { ActorSnapshot } from "./interpolate.ts";
import { interpolateActor } from "./interpolate.ts";
import { FIRE_BURN_STEPS } from "../rules/fire.ts";
import { daylightAtStep, seasonAtStep, weatherCodeAtStep } from "../rules/weather.ts";
import { drawSky } from "./weather.ts";
import { up } from "./paint.ts";
import type { ViewportRect } from "./terrain.ts";
import { drawSeaSparkle, drawSparkle, drawTile } from "./terrain.ts";
import type { Band, BandCache, MakeCanvas } from "./static-cache.ts";
import { buildStaticCache, layerScaleFor } from "./static-cache.ts";

export type { MakeCanvas } from "./static-cache.ts";
export { layerScaleFor } from "./static-cache.ts";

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
  // Backing-zoom settle tracking for the exact-scale cache (see ensureCache).
  private lastBackingZoom = 0;
  private stableZoomFrames = 0;

  constructor(canvas: HTMLCanvasElement, makeCanvas: MakeCanvas = defaultMakeCanvas) {
    this.canvas = canvas;
    // Opaque canvas: the sea paints every pixel each frame, and alpha:false
    // lets the compositor skip blending the whole surface (S1-T9: missed
    // frames 27% -> 10% throttled).
    this.ctx = canvas.getContext("2d", { alpha: false });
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
    const viewport: ViewportRect = {
      x: -cam.tx / cam.zoom,
      y: -cam.ty / cam.zoom,
      width: this.cssWidth / cam.zoom,
      height: this.cssHeight / cam.zoom,
    };
    const cache = this.cacheFailed ? null : this.ensureCache(v, rows, dpr * cam.zoom);
    x.setTransform(dpr * cam.zoom, 0, 0, dpr * cam.zoom, dpr * cam.tx, dpr * cam.ty);
    this.paintSea(x, v, viewport, cache !== null);
    this.paintWorld(x, v, rows, input, heroAt, viewport, cam, dpr, cache);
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

  // The sea gradient, world-anchored over the island picture height. With
  // the static cache it is baked into the scene canvas, so per frame only
  // the strips of viewport outside the picture are filled; without the
  // cache (direct painting) the whole viewport is filled under the tiles.
  // A full-screen sea fill/blit every frame cost as much raster time as
  // the scene blit itself in the S1-T9 gate.
  private paintSea(
    x: CanvasRenderingContext2D, v: IsoView, vp: ViewportRect, baked: boolean,
  ): void {
    const grad = x.createLinearGradient(0, 0, 0, v.height);
    grad.addColorStop(0, "#2a5f8a");
    grad.addColorStop(1, "#173a5c");
    x.fillStyle = grad;
    if (!baked) {
      x.fillRect(vp.x, vp.y, vp.width, vp.height);
      return;
    }
    if (vp.y < 0) x.fillRect(vp.x, vp.y, vp.width, -vp.y);
    const below = vp.y + vp.height - v.height;
    if (below > 0) x.fillRect(vp.x, v.height, vp.width, below);
    if (vp.x < 0) x.fillRect(vp.x, 0, -vp.x, v.height);
    const right = vp.x + vp.width - v.width;
    if (right > 0) x.fillRect(v.width, 0, right, v.height);
  }

  private paintWorld(
    x: CanvasRenderingContext2D, v: IsoView, rows: string[], input: DrawInput,
    heroAt: ReturnType<typeof interpolateActor> | null, vp: ViewportRect,
    cam: Camera, dpr: number, cache: BandCache | null,
  ): void {
    const backingZoom = dpr * cam.zoom;
    const s = v.tw / TW;
    const t = input.time;
    const hero = input.curr.actors[0];
    // Dynamic items in painter order. Each carries the world-px rect it can
    // paint into, for the front-band occlusion repaint below.
    interface Item {
      band: number;
      rect: { x: number; y: number; width: number; height: number };
      draw: () => void;
    }
    const items: Item[] = [];
    if (hero?.order?.kind === "moveTo" || hero?.order?.kind === "interact") {
      const order = hero.order;
      const target =
        order.kind === "moveTo"
          ? { x: order.x, y: order.y }
          : input.curr.entities.find((e) => e.id === order.target);
      if (target) {
        const band = Math.floor(target.x) + Math.floor(target.y);
        const p = toScreen(v, target.x, target.y);
        const py = p.y - up(rows, Math.floor(target.x), Math.floor(target.y));
        items.push({
          band,
          rect: { x: p.x - 8 * s, y: py - 5 * s, width: 16 * s, height: 10 * s },
          draw: () => drawTargetMarker(x, { x: p.x, y: py }, s, t),
        });
      }
    }
    // Campfires and ground items: the dynamic entities. Culled to the
    // viewport; everything else an entity can be is already painted
    // by the static terrain layer.
    for (const entity of input.curr.entities) {
      if (entity.kind !== "campfire" && entity.kind !== "item") continue;
      const p = toScreen(v, entity.x, entity.y);
      const py = p.y - up(rows, Math.floor(entity.x), Math.floor(entity.y));
      if (p.x + 24 * s < vp.x || p.x - 24 * s > vp.x + vp.width ||
          py + 8 * s < vp.y || py - 24 * s > vp.y + vp.height) continue;
      const lit = entity.lit;
      const fuelShare = entity.fuelSteps / FIRE_BURN_STEPS;
      items.push({
        band: Math.floor(entity.x) + Math.floor(entity.y),
        rect: { x: p.x - 18 * s, y: py - 18 * s, width: 36 * s, height: 26 * s },
        draw: () =>
          entity.kind === "campfire"
            ? drawCampfire(x, { x: p.x, y: py }, s, t, lit, fuelShare)
            : drawGroundItem(x, { x: p.x, y: py }, s, t),
      });
    }
    if (hero && heroAt) {
      const ti = Math.floor(heroAt.x);
      const tj = Math.floor(heroAt.y);
      const p = toScreen(v, heroAt.x, heroAt.y);
      const py = p.y - up(rows, ti, tj);
      const action = hero.action;
      items.push({
        band: ti + tj,
        // Sprite plus the tile ring under it (figure.ts proportions),
        // taller while the progress ring rides over his head.
        rect: { x: p.x - 18 * s, y: py - (action ? 32 : 20) * s, width: 36 * s, height: (action ? 42 : 30) * s },
        draw: () => {
          drawRing(x, v, rows, ti, tj, "#e8b04a", t);
          drawHero(x, { x: p.x, y: py }, s, t, heroAt.moving ? "walk" : "idle", heroAt.facing);
          if (action && action.totalSteps > 0) {
            drawProgressRing(x, { x: p.x, y: py }, s, action.progressSteps / action.totalSteps);
          }
        },
      });
    }
    items.sort((a, b) => a.band - b.band);

    const sky = () => {
      // Season/weather/night over everything, dynamic only (S3-T1).
      const fires = input.curr.entities
        .filter((e) => e.kind === "campfire" && e.lit)
        .map((e) => {
          const p = toScreen(v, e.x, e.y);
          return { x: p.x, y: p.y - up(rows, Math.floor(e.x), Math.floor(e.y)) };
        });
      const torch = hero && heroAt && hero.torchUntilStep > input.curr.step
        ? (() => {
            const p = toScreen(v, heroAt.x, heroAt.y);
            return { x: p.x, y: p.y - up(rows, Math.floor(heroAt.x), Math.floor(heroAt.y)) - 8 * s };
          })()
        : null;
      drawSky(x, vp, v.width, v.height, {
        code: weatherCodeAtStep(input.curr.seed, input.curr.step),
        season: seasonAtStep(input.curr.step),
        dark: 1 - daylightAtStep(input.curr.step),
        time: t,
        fires,
        torch,
        scale: s,
      });
    };
    if (!cache) {
      // No offscreen canvas here: paint directly, culled to the viewport.
      drawSeaSparkle(x, v, rows, vp, t);
      this.paintDirect(x, v, rows, vp, items);
      sky();
      return;
    }
    const sc = cache.scale;
    // One blit of the composited static picture, clipped to the viewport.
    // At exact backing scale (the steady state) it is a 1:1 integer-aligned
    // copy in device space, no resampling filter per pixel; while a pinch
    // zoom is still settling the cache scale lags and this falls back to a
    // filtered world-space blit for a few frames.
    if (Math.abs(sc - backingZoom) < 1e-9) {
      const offsetX = Math.round(dpr * cam.tx);
      const offsetY = Math.round(dpr * cam.ty);
      const sx = Math.max(0, -offsetX);
      const sy = Math.max(0, -offsetY);
      const sw = Math.min(cache.scene.width - sx, this.canvas.width - (offsetX + sx));
      const sh = Math.min(cache.scene.height - sy, this.canvas.height - (offsetY + sy));
      if (sw > 0 && sh > 0) {
        x.save();
        x.setTransform(1, 0, 0, 1, 0, 0);
        x.drawImage(cache.scene, sx, sy, sw, sh, offsetX + sx, offsetY + sy, sw, sh);
        x.restore();
      }
    } else {
      const dx = Math.max(0, vp.x);
      const dy = Math.max(0, vp.y);
      const dw = Math.min(v.width, vp.x + vp.width) - dx;
      const dh = Math.min(v.height, vp.y + vp.height) - dy;
      if (dw > 0 && dh > 0) {
        x.drawImage(cache.scene, dx * sc, dy * sc, dw * sc, dh * sc, dx, dy, dw, dh);
      }
    }
    drawSeaSparkle(x, v, rows, vp, t);
    // Water sparkle over the static picture. Before S1-T9 a front tile
    // could cover a sparkle; now only the occlusion repaint below can, and
    // only inside a sprite rect. A 2 px glint over a trunk edge is the
    // accepted price of the single blit.
    for (const band of cache.bands) {
      for (const [i, j] of band.water) {
        const cx = v.ox + ((i - j) * v.tw) / 2;
        const cy = v.oy + ((i + j + 1) * v.th) / 2;
        if (cx + 24 >= vp.x && cx - 24 <= vp.x + vp.width && cy + 24 >= vp.y && cy - 24 <= vp.y + vp.height) {
          drawSparkle(x, v, rows, i, j, t);
        }
      }
    }
    for (const item of items) item.draw();
    // Occlusion repaint: bands in front of each sprite, clipped to its
    // rect, so front trees and rocks still cover the hero and marker.
    for (const item of items) {
      x.save();
      x.beginPath();
      x.rect(item.rect.x, item.rect.y, item.rect.width, item.rect.height);
      x.clip();
      for (let bandIdx = item.band + 1; bandIdx < cache.bands.length; bandIdx++) {
        const band = cache.bands[bandIdx] as Band;
        const bx = Math.max(band.x0, item.rect.x);
        const by = Math.max(band.y0, item.rect.y);
        const bw = Math.min(band.x1, item.rect.x + item.rect.width) - bx;
        const bh = Math.min(band.y1, item.rect.y + item.rect.height) - by;
        if (bw > 0 && bh > 0) {
          x.drawImage(band.canvas, (bx - band.x0) * sc, (by - band.y0) * sc, bw * sc, bh * sc, bx, by, bw, bh);
        }
      }
      x.restore();
    }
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

  // Build (or reuse) the static bands and the composited scene. Rebuilt
  // only when the island, the view geometry or the backing-scale bucket
  // changes; time, camera and the hero never rebuild. Returns null when
  // offscreen canvases fail, so the caller paints directly and does not
  // retry every frame.
  private ensureCache(v: IsoView, rows: string[], backingZoom: number): BandCache | null {
    // Settle policy: rebuild at the exact backing scale immediately when
    // the island/geometry changes or the zoom jumps, but during a pinch
    // (zoom changing every frame) keep the stale scale and its filtered
    // blit until the zoom has been stable for a few frames.
    if (backingZoom === this.lastBackingZoom) this.stableZoomFrames += 1;
    else {
      this.lastBackingZoom = backingZoom;
      this.stableZoomFrames = 0;
    }
    const geometry = [rows.join("/"), v.tw, v.th, v.ox, v.oy, v.width, v.height].join("|");
    if (this.cache && this.cache.key.startsWith(`${geometry}|`)) {
      const drift = Math.abs(this.cache.scale / layerScaleFor(backingZoom) - 1);
      if (drift < 1e-9) return this.cache;
      if (drift <= 0.08 && this.stableZoomFrames < 15) return this.cache;
    }
    const scale = layerScaleFor(backingZoom);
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
