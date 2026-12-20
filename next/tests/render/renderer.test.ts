// Renderer composite test (S1-T9): a warm frame blits the sea and the
// composited scene once each, plus only the front bands intersecting the
// hero rect for occlusion — never every band. A fake canvas records the
// drawImage calls; all other context methods are no-ops.
import "./fake-document.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { view } from "../../src/render/iso.ts";
import { Renderer } from "../../src/render/renderer.ts";
import { buildStaticCache } from "../../src/render/static-cache.ts";
import { createState } from "../../src/sim/state.ts";

interface FakeCanvas {
  width: number;
  height: number;
  blits: number;
  getContext: () => unknown;
}

function fakeCanvas(width: number, height: number): FakeCanvas {
  const canvas: FakeCanvas = {
    width,
    height,
    blits: 0,
    getContext: () =>
      new Proxy(
        {
          createLinearGradient: () => ({ addColorStop: () => undefined }),
          drawImage: () => {
            canvas.blits += 1;
          },
        } as Record<string, unknown>,
        {
          get: (target, prop) =>
            prop in target ? target[prop as string] : () => undefined,
          set: () => true,
        },
      ),
  };
  return canvas;
}

test("warm frame is one scene blit plus small occlusion repaint", () => {
  const state = createState(7);
  const hero = state.actors[0] as { id: number; x: number; y: number; facing: number };
  const main = fakeCanvas(0, 0);
  let made = 0;
  const renderer = new Renderer(
    main as unknown as HTMLCanvasElement,
    (width, height) => {
      made += 1;
      return fakeCanvas(width, height) as unknown as HTMLCanvasElement;
    },
  );
  renderer.resize(390, 844, 2);
  const input = {
    prev: { [hero.id]: { x: hero.x, y: hero.y, facing: hero.facing } },
    curr: state,
    alpha: 0.5,
    manual: null,
    time: 1,
  };
  assert.ok(renderer.draw(input), "first frame draws");
  const madeAfterWarm = made;
  assert.ok(madeAfterWarm > 10, "cache built band canvases plus scene");
  main.blits = 0;
  assert.ok(renderer.draw(input), "second frame draws");
  assert.equal(made, madeAfterWarm, "warm frame builds no canvases");
  // Scene (sea baked in) + one clipped blit per front band whose
  // tall detail covers a sprite (hero + animals since S3-T2). The
  // pre-S1-T9 renderer blitted all 47 bands here; per-sprite
  // repaint with animals was 89 before the per-band grouping.
  assert.ok(main.blits >= 1 && main.blits <= 25, `warm frame blits: ${main.blits}`);
});

test("adaptive resolution steps down on sustained vsync misses, not on clean 60fps", () => {
  const state = createState(7);
  const hero = state.actors[0] as { id: number; x: number; y: number; facing: number };
  const run = (frameMs: number, frames: number): number => {
    const main = fakeCanvas(0, 0);
    const renderer = new Renderer(
      main as unknown as HTMLCanvasElement,
      (width, height) => fakeCanvas(width, height) as unknown as HTMLCanvasElement,
    );
    renderer.resize(390, 844, 2);
    for (let n = 0; n < frames; n++) {
      renderer.draw({
        prev: { [hero.id]: { x: hero.x, y: hero.y, facing: hero.facing } },
        curr: state, alpha: 0.5, manual: null, time: 1 + (n * frameMs) / 1000,
      });
    }
    return main.width;
  };
  assert.equal(run(16.7, 300), 780, "clean 60fps keeps full pixel ratio");
  assert.ok(run(33.4, 300) < 780, "sustained 30fps steps the ratio down");
  // A marginal ~10% miss rate (the camp/party CI shape) adapts too.
  const main = fakeCanvas(0, 0);
  const renderer = new Renderer(
    main as unknown as HTMLCanvasElement,
    (width, height) => fakeCanvas(width, height) as unknown as HTMLCanvasElement,
  );
  renderer.resize(390, 844, 2);
  let time = 1;
  for (let n = 0; n < 600; n++) {
    time += (n % 10 === 9 ? 33.4 : 16.7) / 1000;
    renderer.draw({
      prev: { [hero.id]: { x: hero.x, y: hero.y, facing: hero.facing } },
      curr: state, alpha: 0.5, manual: null, time,
    });
  }
  assert.ok(main.width < 780, `10% miss rate adapts (width ${main.width})`);
});

test("adaptive resolution steps back up after a long clean stretch, and backs off", () => {
  const state = createState(7);
  const hero = state.actors[0] as { id: number; x: number; y: number; facing: number };
  const main = fakeCanvas(0, 0);
  const renderer = new Renderer(
    main as unknown as HTMLCanvasElement,
    (width, height) => fakeCanvas(width, height) as unknown as HTMLCanvasElement,
  );
  renderer.resize(390, 844, 2);
  let time = 1;
  const run = (frameMs: number, seconds: number): number => {
    for (const end = time + seconds; time < end;) {
      time += frameMs / 1000;
      renderer.draw({
        prev: { [hero.id]: { x: hero.x, y: hero.y, facing: hero.facing } },
        curr: state, alpha: 0.5, manual: null, time,
      });
    }
    return main.width;
  };
  assert.equal(run(33.4, 4), 390, "30fps drops to ratio 1");
  assert.equal(run(16.7, 8), 390, "a short clean stretch holds");
  assert.equal(run(16.7, 8), 488, "a long one raises one step");
  assert.equal(run(16.7, 40), 780, "and in time returns to full");
  assert.ok(run(33.4, 4) < 780, "drops again");
  const low = main.width;
  assert.equal(run(16.7, 18), low, "a failed raise doubles the wait");
  assert.ok(run(16.7, 10) > low, "then raises again");
});

