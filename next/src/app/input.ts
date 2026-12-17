// Pointer input (S1-T7, long press S2-T5): tap ground to walk there or
// a thing to act on it, long-press a thing for its other actions, drag
// to pan, pinch or wheel to zoom, double-tap (or the Follow button) to
// return to the follow camera. Thresholds and camera math are the old map's, ported as pure
// functions in render/iso.ts (plan.md 12.6); this module only turns DOM
// pointer events into camera changes and taps. All coordinates are CSS px
// relative to the canvas.
import type { Camera, Point } from "../render/iso.ts";
import { TAP_PX, isTap, panBy, pinchCam, wheelFactor, zoomAt } from "../render/iso.ts";
import type { FrameInfo } from "../render/renderer.ts";

export interface InputHooks {
  // The last drawn frame, for camera clamps; null before the first draw.
  getFrame(): FrameInfo | null;
  // Current manual camera, or null while following the hero.
  getManual(): Camera | null;
  // A tap at canvas CSS px.
  onTap(point: Point): void;
  // A long press (held still past LONG_PRESS_MS) at canvas CSS px.
  // The world keeps running while the menu it opens is up.
  onLongPress(point: Point): void;
  // Manual camera changed; null means back to following.
  onManual(cam: Camera | null): void;
  // First pointer down, for audio unlock and the like.
  onGestureStart(): void;
}

export const LONG_PRESS_MS = 450;
const DOUBLE_MS = 320;
const DOUBLE_PX = 44;

interface TrackedPointer {
  x: number;
  y: number;
}

type Gesture =
  | { kind: "maybe"; id: number; at: number; from: Point; start: Camera; longPressed?: boolean }
  | { kind: "pan"; id: number; from: Point; start: Camera }
  | { kind: "pinch"; a0: Point; b0: Point; start: Camera };

