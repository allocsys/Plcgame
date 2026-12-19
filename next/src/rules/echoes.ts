// Echoes (plan.md 8c, P7f-1). When the voice moves to a new host he
// gains a share of the old host's skills as dim memories: a quarter of
// the xp, capped by how strong the voice is, doubled when the old host
// let go willingly. An echo only lifts a skill, never lowers it, and
// replaces nothing he already has beyond that. Leaf: numbers and a
// pure function; the sim writes the result.

export const ECHO_SHARE = 0.25; // share of the old host's skill xp
export const HAND_OVER_MULT = 2; // a willing hand-over doubles the share
export const ECHO_CAP_PER_LEVEL = 25; // most skill xp an echo can give, per voice level
export const ECHO_MIN_GAIN = 1; // a smaller lift than this is not worth a memory

export interface Echo {
  skill: string;
  xp: number; // his skill xp after the echo
  gain: number; // how much it lifted
}

// Skill xp an echo of `fromXp` would give. Junk gives nothing.
// `scale` stretches the share and the cap together (the Scholar path).
export function echoXp(fromXp: number, level: number, handOver: boolean, scale = 1): number {
  if (!(fromXp > 0) || !(level >= 1)) return 0;
  const more = scale > 0 && Number.isFinite(scale) ? scale : 1;
  const share = ECHO_SHARE * (handOver ? HAND_OVER_MULT : 1) * more;
  return Math.min(fromXp * share, ECHO_CAP_PER_LEVEL * Math.floor(level) * more);
}

// Which of the new host's skills rise, biggest lift first (ties by name,
// so the result never depends on key order).
export function echoes(
  from: Readonly<Record<string, number>>,
  to: Readonly<Record<string, number>>,
  level: number,
  handOver: boolean,
  scale = 1,
): Echo[] {
  const out: Echo[] = [];
  for (const skill of Object.keys(from)) {
    const own = to[skill];
    const have = typeof own === "number" && Number.isFinite(own) ? own : 0;
    const xp = echoXp(from[skill] ?? 0, level, handOver, scale);
    const gain = xp - have;
    if (gain >= ECHO_MIN_GAIN) out.push({ skill, xp, gain });
  }
  return out.sort((a, b) => b.gain - a.gain || (a.skill < b.skill ? -1 : 1));
}