test("a ratio raise builds its cache over several frames", () => {
  const state = createState(7);
  const hero = state.actors[0] as { id: number; x: number; y: number; facing: number };
  const main = fakeCanvas(0, 0);
  let made = 0;
  let clock = 0;
  const renderer = new Renderer(
    main as unknown as HTMLCanvasElement,
    (width, height) => { made += 1; return fakeCanvas(width, height) as unknown as HTMLCanvasElement; },
    () => (clock += 10),
  );
  renderer.resize(390, 844, 2);
  let time = 1;
  let worst = 0;
  let building = 0;
  const run = (frameMs: number, seconds: number): void => {
    for (const end = time + seconds; time < end;) {
      time += frameMs / 1000;
      const before = made;
      renderer.draw({
        prev: { [hero.id]: { x: hero.x, y: hero.y, facing: hero.facing } },
        curr: state, alpha: 0.5, manual: null, time,
      });
      if (frameMs < 20 && main.width === 390 && made > before) {
        building += 1;
        worst = Math.max(worst, made - before);
      }
    }
  };
  run(33.4, 12);
  assert.equal(main.width, 390);
  run(16.7, 20);
  assert.equal(main.width, 488);
  assert.ok(building > 20, `spread over frames (${building})`);
  // A band per frame; the first frame also makes the scene and the
  // one-pixel flush canvas.
  assert.ok(worst <= 3, `at most a band per frame (${worst})`);
});

test("a raise that does not hold drops back without rebuilding", () => {
  const state = createState(7);
  const hero = state.actors[0] as { id: number; x: number; y: number; facing: number };
  const main = fakeCanvas(0, 0);
  let made = 0;
  const renderer = new Renderer(
    main as unknown as HTMLCanvasElement,
    (width, height) => { made += 1; return fakeCanvas(width, height) as unknown as HTMLCanvasElement; },
  );
  renderer.resize(390, 844, 2);
  let time = 1;
  const run = (frameMs: number, seconds: number): number => {
    for (const end = time + seconds; time < end;) {
      time += frameMs / 1000;
      renderer.draw({
        prev: { [hero.id]: { x: hero.x, y: hero.y, facing: hero.facing } },
        curr: state, alpha: 0.5, manual: null, time,
      });
    }
    return main.width;
  };
  run(33.4, 4);
  assert.equal(run(16.7, 16), 488, "raised one step");
  const built = made;
  assert.equal(run(33.4, 4), 390, "back one step");
  assert.ok(made - built < 10, `no cache rebuild (${made - built} canvases)`);
  assert.equal(run(16.7, 28), 488, "raises again");
  assert.ok(made - built < 20, `from the kept layers (${made - built} canvases)`);
});

test("a ratio drop with no kept layers builds its cache over several frames", () => {
  const state = createState(7);
  const hero = state.actors[0] as { id: number; x: number; y: number; facing: number };
  const main = fakeCanvas(0, 0);
  let made = 0;
  let clock = 0;
  const renderer = new Renderer(
    main as unknown as HTMLCanvasElement,
    (width, height) => { made += 1; return fakeCanvas(width, height) as unknown as HTMLCanvasElement; },
    () => (clock += 10),
  );
  renderer.resize(390, 844, 2);
  let time = 1;
  const draw = (frameMs: number): number => {
    time += frameMs / 1000;
    const before = made;
    renderer.draw({
      prev: { [hero.id]: { x: hero.x, y: hero.y, facing: hero.facing } },
      curr: state, alpha: 0.5, manual: null, time,
    });
    return made - before;
  };
  draw(16.7); // the first frame builds the full-ratio cache on the spot
  let worst = 0;
  for (let n = 0; n < 600 && main.width === 780; n++) worst = Math.max(worst, draw(33.4));
  assert.ok(main.width < 780, "sustained misses drop the ratio");
  // The old drop rebuilt every band (about 48 canvases) in one frame.
  assert.ok(worst <= 4, `no frame builds the whole cache (${worst} canvases)`);
});

test("the static build flushes the scene after every band", () => {
  const state = createState(7);
  const made: FakeCanvas[] = [];
  const v = view(state.world.width, state.world.height, { lift: 34 });
  const cache = buildStaticCache(
    (width, height) => {
      const canvas = fakeCanvas(width, height);
      made.push(canvas);
      return canvas as unknown as HTMLCanvasElement;
    },
    v, state.world.tiles, "k", 2,
  );
  // The scene is read into a one-pixel canvas once per band, so each band's
  // copy rasters in its own frame instead of on the first visible blit.
  const scratch = made.find((canvas) => canvas.width === 1 && canvas.height === 1);
  assert.ok(scratch, "a one-pixel flush canvas");
  assert.ok(
    scratch.blits >= cache.bands.length,
    `scene read back per band (${scratch.blits} of ${cache.bands.length})`,
  );
});
