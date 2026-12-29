// Colony C-6 prep (colony-plan.md §6, NO flip): first-day
// onboarding model. Pure: stage order, hints, panel unlocks.
// The flag stays off by default; this only runs inside colony
// mode, on day 1, until the player finishes or skips the tour.
import { dayAtStep } from "../rules/time-scale.ts";
import type { SimState } from "../sim/state.ts";

export const ONBOARD_KEY = "plcgame.colonyOnboard";

export type OnboardStage =
  | "opening" | "cards" | "tasks" | "alerts" | "roster" | "done";

export const ONBOARD_STAGES: readonly OnboardStage[] = [
  "opening", "cards", "tasks", "alerts", "roster", "done",
];

export interface OnboardHint {
  stage: OnboardStage;
  title: string;
  body: string;
  cta: string;
}

// Opening sells the colony premise (watch/order, they live),
// not direct control. Then one short hint per panel, in the
// unlock order cards -> task list -> alerts -> roster.
export const ONBOARD_HINTS: readonly OnboardHint[] = [
  {
    stage: "opening",
    title: "You don't walk here any more",
    body: "This is the village, not a hero. You watch, you set " +
      "the work, and they live their own days — hungry, tired, " +
      "stubborn. One of them hears a voice. Keep them alive " +
      "through the night.",
    cta: "Show me",
  },
  {
    stage: "cards",
    title: "These are your people",
    body: "Cards along the bottom: name, mood, trouble glyph. " +
      "Tap a card — or a person — to inspect them. Drag to " +
      "look around, pinch to zoom. Nobody is you.",
    cta: "Got it",
  },
  {
    stage: "tasks",
    title: "The work list is unlocked",
    body: "☰ Work, on the left edge. Declare jobs and stock " +
      "targets; people pull work from the top. You order the " +
      "village, not the hands.",
    cta: "Got it",
  },
  {
    stage: "alerts",
    title: "Alerts explain themselves",
    body: "Cards top-left say who is stuck and what is missing. " +
      "Tap one and the camera jumps there. Quiet means the " +
      "village is coping — for now.",
    cta: "Got it",
  },
  {
    stage: "roster",
    title: "Nights need a roster",
    body: "In ☰ Work, set who sleeps early, who watches, who " +
      "wakes at dawn. The dark comes for the household, " +
      "not for one hero. That is the whole tour.",
    cta: "Begin day one",
  },
];

export function hintFor(stage: OnboardStage): OnboardHint | null {
  return ONBOARD_HINTS.find((h) => h.stage === stage) ?? null;
}

export function parseStage(raw: string | null): OnboardStage {
  return ONBOARD_STAGES.includes(raw as OnboardStage)
    ? (raw as OnboardStage) : "opening";
}

export function nextStage(stage: OnboardStage): OnboardStage {
  const i = ONBOARD_STAGES.indexOf(stage);
  return ONBOARD_STAGES[Math.min(i + 1, ONBOARD_STAGES.length - 1)]
    ?? "done";
}

export interface PanelUnlocks {
  cards: boolean;
  tasks: boolean;
  alerts: boolean;
  roster: boolean;
}

// Progressive unlock: a panel opens when its hint stage is
// reached and stays open. Done (or past day 1) opens all.
export function unlocksFor(stage: OnboardStage): PanelUnlocks {
  const at = ONBOARD_STAGES.indexOf(stage);
  const reached = (s: OnboardStage): boolean =>
    at >= ONBOARD_STAGES.indexOf(s);
  return {
    cards: reached("cards"),
    tasks: reached("tasks"),
    alerts: reached("alerts"),
    roster: reached("roster"),
  };
}

// First day only: an older save entering colony mode skips the
// tour entirely (all panels open, no hints).
export function onboardStage(
  state: SimState, stored: string | null,
): OnboardStage {
  if (dayAtStep(state.step) > 1) return "done";
  return parseStage(stored);
}

export const EMPTY_TASKS =
  "No work declared yet. Add a job or a stock target below — " +
  "people pull from the top of the list, in their own time.";

export const EMPTY_ALERTS = "✓ All quiet — nobody is stuck.";
