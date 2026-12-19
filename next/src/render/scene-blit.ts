// One blit of the static scene picture, clipped to the viewport: 1:1
// integer-aligned at exact backing scale, else filtered (S1-T9).
import type { Camera, IsoView } from "./iso.ts";
import type { ViewportRect } from "./terrain.ts";

export function blitScene(
  x: CanvasRenderingContext2D, target: { width: number; height: number }, scene: HTMLCanvasElement,
  sc: number, backingZoom: number, v: IsoView, vp: ViewportRect, cam: Camera, dpr: number,
): void {
  if (Math.abs(sc - backingZoom) < 1e-9) {
    const offsetX = Math.round(dpr * cam.tx);
    const offsetY = Math.round(dpr * cam.ty);
    const sx = Math.max(0, -offsetX);
    const sy = Math.max(0, -offsetY);
    const sw = Math.min(scene.width - sx, target.width - (offsetX + sx));
    const sh = Math.min(scene.height - sy, target.height - (offsetY + sy));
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
}
