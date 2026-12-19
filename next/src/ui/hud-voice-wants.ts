// "What he wants" section of the Voice sheet: his dream, his fear, and a
// note while he is restless. Read-only: nothing here sends a command. The
// group title already says "What he wants".
import type { SimState } from "../sim/state.ts";
import { wantsModel } from "./wants-model.ts";

function el(className: string, text: string): HTMLElement {
  const node = document.createElement("p");
  node.className = className;
  node.textContent = text;
  return node;
}

export function renderWants(body: HTMLElement, state: SimState): void {
  const model = wantsModel(state);
  if (!model.hasHost || (model.dream === null && model.fear === null)) return;
  if (model.dream) body.append(el("hud-empty", `He dreams of ${model.dream}. A thought that feeds it lands easier.`));
  if (model.fear) body.append(el("hud-empty", `He fears ${model.fear}. A thought that meets it lands worse.`));
  if (model.restless) body.append(el("hud-empty", "He is restless: it has been days since he did anything about his dream."));
}
