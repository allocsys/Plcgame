// Sky-tinted copies of the static scene and occlusion bands (S1-T9).
// Built lazily on first use, or warmed a few per frame ahead of a
// resolution swap so the swap frame only blits.
import type { Band, BandCache, MakeCanvas } from "./static-cache.ts";

export class TintLayers {
  scene: HTMLCanvasElement | null = null;
  key = "";
  // A patched cache (WORLD-2) keeps its key but bumps rev: its tinted
  // copies are redrawn in place (no new canvases) when next used.
  private rev = 0;
  private stamps = new Map<number, number>();
  bands = new Map<number, HTMLCanvasElement>();
  private next = 0;
  private scratch: HTMLCanvasElement | null = null;

  // The scene with the tint baked in, rebuilt only when the tint
  // bucket or the scene itself changes.
  sceneWith(make: MakeCanvas, cache: BandCache, tint: string | null): HTMLCanvasElement {
    if (!tint) return cache.scene;
    const key = `${cache.key}|${tint}`;
    const rev = cache.rev ?? 0;
    if (this.scene && this.key === key) {
      if (this.rev === rev) return this.scene;
      try {
        this.paintScene(this.scene, cache, tint, true);
        this.rev = rev;
        return this.scene;
      } catch {
        return cache.scene;
      }
    }
    this.bands.clear();
    this.stamps.clear();
    this.next = 0;
    try {
      const canvas = make(cache.scene.width, cache.scene.height);
      if (!this.paintScene(canvas, cache, tint, false)) return cache.scene;
      this.scene = canvas;
      this.key = key;
      this.rev = rev;
      return canvas;
    } catch {
      return cache.scene;
    }
  }

  private paintScene(canvas: HTMLCanvasElement, cache: BandCache, tint: string, clear: boolean): boolean {
    const cx = canvas.getContext("2d");
    if (!cx) return false;
    if (clear) cx.clearRect(0, 0, canvas.width, canvas.height);
    cx.drawImage(cache.scene, 0, 0);
    cx.fillStyle = tint;
    cx.fillRect(0, 0, canvas.width, canvas.height);
    return true;
  }

  // One occlusion band with the scene's baked tint, lazily per band.
  band(make: MakeCanvas, idx: number, band: Band, tint: string | null): HTMLCanvasElement {
    if (!tint) return band.canvas;
    const have = this.bands.get(idx);
    if (have && this.stamps.get(idx) === this.rev) return have;
    try {
      const canvas = have ?? make(band.canvas.width, band.canvas.height);
      const cx = canvas.getContext("2d");
      if (!cx) return band.canvas;
      if (have) cx.clearRect(0, 0, canvas.width, canvas.height);
      cx.drawImage(band.canvas, 0, 0);
      cx.globalCompositeOperation = "source-atop";
      cx.fillStyle = tint;
      cx.fillRect(0, 0, canvas.width, canvas.height);
      this.bands.set(idx, canvas);
      this.stamps.set(idx, this.rev);
      return canvas;
    } catch {
      return band.canvas;
    }
  }

  // Prebuild: the tinted scene in one step, then up to n bands per
  // call. True when everything is ready (or the tint is off).
  warm(make: MakeCanvas, cache: BandCache, tint: string | null, n: number): boolean {
    if (!tint) return true;
    const fresh = !this.scene || this.key !== `${cache.key}|${tint}`;
    const scene = this.sceneWith(make, cache, tint);
    if (scene === cache.scene) return true; // copy failed: lazy path
    if (fresh) {
      this.touch(make, scene);
      return false;
    }
    const end = Math.min(cache.bands.length, this.next + n);
    for (; this.next < end; this.next++) {
      const band = cache.bands[this.next] as Band;
      this.touch(make, this.band(make, this.next, band, tint));
    }
    return this.next >= cache.bands.length;
  }

  // Draw one pixel of a fresh canvas so its raster is flushed now,
  // not on the first visible frame.
  private touch(make: MakeCanvas, source: HTMLCanvasElement): void {
    try {
      this.scratch ??= make(1, 1);
      this.scratch.getContext("2d")?.drawImage(source, 0, 0, 1, 1, 0, 0, 1, 1);
    } catch {
      // Best effort only.
    }
  }
}
