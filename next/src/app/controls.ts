// Direct control input (plan.md section 4): a thumb stick in the lower left
// and WASD/arrows. Screen directions become world directions here.
import { unproject } from "../render/iso.ts";

export type Steer = (dx: number, dy: number, run: boolean) => void;

const RADIUS = 56; // CSS px
const DEAD = 0.15;
const RUN = 0.85;

// The lower left of the screen, above the tab bar.
export const inStickZone = (x: number, y: number, w: number, h: number): boolean =>
  x < w * 0.45 && y > h * 0.5;

export function worldDirection(sx: number, sy: number): { dx: number; dy: number } {
  if (!sx && !sy) return { dx: 0, dy: 0 };
  const g = unproject(sx, sy);
  const length = Math.hypot(g.i, g.j);
  return { dx: g.i / length, dy: g.j / length };
}

export function createStick(root: HTMLElement, steer: Steer) {
  const ring = document.createElement("div");
  const knob = document.createElement("div");
  ring.className = "stick";
  knob.className = "stick-knob";
  ring.append(knob);
  ring.hidden = true;
  root.append(ring);
  let ox = 0;
  let oy = 0;
  return {
    start(x: number, y: number): void {
      ox = x;
      oy = y;
      ring.style.left = `${x}px`;
      ring.style.top = `${y}px`;
      knob.style.transform = "";
      ring.hidden = false;
    },
    move(x: number, y: number): void {
      const sx = x - ox;
      const sy = y - oy;
      const push = Math.min(1, Math.hypot(sx, sy) / RADIUS);
      const scale = push ? (push * RADIUS) / Math.hypot(sx, sy) : 0;
      knob.style.transform = `translate(${sx * scale}px, ${sy * scale}px)`;
      const d = push < DEAD ? { dx: 0, dy: 0 } : worldDirection(sx, sy);
      steer(d.dx, d.dy, push > RUN);
    },
    end(): void {
      ring.hidden = true;
      steer(0, 0, false);
    },
  };
}

const KEYS: Record<string, [number, number]> = {
  KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0],
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
};

export function attachKeys(steer: Steer): void {
  const held = new Set<string>();
  let run = false;
  const send = (): void => {
    let sx = 0;
    let sy = 0;
    for (const code of held) {
      sx += KEYS[code]?.[0] ?? 0;
      sy += KEYS[code]?.[1] ?? 0;
    }
    const d = worldDirection(sx, sy);
    steer(d.dx, d.dy, run);
  };
  window.addEventListener("keydown", (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    run = e.shiftKey;
    if (!KEYS[e.code]) {
      if (e.key === "Shift" && held.size) send();
      return;
    }
    e.preventDefault();
    held.add(e.code);
    send();
  });
  window.addEventListener("keyup", (e) => {
    run = e.shiftKey;
    if (held.delete(e.code) || (e.key === "Shift" && held.size)) send();
  });
  window.addEventListener("blur", () => {
    if (!held.size) return;
    held.clear();
    send();
  });
}
