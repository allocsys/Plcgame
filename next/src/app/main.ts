// App wiring (S1-T7, interact S2-T5): the only place that knows every
// layer. It owns the requestAnimationFrame loop (0..5 fixed sim steps
// per frame, render interpolation between the last two states),
// tap-to-move and tap-to-interact, the long-press entity menu,
// drag/pinch/wheel camera, lifecycle pause/resume and the minimal HUD.
// The sim only ever sees commands; the renderer only reads state.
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
import type { Camera, Point } from "../render/iso.ts";
import { screenToTile, toScreen } from "../render/iso.ts";
import { up } from "../render/paint.ts";
import { actionsFor } from "../rules/entities.ts";
import type { Command } from "../sim/commands.ts";
import { rawCount } from "../sim/inventory.ts";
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
  const menu = document.getElementById("entity-menu");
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
    if (menu) menu.hidden = true; // the world moved under the menu
  };

  // The entity under a screen point, if any: nearest pick centre
  // within a thumb's radius, front-most winning near-ties. Pick
  // centres sit where the thing is drawn (a tree's canopy, not its
  // tile centre), in world px above the ground point.
  const PICK_LIFT: Record<string, number> = {
    tree: 12, bush: 4, rocks: 6, water: 0, swamp: 2, campfire: 4, item: 3,
  };
  const PICK_RADIUS_PX = 40;
  const pickEntity = (point: Point): number | null => {
    if (!lastFrame) return null;
    const { cam, view } = lastFrame;
    let best: number | null = null;
    let bestDist = PICK_RADIUS_PX;
    let bestDepth = -1;
    for (const entity of state.entities) {
      const p = toScreen(view, entity.x, entity.y);
      const lift = up(state.world.tiles, Math.floor(entity.x), Math.floor(entity.y)) +
        (PICK_LIFT[entity.kind] ?? 0);
      const sx = p.x * cam.zoom + cam.tx;
      const sy = (p.y - lift) * cam.zoom + cam.ty;
      const dist = Math.hypot(sx - point.x, sy - point.y);
      const depth = entity.x + entity.y;
      if (dist < bestDist - 6 || (dist <= bestDist && depth > bestDepth)) {
        if (dist <= PICK_RADIUS_PX) {
          best = entity.id;
          bestDist = Math.min(bestDist, dist);
          bestDepth = depth;
        }
      }
    }
    return best;
  };

  const KIND_NAMES: Record<string, string> = {
    tree: "Trees", bush: "Berry bush", rocks: "Rocks", water: "Water",
    swamp: "Swamp", campfire: "Campfire", item: "On the ground",
  };

  // The long-press menu: the entity's actions (obvious first), each a
  // button issuing an interact order with that action. The world
  // keeps running while it is open; a tap elsewhere closes it.
  const showMenu = (entityId: number, point: Point): void => {
    if (!menu) return;
    const entity = state.entities.find((e) => e.id === entityId);
    const hero = state.actors[0];
    if (!entity || !hero) return;
    const actions = actionsFor(entity.kind, {
      lit: entity.lit,
      hasRaw: rawCount(hero) > 0,
      hasDirtyWater: hero.water.dirty > 0,
      item: entity.item,
    });
    if (!actions.length) return;
    menu.replaceChildren();
    const title = document.createElement("div");
    title.className = "menu-title";
    title.textContent = KIND_NAMES[entity.kind] ?? entity.kind;
    menu.append(title);
    for (const { action, label } of actions) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("click", () => {
        menu.hidden = true;
        enqueueCommand(queue, { kind: "interact", actor: heroId, target: entityId, action });
        platform.haptics.tap();
      });
      menu.append(button);
    }
    menu.hidden = false;
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, point.x - width / 2));
    const above = point.y - height - 14;
    menu.style.left = `${left}px`;
    menu.style.top = `${above >= 8 ? above : Math.min(window.innerHeight - height - 8, point.y + 14)}px`;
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
      if (menu) menu.hidden = true;
      const entityId = pickEntity(point);
      if (entityId !== null) {
        // Tap a thing: walk to it and do the obvious action (11.14).
        enqueueCommand(queue, { kind: "interact", actor: heroId, target: entityId });
      } else {
        const target = screenToTile(lastFrame.cam, lastFrame.view, point.x, point.y);
        enqueueCommand(queue, { kind: "moveTo", actor: heroId, x: target.x, y: target.y });
      }
      platform.haptics.tap();
    },
    onLongPress: (point) => {
      const entityId = pickEntity(point);
      if (entityId !== null) {
        showMenu(entityId, point);
        platform.haptics.tap();
      }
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
      const hero = state.actors[0];
      const pack = hero
        ? Object.entries(hero.inv).filter(([, n]) => n > 0)
            .map(([item, n]) => `${n} ${item}`).join(" · ")
        : "";
      const hint = scenario
        ? "Walking scenario"
        : hero?.action
          ? `${hero.action.actionId}… ${Math.round((hero.action.progressSteps / hero.action.totalSteps) * 100)}%`
          : pack || "Tap a tree, bush or water · long-press for more";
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
      return hero
        ? {
            x: hero.x, y: hero.y, order: hero.order?.kind ?? null,
            action: hero.action?.actionId ?? null,
            progress: hero.action ? hero.action.progressSteps / hero.action.totalSteps : null,
            inv: { ...hero.inv }, water: { ...hero.water },
          }
        : null;
    },
    entities: (kind?: string) =>
      state.entities
        .filter((e) => !kind || e.kind === kind)
        .map((e) => ({ id: e.id, kind: e.kind, x: e.x, y: e.y, lit: e.lit, fuelSteps: e.fuelSteps })),
    command: (command: Command): void => enqueueCommand(queue, command),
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
