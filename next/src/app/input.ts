// Pointer input (S1-T7): tap a person or thing for its radial wheel, drag
// to pan, pinch or wheel to zoom. The voice does not walk or act for the
// host, so there is no hold and no double-tap: a tap is the only press
// gesture. Thresholds and camera math are the old map's, ported as pure
// functions in render/iso.ts (plan.md 12.6); this module only turns DOM
// pointer events into camera changes and taps. All coordinates are CSS px
// relative to the canvas.
import type { Camera, Point } from "../render/iso.ts";
import { TAP_PX, panBy, pinchCam, wheelFactor, zoomAt } from "../render/iso.ts";
import type { FrameInfo } from "../render/renderer.ts";

export interface InputHooks {
  // The last drawn frame, for camera clamps; null before the first draw.
  getFrame(): FrameInfo | null;
  // Current manual camera, or null while following the hero.
  getManual(): Camera | null;
  // A tap at canvas CSS px. The world keeps running while the wheel it
  // opens is up.
  onTap(point: Point): void;
  // Manual camera changed; null means back to following.
  onManual(cam: Camera | null): void;
  // Direct control only: a press held still, and the thumb stick.
  onHold?(point: Point): void;
  stick?: {
    claims(point: Point): boolean;
    start(x: number, y: number): void;
    move(x: number, y: number): void;
    end(): void;
  };
  // First pointer down, for audio unlock and the like.
  onGestureStart(): void;
}

interface TrackedPointer {
  x: number;
  y: number;
}

type Gesture =
  | { kind: "maybe"; id: number; from: Point; start: Camera }
  | { kind: "pan"; id: number; from: Point; start: Camera }
  | { kind: "pinch"; a0: Point; b0: Point; start: Camera };

export function attachInput(canvas: HTMLCanvasElement, hooks: InputHooks): () => void {
  const pointers = new Map<number, TrackedPointer>();
  let gesture: Gesture | null = null;
  let stickId: number | null = null;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;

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
    if (stickId === null && hooks.stick?.claims(p)) {
      stickId = e.pointerId;
      hooks.stick.start(e.clientX, e.clientY);
      return;
    }
    pointers.set(e.pointerId, p);
    clearTimeout(holdTimer);
    if (pointers.size === 1) {
      gesture = { kind: "maybe", id: e.pointerId, from: p, start: cam };
      if (hooks.onHold) holdTimer = setTimeout(() => {
        if (gesture?.kind !== "maybe" || gesture.id !== e.pointerId) return;
        gesture = null;
        hooks.onHold?.(p);
      }, 450);
    } else if (pointers.size === 2) {
      // A second finger turns a maybe-tap or a pan into a pinch.
      const [a, b] = [...pointers.values()] as [TrackedPointer, TrackedPointer];
      gesture = { kind: "pinch", a0: { ...a }, b0: { ...b }, start: cam };
    }
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (e.pointerId === stickId) return hooks.stick?.move(e.clientX, e.clientY);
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
      if (gesture.kind === "maybe") {
        gesture = { kind: "pan", id: gesture.id, from: gesture.from, start: gesture.start };
        canvas.style.cursor = "grabbing";
      }
      hooks.onManual(panBy(gesture.start, p.x - gesture.from.x, p.y - gesture.from.y, ww, wh, vw, vh));
    }
  };

  const endPointer = (e: PointerEvent, cancelled: boolean): void => {
    if (e.pointerId === stickId) {
      stickId = null;
      return hooks.stick?.end();
    }
    if (!pointers.has(e.pointerId)) return;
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
    if (g.kind !== "maybe" || cancelled) return; // a pan never taps
    const p = pointAt(e);
    // Still is still: a slow press opens the wheel too, there is no hold.
    if (Math.hypot(p.x - g.from.x, p.y - g.from.y) >= TAP_PX) return;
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
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("pointercancel", onPointerCancel);
    canvas.removeEventListener("wheel", onWheel);
    canvas.removeEventListener("contextmenu", onContextMenu);
  };
}
