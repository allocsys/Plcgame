// What the fast-forward control shows (plan.md 17, 3b): pure label logic.
import type { PaceSetting } from "../rules/pace.ts";

export interface PaceView {
  label: string;
  // True while time actually runs faster than x1.
  running: boolean;
  // Short line for the control's accessible name.
  hint: string;
}

export function paceView(setting: PaceSetting, scale: number): PaceView {
  const label = setting === "auto" ? "Auto" : `x${setting}`;
  const running = scale > 1;
  const hint = setting === "auto"
    ? "Speed: auto, fast only while all is calm"
    : setting === 1 ? "Speed: normal" : `Speed: x${setting} while all is calm`;
  return { label: running && setting === "auto" ? `Auto x${scale}` : label, running, hint };
}
