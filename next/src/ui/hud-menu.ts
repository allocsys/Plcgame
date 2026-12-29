// The Menu sheet: seed and New game, sound, the run backup, the voice's
// difficulty setting (P8-2) and the story director settings. Pulled out
// of hud.ts to keep that file under the size cap. DOM only.
import type { DirectorConfig } from "../director/config.ts";
import { DIFFICULTIES, suspicionRate } from "../rules/difficulty.ts";
import type { Difficulty } from "../rules/difficulty.ts";
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";
import { renderAiSettings } from "./hud-director.ts";

type RowButton = (label: string, onClick: () => void, disabled?: boolean) => HTMLButtonElement;

export interface MenuCallbacks {
  onCommand(command: Command): void;
  onNewGame(seed: number | null): void;
  backupAvailable?(): boolean;
  onRestore?(): void;
  prefRows?(): { text: string; flip(): void }[];
  soundMuted?(): boolean;
  onMute?(muted: boolean): void;
  colony?(): boolean;
  onColony?(on: boolean): void;
  directorConfig(): DirectorConfig;
  onDirectorConfig(config: DirectorConfig): void;
}

const DIFFICULTY_LABEL: Readonly<Record<Difficulty, string>> = {
  gentle: "Gentle", normal: "Normal", harsh: "Hard",
};
const DIFFICULTY_INFO: Readonly<Record<Difficulty, string>> = {
  gentle: "Slower needs, softer blows, a weaker daimon.", normal: "How it was tuned.", harsh: "Faster needs, harder blows, a stronger daimon.",
};

// What the difficulty row shows for the current setting.
export function difficultyModel(current: Difficulty): {
  options: { level: Difficulty; label: string; active: boolean }[]; info: string; rate: number;
} {
  return {
    options: DIFFICULTIES.map((level) => ({ level, label: DIFFICULTY_LABEL[level], active: level === current })),
    info: DIFFICULTY_INFO[current],
    rate: suspicionRate(current),
  };
}

function el<K extends "div" | "p" | "span" | "input" | "button">(
  tag: K, className: string, text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function renderMenuSheet(
  body: HTMLElement,
  state: SimState,
  cb: MenuCallbacks,
  rowButton: RowButton,
  rebuild: () => void,
): void {
  body.append(el("p", "hud-empty", `World seed ${state.seed} · Autosaves every 30 s`));
  const seedRow = el("div", "hud-row");
  const seedInput = el("input", "hud-seed") as HTMLInputElement;
  seedInput.type = "number";
  seedInput.placeholder = "Seed (blank = random)";
  seedInput.setAttribute("aria-label", "New game seed");
  seedRow.append(seedInput, rowButton("New game", () => {
    const parsed = Number(seedInput.value);
    cb.onNewGame(seedInput.value.trim() && Number.isFinite(parsed) ? Math.floor(parsed) : null);
  }));
  body.append(seedRow);
  if (cb.onMute) {
    const muted = cb.soundMuted?.() === true;
    const soundRow = el("div", "hud-row");
    soundRow.append(el("span", "hud-row-main", muted ? "Sound is off" : "Sound is on"),
      rowButton(muted ? "Unmute" : "Mute", () => cb.onMute?.(!muted)));
    body.append(soundRow);
  }
  if (cb.onColony) {
    const on = cb.colony?.() === true;
    const row = el("div", "hud-row");
    row.append(el("span", "hud-row-main",
      on ? "Colony mode: ON — guide the village (preview)"
        : "Colony mode: OFF — direct control (preview off)"),
      rowButton(on ? "Turn off" : "Turn on", () => cb.onColony?.(!on)));
    body.append(row);
    body.append(el("p", "hud-empty",
      "Colony mode: no stick — drag to look, tap people and " +
      "things, set the work list, and they live their own days. " +
      "Off is the direct game. Switching reloads."));
  }
  for (const pref of cb.prefRows?.() ?? []) {
    const row = el("div", "hud-row");
    row.append(el("span", "hud-row-main", pref.text), rowButton("Change", () => pref.flip()));
    body.append(row);
  }
  if (cb.backupAvailable?.()) {
    const backupRow = el("div", "hud-row");
    backupRow.append(el("span", "hud-row-main", "Previous run kept as a backup"),
      rowButton("Restore", () => cb.onRestore?.()));
    body.append(backupRow);
  }
  const difficulty = difficultyModel(state.parasite.difficulty);
  const diffRow = el("div", "hud-row");
  diffRow.style.flexWrap = "wrap";
  diffRow.append(el("span", "hud-row-main", `Difficulty: ${difficulty.info}`));
  const seg = el("div", "hud-seg");
  seg.style.flexBasis = "100%";
  for (const option of difficulty.options) {
    const button = el("button", `hud-seg-btn${option.active ? " active" : ""}`, option.label);
    button.type = "button";
    button.disabled = option.active;
    button.setAttribute("aria-pressed", String(option.active));
    button.addEventListener("click", () => cb.onCommand({ kind: "difficulty", level: option.level }));
    seg.append(button);
  }
  diffRow.append(seg);
  body.append(diffRow);
  body.append(el("p", "hud-empty", cb.colony?.()
    ? "Drag to look around. Tap a person or thing to inspect. " +
      "☰ Work sets the jobs; alerts jump the camera. Pinch to zoom."
    : "Drag the lower left to walk. Tap a thing to use it, a person to talk. Pinch to zoom. Menus never pause the world."));
  body.append(el("p", "hud-empty", "Saves from the old turn-based game don't carry over."));
  renderAiSettings(body, cb.directorConfig(), (config) => {
    cb.onDirectorConfig(config);
    rebuild(); // rebuild with the saved status line
  }, rowButton);
}
