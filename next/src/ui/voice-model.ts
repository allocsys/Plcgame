// What the Voice sheet shows (plan.md 8a, 8c): the parasite's level and
// progress, and its tone. Later sections (signs, paths, debt and so on)
// add their own models beside this one. Pure: state in, plain data out.
import { LEVEL_CAP, XP_AT } from "../rules/parasite.ts";
import { TONES, TONE_CHANGE_SUSPICION, TONE_MILESTONES, canChangeTone } from "../rules/tone.ts";
import type { VoiceTone } from "../rules/tone.ts";
import type { SimState } from "../sim/state.ts";
import { debtModel } from "./debt-model.ts";
import type { DebtModel } from "./debt-model.ts";
import { dogModel } from "./dog-model.ts";
import type { DogModel } from "./dog-model.ts";
import { dreamModel } from "./dream-model.ts";
import type { DreamModel } from "./dream-model.ts";
import { pathModel } from "./path-model.ts";
import type { PathModel } from "./path-model.ts";
import { overshadowModel } from "./overshadow-model.ts";
import type { OvershadowModel } from "./overshadow-model.ts";
import { purgerModel } from "./purger-model.ts";
import type { PurgerModel } from "./purger-model.ts";
import { rivalModel } from "./rival-model.ts";
import type { RivalModel } from "./rival-model.ts";
import { signModel } from "./sign-model.ts";
import type { SignModel } from "./sign-model.ts";

export const TONE_LABEL: Readonly<Record<VoiceTone, string>> = {
  kind: "Kind", cunning: "Cunning", stern: "Stern",
};
export const TONE_INFO: Readonly<Record<VoiceTone, string>> = {
  kind: "Safe, helpful thoughts land more often. Soften works better, Scare worse.",
  cunning: "He grows wary slower, Hunches cost less, Seduce works better.",
  stern: "Low-will hosts yield more readily, Scare works better, Soften worse. Resentment builds.",
};

export interface ToneOption { tone: VoiceTone; label: string; info: string; active: boolean }

export interface ToneModel {
  current: VoiceTone | null;
  canChange: boolean; // the first choice is always open
  firstChoice: boolean;
  options: ToneOption[];
  nextChangeLevel: number | null; // the milestone that reopens it, when closed
  warn: string | null; // what a change costs
}

export interface VoiceModel {
  level: number;
  atCap: boolean;
  xpShare: number; // 0..1 toward the next level, 1 at the cap
  hosts: number;
  adrift: boolean;
  tone: ToneModel;
  signs: SignModel;
  dream: DreamModel;
  overshadow: OvershadowModel;
  debt: DebtModel;
  dog: DogModel;
  paths: PathModel;
  rival: RivalModel;
  purger: PurgerModel;
}

export function toneModel(tone: VoiceTone | null, toneAt: number, level: number): ToneModel {
  const canChange = canChangeTone(tone, toneAt, level);
  const nextChangeLevel = canChange ? null : TONE_MILESTONES.find((m) => m > toneAt) ?? null;
  return {
    current: tone,
    canChange,
    firstChoice: tone === null,
    options: TONES.map((t) => ({ tone: t, label: TONE_LABEL[t], info: TONE_INFO[t], active: t === tone })),
    nextChangeLevel,
    warn: tone !== null && canChange
      ? `Changing it makes him feel something is different (suspicion +${TONE_CHANGE_SUSPICION}).` : null,
  };
}

export function voiceModel(state: SimState): VoiceModel {
  const p = state.parasite;
  const level = Math.min(Math.max(1, p.level), LEVEL_CAP);
  const atCap = level >= LEVEL_CAP;
  const floor = XP_AT[level - 1] ?? 0;
  const ceil = XP_AT[level] ?? floor;
  const xpShare = atCap || ceil <= floor ? 1 : Math.min(1, Math.max(0, (p.xp - floor) / (ceil - floor)));
  return { level, atCap, xpShare, hosts: p.hosts, adrift: p.adrift !== null, tone: toneModel(p.tone, p.toneAt, level), signs: signModel(state), dream: dreamModel(state), overshadow: overshadowModel(state), debt: debtModel(state), dog: dogModel(state), paths: pathModel(state), rival: rivalModel(state), purger: purgerModel(state) };
}
