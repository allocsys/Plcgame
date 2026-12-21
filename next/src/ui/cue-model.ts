// Feedback moments (PARASITE-UI, PUI-4): what changed since the last look
// that deserves a short cue. Pure: state in, plain data out; it never
// changes state. The HUD turns each cue into a pulse or a toast line.
import { knowing } from "../rules/lore.ts";
import { stageOf } from "../rules/mind.ts";
import type { SimState } from "../sim/state.ts";
import { heroOf } from "../sim/state.ts";
import { OUTCOME_WORDS, logKey } from "./log-model.ts";
import type { LogTone } from "./log-model.ts";

// What was last seen, so the next look knows what is new.
export interface CueMark {
  log: string; // logKey at the last look
  level: number; // the voice's level
  stage: number; // how awake he is to the voice, 1..4
  known: string[]; // lore ids the voice fully knows
  era: number; // the era index
}

export type Cue =
  | { kind: "thought"; tone: LogTone } // he answered a thought: taken, refused, put off...
  | { kind: "era" } // a new era opened: show its card
  | { kind: "level"; line: string } // the voice grew
  | { kind: "learn"; line: string | null } // the voice learned a thing; a line only for several at once
  | { kind: "eye"; line: string | null }; // he grew warier; a line only near discovery

// The lore ids the voice fully knows now (sorted, so marks compare).
function knownIds(state: SimState): string[] {
  const { lore, level } = state.parasite;
  return Object.keys(lore).filter((id) => knowing(lore, id, level) === "known").sort();
}

export function cueMark(state: SimState): CueMark {
  const hero = heroOf(state);
  return {
    log: logKey(state),
    level: state.parasite.level,
    stage: hero && !hero.dead ? stageOf(hero.mind.suspicion) : 1,
    known: knownIds(state),
    era: state.parasite.era.index,
  };
}

// The cues owed since `mark`, oldest concern first. A swap of host that
// drops suspicion gives no cue: only a rise counts.
export function cuesSince(mark: CueMark, state: SimState): Cue[] {
  const now = cueMark(state);
  const cues: Cue[] = [];
  const last = state.parasite.log.at(-1);
  if (now.log !== mark.log && last) {
    cues.push({ kind: "thought", tone: OUTCOME_WORDS[last.outcome].tone });
  }
  if (now.era > mark.era) cues.push({ kind: "era" });
  if (now.level > mark.level) {
    cues.push({ kind: "level", line: `The voice grows stronger: level ${now.level}.` });
  }
  // A thing the voice just learned: the sim already says so for one (a
  // note), so words only when several come at once (a level lowers them).
  const fresh = now.known.filter((id) => !mark.known.includes(id));
  if (fresh.length) {
    cues.push({ kind: "learn", line: fresh.length > 1 ? `The voice now understands ${fresh.length} more things.` : null });
  }
  if (now.stage > mark.stage && now.stage >= 2 && now.stage < 4) {
    cues.push({ kind: "eye", line: now.stage === 3 ? "He is close to noticing the voice." : null });
  }
  return cues;
}
