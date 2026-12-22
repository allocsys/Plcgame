// What a followed thought got him (FEEL-FEEDBACK). Watches the host from
// the answered thought until he is free again, then names what was added
// to his pack. Reads state only and is never saved.
import { itemDef } from "../rules/items.ts";
import { engaged } from "../sim/mind.ts";
import type { SimState } from "../sim/state.ts";
import { heroOf } from "../sim/state.ts";
import { logKey } from "./log-model.ts";

export interface GainWatch {
  log: string; // logKey at the last look
  pack: Record<string, number> | null; // before he started; null = nothing watched
}

export function gainWatch(state: SimState): GainWatch {
  return { log: logKey(state), pack: null };
}

// Advances the watch; returns the line once the thought is carried out.
export function gainLine(watch: GainWatch, state: SimState): string | null {
  const hero = heroOf(state);
  const key = logKey(state);
  if (key !== watch.log) {
    watch.log = key;
    const outcome = state.parasite.log.at(-1)?.outcome;
    watch.pack = hero && (outcome === "taken" || outcome === "later") ? { ...hero.inv } : null;
  }
  const before = watch.pack;
  if (!before) return null;
  if (!hero || hero.dead) {
    watch.pack = null;
    return null;
  }
  if (hero.mind.pending) { // not started: what arrives now is not the thought's
    watch.pack = { ...hero.inv };
    return null;
  }
  if (engaged(hero)) return null;
  watch.pack = null;
  const gains = Object.entries(hero.inv)
    .map(([item, count]) => ({ item, more: count - (before[item] ?? 0) }))
    .filter((g) => g.more > 0)
    .map((g) => `+${g.more} ${(itemDef(g.item)?.name ?? g.item).toLowerCase()}`);
  return gains.length ? `From that thought: ${gains.join(", ")}.` : null;
}
