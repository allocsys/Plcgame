// Recenter must only recenter (todo #14): the follow camera keeps the zoom
// the player chose with pinch or wheel, within the same limits a manual
// zoom has, and defaults to the follow zoom when none is kept.
import "./fake-document.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { ZOOM_MAX } from "../../src/render/iso.ts";
import { Renderer } from "../../src/render/renderer.ts";
import { createState } from "../../src/sim/state.ts";

function fakeCanvas(width: number, height: number): unknown {
  return {
    width,
    height,
    getContext: () =>
      new Proxy(
        { createLinearGradient: () => ({ addColorStop: () => undefined }) } as Record<string, unknown>,
        {
          get: (target, prop) => (prop in target ? target[prop as string] : () => undefined),
          set: () => true,
        },
      ),
  };
}

test("follow camera keeps the chosen zoom and clamps it", () => {
  const state = createState(7);
  const hero = state.actors[0] as { id: number; x: number; y: number; facing: number };
  const renderer = new Renderer(
    fakeCanvas(0, 0) as HTMLCanvasElement,
    (width, height) => fakeCanvas(width, height) as HTMLCanvasElement,
  );
  renderer.resize(390, 844, 2);
  const draw = (followScale?: number | null) => renderer.draw({
    prev: { [hero.id]: { x: hero.x, y: hero.y, facing: hero.facing } },
    curr: state, alpha: 0.5, manual: null, time: 1, followScale,
  });
  const base = draw(null);
  assert.ok(base, "frame draws");
  const dflt = base.followZoom;
  assert.equal(base.cam.zoom, dflt, "no kept zoom follows at the default zoom");
  assert.equal(draw()?.cam.zoom, dflt, "absent means the same");
  const close = draw(dflt * 1.5);
  assert.ok(close);
  assert.ok(Math.abs(close.cam.zoom - dflt * 1.5) < 1e-9, "a kept zoom is used");
  const far = draw(dflt * 100);
  assert.ok(far);
  assert.ok(Math.abs(far.cam.zoom - dflt * ZOOM_MAX) < 1e-9, "clamped to the zoom limit");
});
