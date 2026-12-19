// Radial wheel DOM (plan.md 12.15, todo #7). A transparent layer over
// the world: tapping outside the ring closes it, tapping an item runs
// it and closes. The world keeps running while it is open. All
// coordinates are viewport CSS px.
import type { Wheel, WheelItem } from "./wheel-model.ts";
import { WHEEL_ITEM, wheelLayout } from "./wheel-model.ts";

export interface WheelView {
  readonly element: HTMLElement;
  readonly isOpen: boolean;
  open(wheel: Wheel, point: { x: number; y: number }): void;
  close(): void;
}

export function createWheel(onPick: (item: WheelItem) => void): WheelView {
  const layer = document.createElement("div");
  layer.className = "hud-wheel";
  layer.hidden = true;
  let open = false;

  const close = (): void => {
    open = false;
    layer.hidden = true;
    layer.replaceChildren();
  };
  // Outside the ring: close and swallow the tap.
  layer.addEventListener("pointerdown", (e) => {
    if (e.target === layer) {
      e.preventDefault();
      close();
    }
  });
  layer.addEventListener("contextmenu", (e) => e.preventDefault());
  document.addEventListener("keydown", (e) => {
    if (open && e.key === "Escape") close();
  });

  const view: WheelView = {
    element: layer,
    get isOpen() { return open; },
    close,
    open(wheel, point) {
      if (!wheel.items.length) { close(); return; }
      const layout = wheelLayout(wheel.items.length, point, window.innerWidth, window.innerHeight);
      open = false; // a swap re-opens below
      layer.replaceChildren();
      const hub = document.createElement("div");
      hub.className = "hud-wheel-hub";
      hub.textContent = wheel.title;
      hub.style.left = `${layout.cx}px`;
      hub.style.top = `${layout.cy}px`;
      layer.append(hub);
      wheel.items.forEach((item, i) => {
        const slot = layout.slots[i];
        if (!slot) return;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "hud-wheel-item";
        button.textContent = item.label;
        button.style.left = `${slot.x}px`;
        button.style.top = `${slot.y}px`;
        button.style.width = `${WHEEL_ITEM}px`;
        button.style.height = `${WHEEL_ITEM}px`;
        button.addEventListener("click", () => {
          // Whisper hands over to the brain, which has its own view.
          if (item.brain) { close(); onPick(item); return; }
          // Insight, Gift and Back swap the ring in place, same centre.
          if (item.wheel) { view.open(item.wheel, { x: layout.cx, y: layout.cy }); return; }
          close();
          onPick(item);
        });
        layer.append(button);
      });
      open = true;
      layer.hidden = false;
    },
  };
  return view;
}
