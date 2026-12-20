// Adrift camera (P7b-3b): no controlled actor, so the follow camera
// pulls back from the fallen host, never past the fit zoom, and a zoom
// the player chose still wins.
import "./fake-document.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { ADRIFT_ZOOM_SHARE, adriftFollowZoom, isAdrift } from "../../src/render/adrift-view.ts";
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

test("adriftFollowZoom is wider than follow and floors at the fit zoom", () => {
  assert.equal(adriftFollowZoom(2, 0.3), 2 * ADRIFT_ZOOM_SHARE);
  assert.equal(adriftFollowZoom(2, 1.9), 1.9, "never past the fit zoom");
});

test("isAdrift reads the parasite state", () => {
  const state = createState(7);
  assert.equal(isAdrift(state), false);
  state.parasite.adrift = { sinceStep: 0 };
  assert.equal(isAdrift(state), true);
});

test("the follow camera pulls back while adrift, a kept zoom still wins", () => {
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
  const hosted = draw(null);
  assert.ok(hosted);
  assert.equal(hosted.cam.zoom, hosted.followZoom, "a host: the normal follow zoom");

  state.parasite.adrift = { sinceStep: 0 };
  const adrift = draw(null);
  assert.ok(adrift);
  assert.equal(adrift.cam.zoom, adriftFollowZoom(adrift.followZoom, adrift.fitZoom));
  assert.ok(adrift.cam.zoom < adrift.followZoom, "pulled back");
  assert.ok(adrift.cam.zoom >= adrift.fitZoom, "inside the fit zoom");

  const kept = draw(adrift.followZoom * 1.5);
  assert.ok(kept);
  assert.ok(Math.abs(kept.cam.zoom - adrift.followZoom * 1.5) < 1e-9, "a chosen zoom wins");
});
