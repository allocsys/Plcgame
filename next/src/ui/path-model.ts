// The path picker (plan.md 8c, P7f-4): at levels 3, 6 and 9 the voice
// walks one of four paths per tier. A first pick in an empty tier is
// free; changing one needs a rebirth (host death or leap). Mirrors
// pickRefusal in rules/branches.ts (it never decides: the sim
// re-validates the command). Pure: state in, plain data out.
import {
  BRANCHES, BRANCH_LEVELS, CHORUS_HIVE, CHORUS_POOL, PUPPET_OVERSHADOW, PUPPET_UPKEEP, SCHOLAR_ECHO,
  SCHOLAR_REVEAL, WHISPER_QUIET, WHISPER_SIGN, WHISPER_TOLL, openTiers, pickRefusal,
} from "../rules/branches.ts";
import type { Branch } from "../rules/branches.ts";
import type { Command } from "../sim/commands.ts";
import type { SimState } from "../sim/state.ts";

const pct = (n: number): string => `${Math.round(n * 100)}%`;

export const BRANCH_LABEL: Readonly<Record<Branch, string>> = {
  whisperer: "Whisperer", puppeteer: "Puppeteer", scholar: "Scholar", chorus: "Chorus",
};

export const BRANCH_INFO: Readonly<Record<Branch, string>> = {
  whisperer: `Quiet: suspicion grows ${pct(WHISPER_QUIET)} slower, each thought strains ${pct(WHISPER_TOLL)} less, signs cost ${pct(WHISPER_SIGN)} less focus.`,
  puppeteer: `Carriers: an extra carrier slot (a second with all three tiers), overshadow holds ${pct(PUPPET_OVERSHADOW)} longer, carriers weigh ${pct(PUPPET_UPKEEP)} less.`,
  scholar: `Learning: hunches and insights strain ${pct(SCHOLAR_REVEAL)} less, echoes carry ${pct(SCHOLAR_ECHO)} more.`,
  chorus: `Many voices: carriers share strain ${pct(CHORUS_HIVE)} more evenly, pooled thoughts land ${pct(CHORUS_POOL)} easier.`,
};

export interface PathOption {
  branch: Branch;
  label: string;
  info: string;
  active: boolean; // the path picked in this tier
  reason: string | null; // why it cannot be chosen now, null when it can
  command: Command;
}

export interface PathTier {
  tier: number;
  level: number; // the level that opens it
  open: boolean;
  picked: Branch | null;
  options: PathOption[]; // only for an open tier
}

export interface PathModel {
  tiers: PathTier[];
  respec: boolean; // a rebirth earned one change
  nextLevel: number | null; // the level that opens the next closed tier
}

export function pathModel(state: SimState): PathModel {
  const parasite = state.parasite;
  const branches = parasite.branches;
  const opened = openTiers(parasite.level);
  const tiers = BRANCH_LEVELS.map((level, tier): PathTier => {
    const open = opened.includes(tier);
    const picked = branches.picks[tier] ?? null;
    const options = open ? BRANCHES.map((branch): PathOption => ({
      branch,
      label: BRANCH_LABEL[branch],
      info: BRANCH_INFO[branch],
      active: picked === branch,
      reason: pickRefusal(branches, parasite.level, tier, branch),
      command: { kind: "branch", tier, branch },
    })) : [];
    return { tier, level, open, picked, options };
  });
  const closed = tiers.find((t) => !t.open);
  return { tiers, respec: branches.respec, nextLevel: closed ? closed.level : null };
}
