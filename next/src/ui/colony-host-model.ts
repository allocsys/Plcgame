// Colony C-4 host model (colony-plan.md §4/§6): pure state ->
// host card/panel. The host is colony.hostId (chosen at start,
// plan §8), NOT actors[0] -- the old hero slot. Daimon line,
// offer, takeover slip, witness signs and the ask prompt all
// read the existing daimon state; commands go out with
// actor = hostId (accept / resist / answerDaimon). Charlie's
// host sim is parallel: until it lands those commands only take
// effect when hostId is still the hero actor (sim/daimon.ts
// rejects a non-hero host), so the UI is a faithful stub API
// against that contract, reported as a gap, not papered over.
import { beliefOf } from "../rules/belief.ts";
import { OFFER_RING, SIGNS_ASK } from "../rules/daimon.ts";
import type { OfferKind, SlipKind } from "../rules/daimon.ts";
import { wantText } from "../sim/daimon-wants.ts";
import { residueOf } from "../sim/host-residue.ts";
import { STEPS_PER_DAY } from "../rules/time-scale.ts";
import type { ActorState, SimState } from "../sim/state.ts";

export function hostIdOf(state: SimState): number | null {
  return state.colony?.hostId ?? state.actors[0]?.id ?? null;
}
export const isHost = (state: SimState, id: number): boolean =>
  hostIdOf(state) === id;

const TAKE: Readonly<Record<OfferKind, string>> = {
  strength: "Take its strength", sight: "Take its sight",
  flight: "Take its legs", endure: "Let it bear this",
  knowing: "Take its knowing", tongue: "Take its tongue",
};

const SLIP_LINE: Readonly<Record<SlipKind, string>> = {
  drift: "Its legs, not theirs — drifting off the task list",
  well: "Walking to the well, unasked",
  help: "Helping, whether they meant to or not",
  sly: "A sly feeling that is not theirs",
  warm: "A warmth that is not theirs",
  rot: "Something rotting behind their eyes",
  words: "Words in their mouth that are not theirs",
  landmark: "Seeing a place that is not there",
  eat: "Eating from the stores, unasked",
  gate: "Opening the gate in the dark",
};

export interface WitnessChip {
  id: number; name: string; signs: number; told: boolean;
  mundane: number; uncanny: number; stance: string; // E-2 belief
  // At SIGNS_ASK they ask the host about it (plan §4).
  willAsk: boolean;
}

export interface HostModel {
  hostId: number; name: string; voice: string;
  // The daimon line for the host card: want, else night report,
  // else a quiet holding line. Null when no daimon rides yet.
  line: string | null;
  offer: { kind: OfferKind; label: string; share: number; loud: boolean } | null;
  slip: { kind: SlipKind; label: string; ring: number; resisting: boolean } | null;
  witnesses: WitnessChip[];
  asking: { who: number; name: string } | null;
  // Stub-API truth: commands bite only while host is the hero.
  commandsLive: boolean;
}

export function hostModel(state: SimState): HostModel | null {
  const hostId = hostIdOf(state);
  const host = state.actors.find((a) => a.id === hostId);
  if (!host) return null;
  const daimon = state.daimon;
  const voice = state.daimonName ?? "It";
  const slip = daimon?.slip ?? null;
  const offer = !slip && daimon?.offer ? daimon.offer : null;
  const witnesses: WitnessChip[] = Object.entries(daimon?.seen ?? {})
    .map(([id, w]) => {
      const belief = beliefOf(w);
      return {
        id: Number(id),
        name: state.actors.find((a) => a.id === Number(id))?.name ?? "Someone",
        signs: w.signs, told: w.told === true,
        mundane: belief.mundane, uncanny: belief.uncanny, stance: belief.stance,
        willAsk: w.signs >= SIGNS_ASK,
      };
    })
    .filter((w) => w.signs > 0 || w.told || w.uncanny > 0 || w.mundane > 0)
    .sort((a, b) => b.signs - a.signs);
  const asking = daimon?.asking
    ? { who: daimon.asking.who,
        name: state.actors.find((a) => a.id === daimon.asking?.who)?.name
          ?? "Someone" }
    : null;
  const line = !daimon ? null
    : slip ? SLIP_LINE[slip.kind]
    : offer ? `${voice} offers: ${TAKE[offer.kind].toLowerCase()}.`
    : daimon.want ? `${voice} wants: ${wantText(state, daimon.want)}`
    : daimon.night ? daimon.night
    : asking ? `${asking.name} has seen enough to ask.`
    : `${voice} rides quiet in ${host.name}.`;
  return {
    hostId: host.id, name: host.name, voice, line,
    offer: offer ? {
      kind: offer.kind, label: TAKE[offer.kind], loud: offer.loud === true,
      share: Math.max(0, Math.min(1, (offer.until - state.step) / OFFER_RING)),
    } : null,
    slip: slip ? {
      kind: slip.kind, label: SLIP_LINE[slip.kind],
      ring: Math.max(0, Math.min(1, slip.ring)),
      resisting: daimon?.resisting === true,
    } : null,
    witnesses, asking,
    commandsLive: state.actors[0]?.id === host.id,
  };
}

export interface ResidueChip {
  strength: number; daysLeft: number; // whole days until it fades
  label: string; // card chip, e.g. "◉ 8"
  pill: string; // inspector pill, e.g. "◉ residue 8 · fades ~3d"
}

// Former-host residue (sim/host-residue.ts) as presentation only:
// strength + fade time from existing state, no new mechanics.
export function residueChip(
  actor: ActorState, step: number,
): ResidueChip | null {
  const residue = residueOf(actor);
  if (!residue || actor.dead) return null;
  const daysLeft = Math.max(1,
    Math.ceil((residue.until - step) / STEPS_PER_DAY));
  return {
    strength: residue.strength, daysLeft,
    label: `◉ ${residue.strength}`,
    pill: `◉ residue ${residue.strength} · fades ~${daysLeft}d`,
  };
}

// Compact sign total for the host card chip ("◉ 2/3").
export function signChip(model: HostModel | null): string | null {
  if (!model || !model.witnesses.length) return null;
  const worst = Math.max(...model.witnesses.map((w) => w.signs));
  return worst > 0 ? `◉ ${worst}/${SIGNS_ASK}` : null;
}
