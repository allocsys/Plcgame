// Colony C-6 prep: first-day onboarding chrome. Opening card
// sells the premise; then short dismissible hints walk the
// progressive unlock cards -> tasks -> alerts -> roster.
// Stage persists in localStorage; skipping finishes the tour.
// Colony mode only — direct mode never creates this.
import type { SimState } from "../sim/state.ts";
import {
  ONBOARD_KEY, hintFor, nextStage, onboardStage, unlocksFor,
} from "../ui/colony-onboarding-model.ts";
import type {
  OnboardStage, PanelUnlocks,
} from "../ui/colony-onboarding-model.ts";

export interface ColonyOnboarding {
  update(state: SimState): void;
  readonly stage: OnboardStage;
  readonly unlocks: PanelUnlocks;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function stored(): string | null {
  try { return localStorage.getItem(ONBOARD_KEY); }
  catch { return null; }
}

function persist(stage: OnboardStage): void {
  try { localStorage.setItem(ONBOARD_KEY, stage); }
  catch { /* private mode: tour repeats, harmless */ }
}

export function createColonyOnboarding(
  root: HTMLElement,
  onStage: (stage: OnboardStage) => void,
): ColonyOnboarding {
  let stage: OnboardStage = "opening";
  let started = false;

  const card = el("section", "colony-onboard");
  card.hidden = true;
  card.setAttribute("aria-label", "Colony introduction");
  root.append(card);

  const paint = (): void => {
    const hint = hintFor(stage);
    card.hidden = !hint;
    if (!hint) return;
    card.className =
      `colony-onboard${stage === "opening" ? " opening" : " hint"}`;
    const cta = el("button", "colony-onboard-cta", hint.cta);
    cta.type = "button";
    cta.addEventListener("click", () => advance(nextStage(stage)));
    const skip = el("button", "colony-onboard-skip", "Skip tour");
    skip.type = "button";
    skip.addEventListener("click", () => advance("done"));
    const actions = el("div", "colony-onboard-actions");
    actions.append(cta, skip);
    card.replaceChildren(
      el("strong", "colony-onboard-title", hint.title),
      el("p", "colony-onboard-body", hint.body),
      actions);
  };

  const advance = (next: OnboardStage): void => {
    stage = next;
    persist(stage);
    paint();
    onStage(stage);
  };

  return {
    update(state: SimState): void {
      if (!started) {
        started = true;
        stage = onboardStage(state, stored());
        paint();
        onStage(stage);
      }
    },
    get stage() { return stage; },
    get unlocks() { return unlocksFor(stage); },
  };
}
