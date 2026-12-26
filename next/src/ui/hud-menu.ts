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

export interface PlayCallbacks {
  onNewPlay?(on: boolean): void;
}

export interface MenuCallbacks extends PlayCallbacks {
  onCommand(command: Command): void;
  onNewGame(seed: number | null): void;
  backupAvailable?(): boolean;
  onRestore?(): void;
  soundMuted?(): boolean;
  onMute?(muted: boolean): void;
  directorConfig(): DirectorConfig;
  onDirectorConfig(config: DirectorConfig): void;
}

const DIFFICULTY_LABEL: Readonly<Record<Difficulty, string>> = {
  gentle: "Gentle", normal: "Normal", harsh: "Harsh",
};
const DIFFICULTY_INFO: Readonly<Record<Difficulty, string>> = {
  gentle: "He grows wary slowly.", normal: "How it was tuned.", harsh: "He grows wary quickly.",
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

function el(tag: "div" | "p" | "span" | "input", className: string, text?: string): HTMLElement {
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
  if (cb.backupAvailable?.()) {
    const backupRow = el("div", "hud-row");
    backupRow.append(el("span", "hud-row-main", "Previous run kept as a backup"),
      rowButton("Restore", () => cb.onRestore?.()));
    body.append(backupRow);
  }
  if (cb.onNewPlay) {
    const on = state.newPlay === true;
    const playRow = el("div", "hud-row");
    playRow.append(el("span", "hud-row-main", `Direct control: ${on ? "on, you steer him" : "off (old style, going away)"}`),
      rowButton(on ? "Turn off" : "Turn on", () => cb.onNewPlay?.(!on)));
    body.append(playRow);
  }
  const difficulty = difficultyModel(state.parasite.difficulty);
  const diffRow = el("div", "hud-row");
  diffRow.append(el("span", "hud-row-main", `Wariness: ${difficulty.info}`));
  for (const option of difficulty.options) {
    diffRow.append(rowButton(option.active ? `[${option.label}]` : option.label,
      () => cb.onCommand({ kind: "difficulty", level: option.level }), option.active));
  }
  body.append(diffRow);
  body.append(el("p", "hud-empty", state.newPlay
    ? "Drag the lower left to walk. Tap a thing to use it, a person to talk. Pinch to zoom. Menus never pause the world."
    : "Tap a person or thing for its wheel. Drag to look around, pinch to zoom. Menus never pause the world."));
  body.append(el("p", "hud-empty", "Saves from the old turn-based game don't carry over."));
  renderAiSettings(body, cb.directorConfig(), (config) => {
    cb.onDirectorConfig(config);
    rebuild(); // rebuild with the saved status line
  }, rowButton);
}
