// Story director UI (S5-T3/T4): the AI settings block in the
// Menu sheet (enable, provider, model, key, local URL) and the
// Journal sheet (memory line, entries, say input). DOM only;
// saving hands a plain config to the app, which stores it via
// platform storage -- the key never enters sim state or a save.
// The form reads its fields on Save and is not rebuilt while
// typing (the sheet signature excludes the draft).

import {
  DEFAULT_MODELS, PROVIDER_IDS, PROVIDER_LABELS, configStatus,
} from "../director/config.ts";
import type { DirectorConfig, ProviderId } from "../director/config.ts";
import type { SimState } from "../sim/state.ts";
import { escapeModel } from "./escape-model.ts";
import { moodModel } from "./mood-model.ts";
import { journalModel } from "./model.ts";

// Signals, ship, mood, raft and milestones: the Journal head.
export function statusLines(state: SimState): string[] {
  const hero = state.actors[0];
  if (!hero) return [];
  const model = escapeModel(state);
  const mood = moodModel(state, hero);
  const fx = mood.effects.map((e) => e.label).join(", ");
  return [
    `Signals ${model.signals}/${model.signalsNeeded} · ${model.shipText}`,
    `Mood ${mood.band} ${mood.value}${fx ? ` (${fx})` : ""}`,
    ...(model.raft ? [`Raft hull ${model.raft.hull}, room ${model.raft.capacity}`] : []),
    `Milestones ${model.milestonesDone}/${model.milestonesTotal}`,
  ];
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

type RowButton = (label: string, onClick: () => void) => HTMLButtonElement;

function fieldRow(label: string, field: HTMLElement): HTMLElement {
  const row = el("div", "hud-row");
  const main = el("span", "hud-row-main", label);
  row.append(main, field);
  return row;
}

export function renderAiSettings(
  body: HTMLElement,
  config: DirectorConfig,
  onSave: (config: DirectorConfig) => void,
  rowButton: RowButton,
): void {
  body.append(el("p", "hud-empty", configStatus(config)));

  const enabled = el("input", "hud-ai-check");
  enabled.type = "checkbox";
  enabled.checked = config.enabled;
  enabled.setAttribute("aria-label", "Enable AI story director");
  body.append(fieldRow("AI story director", enabled));

  const provider = el("select", "hud-seed hud-ai-field");
  provider.setAttribute("aria-label", "AI provider");
  for (const id of PROVIDER_IDS) {
    const option = el("option", "", PROVIDER_LABELS[id]);
    option.value = id;
    provider.append(option);
  }
  provider.value = config.provider;
  body.append(fieldRow("Provider", provider));

  const model = el("input", "hud-seed hud-ai-field");
  model.type = "text";
  model.value = config.model;
  model.autocomplete = "off";
  model.setAttribute("aria-label", "AI model");
  body.append(fieldRow("Model", model));

  const key = el("input", "hud-seed hud-ai-field");
  key.type = "password";
  key.value = config.key;
  key.autocomplete = "off";
  key.placeholder = "API key";
  key.setAttribute("aria-label", "AI API key");
  body.append(fieldRow("Key", key));

  const baseUrl = el("input", "hud-seed hud-ai-field");
  baseUrl.type = "url";
  baseUrl.value = config.baseUrl;
  baseUrl.autocomplete = "off";
  baseUrl.setAttribute("aria-label", "Local server URL");
  const urlRow = fieldRow("Local URL", baseUrl);
  body.append(urlRow);

  const syncRows = (): void => {
    const id = provider.value as ProviderId;
    urlRow.hidden = id !== "local";
    model.placeholder = id === "local"
      ? "Model your server serves (e.g. llama3.1)"
      : DEFAULT_MODELS[id];
  };
  provider.addEventListener("change", () => {
    // Switching provider resets the model to its default, as
    // the old settings dialog did; the key field is left alone.
    model.value = DEFAULT_MODELS[provider.value as ProviderId];
    syncRows();
  });
  syncRows();

  const saveRow = el("div", "hud-row");
  saveRow.append(
    el("span", "hud-row-main", "Key stays on this device, never in the save."),
    rowButton("Save AI", () => onSave({
      enabled: enabled.checked,
      provider: provider.value as ProviderId,
      model: model.value,
      key: key.value,
      baseUrl: baseUrl.value,
    })),
  );
  body.append(saveRow);
}

// Journal: memory line first, then entries newest-first, then
// the say box. Saying never pauses the world; with AI on, its
// narration arrives as a beat when ready.
export function renderJournal(
  body: HTMLElement,
  state: SimState,
  feed: string[],
  onSay: (text: string) => void,
  rowButton: RowButton,
): void {
  for (const line of statusLines(state)) body.append(el("p", "hud-empty", line));
  const lines = journalModel(state, feed);
  if (!lines.length) body.append(el("p", "hud-empty", "Nothing yet."));
  for (const line of lines) body.append(el("p", "hud-journal-line", line));
  const row = el("div", "hud-row");
  const input = el("input", "hud-seed");
  input.type = "text";
  input.maxLength = 200;
  input.placeholder = "Say something to the island…";
  input.setAttribute("aria-label", "Say something");
  const send = (): void => {
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    onSay(text);
  };
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") send();
  });
  row.append(input, rowButton("Say", send));
  body.append(row);
}
