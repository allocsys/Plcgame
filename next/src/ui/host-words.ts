// Plain words for how the host feels about the voice (PARASITE-UI): the
// suspicion stage and strain band, and the path he takes once he knows.
// Leaf: no state, no DOM.
import type { MindPath, MindStage, StrainBand } from "../rules/mind.ts";

const STAGE_LINE: Readonly<Record<MindStage, string>> = {
  1: "He thinks the thoughts are his own.",
  2: "He feels uneasy about his own mind.",
  3: "He suspects something is whispering to him.",
  4: "He knows the voice is there.",
};

const BAND_LINE: Readonly<Record<StrainBand, string>> = {
  clear: "",
  headache: " His head aches a little.",
  pounding: " His head is pounding.",
  refusing: " He is too strained to listen.",
};

const PATH_LINE: Readonly<Record<MindPath, string | null>> = {
  none: null,
  partner: "He treats the voice as a partner.",
  cowed: "He fears the voice and obeys.",
  ally: "He trusts the voice as an ally.",
  hostile: "He is hostile to the voice.",
};

export const HOST_WORDS = {
  voice: (stage: MindStage, band: StrainBand): string => `${STAGE_LINE[stage]}${BAND_LINE[band]}`,
  path: (path: MindPath): string | null => PATH_LINE[path],
};