export function attachInput(canvas: HTMLCanvasElement, hooks: InputHooks): () => void {
  const pointers = new Map<number, TrackedPointer>();
  let gesture: Gesture | null = null;
  let lastTap: { at: number; point: Point } | null = null;
  let longPressTimer: ReturnType<typeof setTimeout> | null = null;
  const cancelLongPress = (): void => {
    if (longPressTimer !== null) clearTimeout(longPressTimer);
    longPressTimer = null;
  };

  const pointAt = (e: PointerEvent | WheelEvent): Point => {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const currentCam = (): Camera | null => hooks.getManual() ?? hooks.getFrame()?.cam ?? null;

  const onPointerDown = (e: PointerEvent): void => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (pointers.size >= 2) return; // a third finger changes nothing
    const frame = hooks.getFrame();
    const cam = currentCam();
    if (!frame || !cam) return;
    hooks.onGestureStart();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Capture is a nicety; losing it only ends the gesture early.
    }
    const p = pointAt(e);
    pointers.set(e.pointerId, p);
    if (pointers.size === 1) {
      const maybe: Gesture = { kind: "maybe", id: e.pointerId, at: performance.now(), from: p, start: cam };
      gesture = maybe;
      // Held still past the threshold: a long press, not a tap. Any
      // move past TAP_PX, second finger or release cancels it below.
      cancelLongPress();
      longPressTimer = setTimeout(() => {
        longPressTimer = null;
        if (gesture === maybe && !maybe.longPressed) {
          maybe.longPressed = true;
          hooks.onLongPress({ ...maybe.from });
        }
      }, LONG_PRESS_MS);
    } else if (pointers.size === 2) {
      cancelLongPress();
      // A second finger turns a maybe-tap or a pan into a pinch.
      const [a, b] = [...pointers.values()] as [TrackedPointer, TrackedPointer];
      gesture = { kind: "pinch", a0: { ...a }, b0: { ...b }, start: cam };
    }
  };

  const onPointerMove = (e: PointerEvent): void => {
    const tracked = pointers.get(e.pointerId);
    const frame = hooks.getFrame();
    if (!tracked || !gesture || !frame) return;
    const p = pointAt(e);
    pointers.set(e.pointerId, p);
    const { worldWidth: ww, worldHeight: wh, cssWidth: vw, cssHeight: vh } = frame;
    if (gesture.kind === "pinch" && pointers.size >= 2) {
      const [a, b] = [...pointers.values()] as [TrackedPointer, TrackedPointer];
      hooks.onManual(pinchCam(gesture.start, gesture.a0, gesture.b0, a, b, frame.followZoom, frame.fitZoom, ww, wh, vw, vh));
    } else if (gesture.kind === "maybe" || gesture.kind === "pan") {
      if (gesture.kind === "maybe" && Math.hypot(p.x - gesture.from.x, p.y - gesture.from.y) < TAP_PX) return;
      cancelLongPress(); // it is a drag now, not a press
      if (gesture.kind === "maybe") {
        gesture = { kind: "pan", id: gesture.id, from: gesture.from, start: gesture.start };
        canvas.style.cursor = "grabbing";
      }
      hooks.onManual(panBy(gesture.start, p.x - gesture.from.x, p.y - gesture.from.y, ww, wh, vw, vh));
    }
  };

  const endPointer = (e: PointerEvent, cancelled: boolean): void => {
    if (!pointers.has(e.pointerId)) return;
    cancelLongPress();
    pointers.delete(e.pointerId);
    if (gesture?.kind === "pinch") {
      if (pointers.size === 1) {
        // One finger left: rebase as a pan from where it is, so nothing
        // jumps, and it can never end as a tap.
        const [id, q] = [...pointers.entries()][0] as [number, TrackedPointer];
        const cam = currentCam();
        gesture = cam ? { kind: "pan", id, from: { ...q }, start: cam } : null;
        canvas.style.cursor = "grabbing";
        return;
      }
      gesture = null;
      canvas.style.cursor = "";
      return;
    }
    if (!gesture || gesture.id !== e.pointerId) return;
    const g = gesture;
    gesture = null;
    canvas.style.cursor = "";
    if (g.kind !== "maybe" || cancelled || g.longPressed) return; // a pan or long press never taps
    const p = pointAt(e);
    const now = performance.now();
    if (!isTap(p.x - g.from.x, p.y - g.from.y, now - g.at)) return;
    // Double-tap while manual returns to following the hero. The first tap
    // already landed, so walking stays responsive (the old map held the
    // tap back 320 ms to decide; Slice 1 trades that for immediacy).
    if (
      hooks.getManual() && lastTap &&
      now - lastTap.at <= DOUBLE_MS &&
      Math.hypot(p.x - lastTap.point.x, p.y - lastTap.point.y) <= DOUBLE_PX
    ) {
      lastTap = null;
      hooks.onManual(null);
      return;
    }
    lastTap = { at: now, point: p };
    hooks.onTap(p);
  };

  const onPointerUp = (e: PointerEvent): void => endPointer(e, false);
  const onPointerCancel = (e: PointerEvent): void => endPointer(e, true);

  const onWheel = (e: WheelEvent): void => {
    if (pointers.size) return; // fingers are already driving
    const frame = hooks.getFrame();
    const cam = currentCam();
    if (!frame || !cam) return;
    e.preventDefault();
    const p = pointAt(e);
    hooks.onManual(zoomAt(
      cam, p.x, p.y, wheelFactor(e.deltaY, e.deltaMode, e.ctrlKey),
      frame.followZoom, frame.fitZoom, frame.worldWidth, frame.worldHeight,
      frame.cssWidth, frame.cssHeight,
    ));
  };

  const onContextMenu = (e: Event): void => e.preventDefault();

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerCancel);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("contextmenu", onContextMenu);
  return () => {
    cancelLongPress();
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("pointercancel", onPointerCancel);
    canvas.removeEventListener("wheel", onWheel);
    canvas.removeEventListener("contextmenu", onContextMenu);
  };
}
