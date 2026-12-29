// Placement mode (plan.md 18): a ghost tile, green or red, moved by tapping,
// then Build or Cancel.
import type { Point } from "../render/iso.ts";
import { toScreen, toWorld, unproject } from "../render/iso.ts";
import { up } from "../render/paint.ts";
import type { FrameInfo } from "../render/renderer.ts";
import { buildingDef } from "../rules/buildings.ts";
import type { Command } from "../sim/commands.ts";
import { placeReason } from "../sim/place.ts";
import type { SimState } from "../sim/state.ts";

export interface PlacingHooks {
  state(): SimState;
  send(command: Command): void;
  // Who builds at a tile (colony: nearest colonist; default hero).
  builder?(state: SimState, x: number, y: number):
    SimState["actors"][number] | null;
}

export function createPlacing(root: HTMLElement, hooks: PlacingHooks) {
  const ghost = document.createElement("div");
  const bar = document.createElement("div");
  const text = document.createElement("span");
  const build = document.createElement("button");
  const cancel = document.createElement("button");
  ghost.className = "place-ghost";
  bar.className = "place-bar";
  build.type = cancel.type = "button";
  build.textContent = "Build";
  cancel.textContent = "Cancel";
  bar.append(text, build, cancel);
  ghost.hidden = bar.hidden = true;
  root.append(ghost, bar);

  let recipe: string | null = null;
  let tile = { i: 0, j: 0 };

  const builderAt = (i: number, j: number) => {
    const state = hooks.state();
    return hooks.builder?.(state, i + 0.5, j + 0.5) ?? state.actors[0] ?? null;
  };
  const reasonAt = (i: number, j: number): string | null => {
    const hero = builderAt(i, j);
    return hero && recipe
      ? placeReason(hooks.state(), hero, recipe, i + 0.5, j + 0.5)
      : "No one to build it.";
  };
  const stop = (): void => {
    recipe = null;
    ghost.hidden = bar.hidden = true;
  };
  cancel.addEventListener("click", stop);
  build.addEventListener("click", () => {
    const hero = builderAt(tile.i, tile.j);
    if (!hero || !recipe || reasonAt(tile.i, tile.j)) return;
    hooks.send({ kind: "place", actor: hero.id, recipe, x: tile.i + 0.5, y: tile.j + 0.5 });
    stop();
  });

  return {
    get active(): boolean { return recipe !== null; },
    dismiss(): boolean {
      const was = recipe !== null;
      stop();
      return was;
    },
    begin(next: string): void {
      const hero = hooks.builder?.(hooks.state(), 0, 0)
        ?? hooks.state().actors[0];
      if (!hero) return;
      recipe = next;
      const i = Math.floor(hero.x);
      const j = Math.floor(hero.y);
      const around = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [0, 0]]
        .map(([di, dj]) => ({ i: i + (di as number), j: j + (dj as number) }));
      tile = around.find((t) => !reasonAt(t.i, t.j)) ?? around[0]!;
      ghost.hidden = bar.hidden = false;
    },
    tap(point: Point, frame: FrameInfo): void {
      const world = toWorld(frame.cam, point.x, point.y);
      const g = unproject(world.x - frame.view.ox, world.y - frame.view.oy, frame.view.tw, frame.view.th);
      tile = { i: Math.floor(g.i), j: Math.floor(g.j) };
    },
    update(frame: FrameInfo): void {
      if (!recipe) return;
      const state = hooks.state();
      if (state.parasite.adrift) return stop();
      const { cam, view } = frame;
      const p = toScreen(view, tile.i + 0.5, tile.j + 0.5);
      ghost.style.left = `${p.x * cam.zoom + cam.tx}px`;
      ghost.style.top = `${(p.y - up(state.world.tiles, tile.i, tile.j)) * cam.zoom + cam.ty}px`;
      ghost.style.width = `${view.tw * cam.zoom}px`;
      ghost.style.height = `${view.th * cam.zoom}px`;
      const reason = reasonAt(tile.i, tile.j);
      ghost.classList.toggle("bad", reason !== null);
      build.disabled = reason !== null;
      const line = reason ?? `Tap to move the ${buildingDef(recipe)?.name ?? recipe}.`;
      if (text.textContent !== line) text.textContent = line;
    },
  };
}
