// Feedback moments (PARASITE-UI, PUI-4): what changed since the last look
// that deserves a short cue. Pure: state in, plain data out; it never
// changes state. The HUD turns each cue into a pulse or a toast line.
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
}

export type Cue =
  | { kind: "thought"; tone: LogTone } // he answered a thought: taken, refused, put off...
  | { kind: "level"; line: string } // the voice grew
  | { kind: "eye"; line: string | null }; // he grew warier; a line only near discovery

export function cueMark(state: SimState): CueMark {
  const hero = heroOf(state);
  return {
    log: logKey(state),
    level: state.parasite.level,
    stage: hero && !hero.dead ? stageOf(hero.mind.suspicion) : 1,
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
  if (now.level > mark.level) {
    cues.push({ kind: "level", line: `The voice grows stronger: level ${now.level}.` });
  }
  if (now.stage > mark.stage && now.stage >= 2 && now.stage < 4) {
    cues.push({ kind: "eye", line: now.stage === 3 ? "He is close to noticing the voice." : null });
  }
  return cues;
}
