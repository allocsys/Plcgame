// How the Voice sheet is grouped (UI redesign): the sections that used to
// stack in one long scroll fall into four collapsible groups, each with a
// one-line status so the player sees the state without opening anything.
// Pure: models in, plain data out; the DOM is in hud-voice.ts.
import type { EchoModel } from "./echo-model.ts";
import type { FoodMemoryModel } from "./food-memory-model.ts";
import type { VoiceModel } from "./voice-model.ts";
import type { WantsModel } from "./wants-model.ts";

export type VoiceGroupId = "wants" | "echoes" | "stir" | "owed" | "paths";

export interface VoiceGroup {
  id: VoiceGroupId;
  title: string;
  summary: string; // one line, shown under the title
  attention: boolean; // something here wants an answer now
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

// His dream and fear, plus what he has learned about food (FORAGE-5): the
// group shows when either has something to say.
function wantsGroup(wants: WantsModel, food: FoodMemoryModel | null): VoiceGroup | null {
  const hasWants = wants.hasHost && (wants.dream !== null || wants.fear !== null);
  const hasFood = food !== null && food.hasHost && food.rows.length > 0;
  if (!hasWants && !hasFood) return null;
  const summary = !hasWants ? "Learning about food"
    : wants.restless ? "Restless" : wants.dream ? `Dream: ${wants.dream}` : `Fear: ${wants.fear}`;
  return { id: "wants", title: "What he wants", summary, attention: wants.restless };
}

// What the voice itself remembers from its hosts (ECHOES-3); not tied to
// the current host, so it shows once anything has been banked.
function echoesGroup(echo: EchoModel | null): VoiceGroup | null {
  if (echo === null || !echo.hasEchoes) return null;
  const top = echo.rows.slice(0, 2).map((r) => `${r.label} ${r.level}`);
  return { id: "echoes", title: "What it remembers", summary: top.length > 0 ? top.join(" \u00b7 ") : "What its hosts learned about food", attention: false };
}

function stirGroup(model: VoiceModel): VoiceGroup {
  const parts: string[] = [];
  const signs = model.signs.targets.length;
  parts.push(signs > 0 ? plural(signs, "sign in reach", "signs in reach") : "Nothing to stir");
  const dream = model.dream;
  if (dream.hasHost && dream.waiting) parts.push("a dream waits");
  else if (dream.hasHost && dream.asleep) parts.push("he sleeps: dreams open");
  if (model.overshadow.visible && model.overshadow.targets.length > 0) parts.push("overshadow ready");
  const attention = dream.hasHost && dream.asleep && dream.options.length > 0 && dream.reason === null;
  return { id: "stir", title: "Signs and dreams", summary: parts.join(" \u00b7 "), attention };
}

function owedGroup(model: VoiceModel): VoiceGroup | null {
  const { debt, dog } = model;
  if (!debt.visible && !dog.visible) return null;
  const parts: string[] = [];
  if (debt.visible) parts.push(debt.asking ? "He is asking" : `He owes ${debt.debt} of 100`);
  if (dog.visible) parts.push(dog.away ? `${dog.name} is away` : dog.carrier ? `${dog.name} can run an errand` : "A thread is taking hold");
  return {
    id: "owed",
    title: "Debts and the dog",
    summary: parts.join(" \u00b7 "),
    attention: debt.visible && (debt.asking || debt.nearHostile),
  };
}

function pathsGroup(model: VoiceModel): VoiceGroup {
  const open = model.paths.tiers.filter((t) => t.open);
  const parts: string[] = [];
  if (open.length === 0) parts.push(`Paths open at level ${model.paths.nextLevel ?? 3}`);
  else parts.push(`${open.filter((t) => t.picked !== null).length} of ${open.length} paths chosen`);
  if (model.purger.known) parts.push("a hunter is near");
  else if (model.rival.on && model.rival.known) parts.push("another voice");
  const attention = open.some((t) => t.picked === null) || model.paths.respec;
  return { id: "paths", title: "Paths and answers", summary: parts.join(" \u00b7 "), attention };
}

export function voiceGroups(
  model: VoiceModel,
  wants: WantsModel,
  food: FoodMemoryModel | null = null,
  echo: EchoModel | null = null,
): VoiceGroup[] {
  const groups: (VoiceGroup | null)[] = [
    wantsGroup(wants, food), echoesGroup(echo), stirGroup(model), owedGroup(model), pathsGroup(model),
  ];
  return groups.filter((g): g is VoiceGroup => g !== null);
}

// The group that starts open: the first one that wants an answer, else none.
export function defaultOpenGroup(groups: VoiceGroup[]): VoiceGroupId | null {
  return groups.find((g) => g.attention)?.id ?? null;
}

export function levelLabel(model: VoiceModel): { level: string; next: string; hosts: string } {
  const pct = Math.round(model.xpShare * 100);
  return {
    level: `Level ${model.level}${model.atCap ? " (the height of it)" : ""}`,
    next: model.atCap ? "No higher to climb" : `${pct}% to level ${model.level + 1}`,
    hosts: `${plural(model.hosts, "host", "hosts")} carried${model.adrift ? " \u00b7 adrift" : ""}`,
  };
}
