// Turns the cue model into small signals: a pulse on the Voice tab for an
// answered thought or a level-up, a gold pulse on the Craft tab when the
// voice learns a thing, a pulse on the mind gauge when he grows
// warier, and a toast line for the rare moments worth words. The first
// look after a load only records a baseline, so a saved game never
// replays old cues. DOM work is left to the callbacks.
import { cueMark, cuesSince } from "./cue-model.ts";
import { eraCardModel } from "./era-card-model.ts";
import { gainLine, gainWatch } from "./gain-model.ts";
import { murmurLine, murmurWatch } from "./murmur-model.ts";
import { showEraCard } from "./hud-era-card.ts";
import type { GainWatch } from "./gain-model.ts";
import type { CueMark } from "./cue-model.ts";
import type { PulseTone } from "./hud-tabs.ts";
import type { SimState } from "../sim/state.ts";

export interface CueTargets {
  tab(tone: PulseTone, name?: string): void;
  eye(): void;
  say(line: string): void;
}

export interface Cues {
  update(state: SimState, heard?: string): void;
}

export function createCues(targets: CueTargets): Cues {
  let mark: CueMark | null = null;
  let watch: GainWatch | null = null;
  const quiet = murmurWatch();
  return {
    update(state, heard) {
      const murmur = murmurLine(quiet, state, heard);
      if (murmur) targets.say(murmur);
      watch ??= gainWatch(state);
      const gained = gainLine(watch, state);
      if (gained) targets.say(gained);
      const next = cueMark(state);
      const cues = mark ? cuesSince(mark, state) : [];
      mark = next;
      for (const cue of cues) {
        if (cue.kind === "thought") {
          targets.tab(cue.tone);
          targets.say(cue.line);
        }
        else if (cue.kind === "era") {
          const card = eraCardModel(state);
          if (card) showEraCard(card);
        }
        else if (cue.kind === "level") {
          targets.tab("level");
          targets.say(cue.line);
        } else if (cue.kind === "learn") {
          targets.tab("level", "craft");
          if (cue.line) targets.say(cue.line);
        } else {
          targets.eye();
          if (cue.line) targets.say(cue.line);
        }
      }
    },
  };
}
