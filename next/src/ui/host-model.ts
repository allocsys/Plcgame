// The Host panel of the Voice sheet (PARASITE-UI): who the voice is riding
// and where he stands toward it, in plain words. What he is doing, how he
// feels, what he lacks, how open he is to a thought, whether one is
// working in him. No numbers: the voice senses, it does not measure.
// Pure: state in, plain data out; it never changes state.
import { moodBand } from "../rules/bonds.ts";
import { yearLabel } from "../rules/era.ts";
import { HOST_WORDS } from "./host-words.ts";
import { activeEffects, effectDef } from "../rules/mood.ts";
import { acceptChance, effStage, openness, strainBand } from "../rules/mind.ts";
import { taskLabel } from "../sim/party-ai.ts";
import type { SimState } from "../sim/state.ts";
import { needBars } from "./model.ts";

export interface HostModel {
  hasHost: boolean;
  name: string;
  year: string; // the label year, "100 BC"
  doing: string;
  mood: string;
  lacking: string[]; // needs that are low, worst first
  effects: string[]; // active moods: "well-fed", "restless"...
  open: { label: string; hint: string }; // how open he is to a thought
  voice: string; // what he feels about the voice
  path: string | null; // how he stands toward it once he knows
  pending: string | null; // a thought on his mind
}

const NONE: HostModel = {
  hasHost: false, name: "", year: "", doing: "", mood: "", lacking: [], effects: [],
  open: { label: "", hint: "" }, voice: "", path: null, pending: null,
};

// How open he is, from the chance he takes an ordinary thought now.
export function openWords(chance: number): { label: string; hint: string } {
  if (chance <= 0) return { label: "Closed", hint: "Too strained to hear anything." };
  if (chance < 0.25) return { label: "Hard to reach", hint: "Only thoughts that suit him have a chance." };
  if (chance < 0.45) return { label: "Hesitant", hint: "He weighs every thought before taking it." };
  if (chance < 0.65) return { label: "Open", hint: "Thoughts that fit him land often." };
  return { label: "Receptive", hint: "Most thoughts take hold." };
}

export function hostModel(state: SimState): HostModel {
  const host = state.actors[0];
  if (!host || host.dead || state.parasite.adrift) return NONE;
  const mind = host.mind;
  const doing = host.asleep ? "sleeping"
    : host.task ? taskLabel(host.task.act)
    : host.action ? taskLabel(host.action.actionId)
    : "idle";
  const chance = acceptChance(0.5, openness(host.stats, host.traits), mind.strain, effStage(mind), mind.path);
  const stage = effStage(mind);
  const band = strainBand(mind.strain);
  const voice = HOST_WORDS.voice(stage, band);
  const pending = mind.pending === null ? null
    : mind.pending.waitIdle ? "He is putting a thought off." : "A thought is working in him.";
  return {
    hasHost: true,
    name: host.name,
    year: yearLabel(state.parasite.era.year),
    doing,
    mood: moodBand(host.mood).kind,
    lacking: needBars(host.needs).filter((bar) => bar.state !== "ok")
      .sort((a, b) => a.value - b.value).map((bar) => bar.label),
    effects: activeEffects(host.effects, state.step).map((e) => effectDef(e.kind)?.label ?? e.kind),
    open: openWords(chance),
    voice,
    path: HOST_WORDS.path(mind.path),
    pending,
  };
}
