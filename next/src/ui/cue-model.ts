// Feedback moments (PARASITE-UI, PUI-4): what changed since the last look
// that deserves a short cue. Pure: state in, plain data out; it never
// changes state. The HUD turns each cue into a pulse or a toast line.
import { knowing } from "../rules/lore.ts";
import { stageOf } from "../rules/mind.ts";
import type { ThoughtOutcome } from "../rules/thought-log.ts";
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
  strain: number; // the host's, to tell what a thought cost him
  suspicion: number;
}

export type Cue =
  | { kind: "thought"; tone: LogTone; line: string } // he answered a thought: taken, refused, put off...
  | { kind: "era" } // a new era opened: show its card
  | { kind: "level"; line: string } // the voice grew
  | { kind: "learn"; line: string | null } // the voice learned a thing; a line only for several at once
  | { kind: "eye"; line: string | null }; // he grew warier; a line only near discovery

const RESULT: Readonly<Record<ThoughtOutcome, string>> = {
  taken: "He takes the thought",
  later: "He puts it off",
  refused: "He turns it down",
  pressing: "His own need comes first, at no cost",
  wall: "His head is too sore to hear you",
  dropped: "He never got round to it",
};

// One line for the player: what became of the thought and what it cost.
export function resultLine(outcome: ThoughtOutcome, strained: boolean, warier: boolean): string {
  const costs = [strained ? "it strains his head" : "", warier ? "he grows warier" : ""]
    .filter((part) => part !== "").join(" and ");
  return costs ? `${RESULT[outcome]}: ${costs}.` : `${RESULT[outcome]}.`;
}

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
    strain: hero?.mind.strain ?? 0,
    suspicion: hero?.mind.suspicion ?? 0,
  };
}

// The cues owed since `mark`, oldest concern first. A swap of host that
// drops suspicion gives no cue: only a rise counts.
export function cuesSince(mark: CueMark, state: SimState): Cue[] {
  const now = cueMark(state);
  const cues: Cue[] = [];
  const last = state.parasite.log.at(-1);
  if (now.log !== mark.log && last) {
    cues.push({
      kind: "thought", tone: OUTCOME_WORDS[last.outcome].tone,
      line: resultLine(last.outcome, now.strain > mark.strain, now.suspicion > mark.suspicion),
    });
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
