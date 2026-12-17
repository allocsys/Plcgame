// App wiring (S1-T7): the only place that knows every layer. It owns the
// requestAnimationFrame loop (0..5 fixed sim steps per frame, render
// interpolation between the last two states), tap-to-move, drag/pinch/wheel
// camera, lifecycle pause/resume and the minimal HUD. The sim only ever
// sees commands; the renderer only reads state.
//
// URL hooks: ?seed=N fixes the island (default: a random-ish seed, chosen
// here in the app layer where Date/Math.random are allowed), and
// ?scenario=walk runs the scripted walking scenario for the perf gate.
import "@fontsource/alegreya/600.css";
import "@fontsource/alegreya/700.css";
import "@fontsource/alegreya-sans/400.css";
import "@fontsource/alegreya-sans/500.css";
import "@fontsource/alegreya-sans/700.css";
import "./style.css";

import { createBrowserPlatform } from "../platform/browser.ts";
import type { Camera } from "../render/iso.ts";
import { screenToTile } from "../render/iso.ts";
import type { ActorSnapshot } from "../render/interpolate.ts";
import type { FrameInfo } from "../render/renderer.ts";
import { Renderer } from "../render/renderer.ts";
import { createCommandQueue, drainCommands, enqueueCommand } from "../sim/commands.ts";
import { STEPS_PER_DAY } from "../sim/constants.ts";
import { hashState } from "../sim/hash.ts";
import { createState } from "../sim/state.ts";
import { step } from "../sim/step.ts";
import { attachInput } from "./input.ts";
import { createLoopState, frameAdvance, pauseLoop, resumeLoop } from "./loop-controller.ts";
import { createWalkScenario } from "./scenario.ts";

function seedFromUrl(params: URLSearchParams): number {
  const raw = params.get("seed");
  const parsed = raw === null ? Number.NaN : Number(raw);
  if (Number.isFinite(parsed)) return Math.floor(parsed);
  return Math.floor(Math.random() * 0xffffffff) ^ (Date.now() & 0xffff);
}

// Placeholder clock until the clock port lands (Slice 3): day and time of
// day derive from the step count, starting at 06:00 on day 1.
const START_MINUTES = 6 * 60;

function clockText(stepCount: number): string {
  const day = Math.floor(stepCount / STEPS_PER_DAY) + 1;
  const minutes = (START_MINUTES + ((stepCount % STEPS_PER_DAY) / STEPS_PER_DAY) * 24 * 60) % (24 * 60);
  const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
  const mm = String(Math.floor(minutes % 60)).padStart(2, "0");
  return `Day ${day} · ${hh}:${mm}`;
}

// Reused snapshot objects, mutated per step: interpolation only reads the
// previous positions, so the frame loop allocates nothing here (S1-T9).
function snapshotActors(
  state: ReturnType<typeof createState>,
  snap: Record<number, ActorSnapshot>,
): Record<number, ActorSnapshot> {
  for (const actor of state.actors) {
    const existing = snap[actor.id];
    if (existing) {
      existing.x = actor.x;
      existing.y = actor.y;
      existing.facing = actor.facing;
    } else {
      snap[actor.id] = { x: actor.x, y: actor.y, facing: actor.facing };
    }
  }
  return snap;
}

function main(): void {
  const canvas = document.getElementById("game") as HTMLCanvasElement | null;
  const clock = document.getElementById("clock");
  const followButton = document.getElementById("follow") as HTMLButtonElement | null;
  if (!canvas) return;

  const params = new URLSearchParams(location.search);
  const state = createState(seedFromUrl(params));
  const heroId = state.actors[0]?.id ?? 0;
  const queue = createCommandQueue();
  const platform = createBrowserPlatform();
  const renderer = new Renderer(canvas);
  const scenario = params.get("scenario") === "walk" ? createWalkScenario(state) : null;

  let manual: Camera | null = null;
  let lastFrame: FrameInfo | null = null;
  const prev = snapshotActors(state, {});
  const loop = createLoopState();
  let hudAt = 0;
  let hudHtml = "";

  const setManual = (cam: Camera | null): void => {
    manual = cam;
    if (followButton) followButton.hidden = cam === null;
  };

  const resize = (): void => {
    renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
  };
  resize();
  window.addEventListener("resize", resize);
  window.addEventListener("orientationchange", resize);

  attachInput(canvas, {
    getFrame: () => lastFrame,
    getManual: () => manual,
    onTap: (point) => {
      if (!lastFrame) return;
      const target = screenToTile(lastFrame.cam, lastFrame.view, point.x, point.y);
      enqueueCommand(queue, { kind: "moveTo", actor: heroId, x: target.x, y: target.y });
      platform.haptics.tap();
    },
    onManual: setManual,
    onGestureStart: () => platform.audio.unlock(),
  });
  followButton?.addEventListener("click", () => setManual(null));

  // Solo lifecycle (plan.md 6.10): hidden pauses, showing resumes with no
  // time jump. Autosave on hide arrives with saves in Slice 2.
  if (!platform.lifecycle.isVisible()) pauseLoop(loop);
  platform.lifecycle.onChange((visible) => {
    if (visible) resumeLoop(loop);
    else pauseLoop(loop);
  });

  // Per-step sim timings for the perf gate (S1-T9), in a fixed ring buffer:
  // two performance.now() calls per sim step, no allocation in the loop.
  const SIM_SAMPLES = 8192;
  const simStepMs = new Float64Array(SIM_SAMPLES);
  const drawMs = new Float64Array(SIM_SAMPLES);
  let simSampleCount = 0;
  let drawSampleCount = 0;

  const frame = (nowMs: number): void => {
    requestAnimationFrame(frame);
    const { steps, alpha } = frameAdvance(loop, nowMs);
    if (scenario) {
      const command = scenario.nextCommand(state);
      if (command) enqueueCommand(queue, command);
    }
    for (let n = 0; n < steps; n++) {
      snapshotActors(state, prev);
      const started = performance.now();
      step(state, n === 0 ? drainCommands(queue) : []);
      simStepMs[simSampleCount % SIM_SAMPLES] = performance.now() - started;
      simSampleCount += 1;
    }
    const drawStarted = performance.now();
    lastFrame = renderer.draw({
      prev,
      curr: state,
      alpha,
      manual,
      time: nowMs / 1000,
    });
    drawMs[drawSampleCount % SIM_SAMPLES] = performance.now() - drawStarted;
    drawSampleCount += 1;
    // HUD a few times a second, never per frame (plan.md 9.1), and only
    // rewritten when the text actually changes.
    if (clock && nowMs - hudAt > 250) {
      hudAt = nowMs;
      const hint = scenario ? "Walking scenario" : "Tap ground to walk";
      const html = `${clockText(state.step)}<span class="hint">${hint}</span>`;
      if (html !== hudHtml) {
        hudHtml = html;
        clock.innerHTML = html;
      }
    }
  };
  requestAnimationFrame(frame);

  // Debug/perf handle for the S1-T9 gate and screenshots; read-only views
  // of the live state, not a game API.
  const debug = {
    get step() {
      return state.step;
    },
    get seed() {
      return state.seed;
    },
    hero: () => {
      const hero = state.actors[0];
      return hero ? { x: hero.x, y: hero.y, order: hero.order?.kind ?? null } : null;
    },
    hash: () => hashState(state),
    perf: {
      // Sim step durations since the last reset, oldest first.
      simStepMs: (): number[] => {
        const count = Math.min(simSampleCount, SIM_SAMPLES);
        const out: number[] = [];
        for (let i = 0; i < count; i++) {
          out.push(simStepMs[(simSampleCount - count + i) % SIM_SAMPLES] as number);
        }
        return out;
      },
      // Renderer.draw durations since the last reset (JS-side only; raster
      // and compositing happen after it returns).
      drawMs: (): number[] => {
        const count = Math.min(drawSampleCount, SIM_SAMPLES);
        const out: number[] = [];
        for (let i = 0; i < count; i++) {
          out.push(drawMs[(drawSampleCount - count + i) % SIM_SAMPLES] as number);
        }
        return out;
      },
      reset: (): void => {
        simSampleCount = 0;
        drawSampleCount = 0;
      },
    },
  };
  (window as unknown as { __plcgame: typeof debug }).__plcgame = debug;
}

main();
