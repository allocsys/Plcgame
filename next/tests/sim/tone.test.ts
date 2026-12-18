// The voice's tone (P7d-2, plan.md 8c): pure effects, the tone command
// and its change rule, Discovery odds, save backfill, determinism.
import assert from "node:assert/strict";
import { test } from "node:test";
import { assess, startDiscovery } from "../../src/rules/discovery.ts";
import type { Profile } from "../../src/rules/discovery.ts";
import { XP_AT, cleanParasite, startParasite } from "../../src/rules/parasite.ts";
import {
  CUNNING_HUNCH, CUNNING_QUIET, KIND_ACCEPT, STERN_ACCEPT, STERN_RESENT, TONE_CHANGE_SUSPICION,
  TONES, canChangeTone, toneAccept, toneLean, toneQuiet, toneResent, toneStrain, toneThought,
} from "../../src/rules/tone.ts";
import { hashState } from "../../src/sim/hash.ts";
import { gainSuspicion } from "../../src/sim/parasite.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

const profile = (tone: Profile["tone"]): Profile => ({
  stats: { will: 3, intuition: 3, int: 3 } as Profile["stats"], traits: [], mood: 60, strain: 0,
  hurt: false, starving: false, exhausted: false, alone: false, night: false, bond: 0,
  helped: 5, forgets: 0, hostile: false, tone,
});

test("no tone plays as before: every effect is neutral", () => {
  assert.equal(toneAccept(null, 1, 1), 0);
  assert.equal(toneQuiet(null), 1);
  assert.equal(toneStrain(null, "hunch"), 1);
  assert.equal(toneResent(null), 0);
  for (const a of ["seduce", "scare", "soften", "forget"]) assert.equal(toneLean(null, a), 0);
  assert.equal(toneThought(null, "go", "plain"), "plain");
  assert.deepEqual(startParasite().tone, null);
});

test("Kind helps fitting thoughts and Soften, Cunning is quiet and cheap on Hunches, Stern pushes the weak-willed", () => {
  assert.equal(toneAccept("kind", 0.9, 3), KIND_ACCEPT);
  assert.equal(toneAccept("kind", 0.2, 3), 0);
  assert.equal(toneAccept("stern", 0.2, 2), STERN_ACCEPT);
  assert.equal(toneAccept("stern", 0.9, 4), 0);
  assert.equal(toneAccept("cunning", 1, 1), 0);
  assert.equal(toneQuiet("cunning"), CUNNING_QUIET);
  assert.equal(toneStrain("cunning", "hunch"), CUNNING_HUNCH);
  assert.equal(toneStrain("cunning", "go"), 1);
  assert.equal(toneStrain("kind", "hunch"), 1);
  assert.equal(toneResent("stern"), STERN_RESENT);
  assert.equal(toneResent("kind"), 0);
});

test("tones shift Discovery odds the way the plan says", () => {
  const none = (a: "seduce" | "scare" | "soften"): number => assess(a, profile(null)).chance;
  const at = (tone: Profile["tone"], a: "seduce" | "scare" | "soften"): number => assess(a, profile(tone)).chance;
  assert.ok(at("kind", "soften") > none("soften"));
  assert.ok(at("kind", "scare") < none("scare"));
  assert.ok(at("cunning", "seduce") > none("seduce"));
  assert.ok(at("stern", "scare") > none("scare"));
  assert.ok(at("stern", "soften") < none("soften"));
  assert.equal(at("cunning", "scare"), none("scare"));
  assert.ok(startDiscovery().helped === 0);
});

test("each tone words the thoughts its own way", () => {
  const lines = TONES.map((t) => toneThought(t, "go", "plain"));
  assert.equal(new Set(lines).size, TONES.length);
  assert.ok(lines.every((l) => l !== "plain"));
  assert.equal(toneThought("kind", "unknown-act", "plain"), "plain");
});

test("the change rule: first choice free, then one milestone level at a time", () => {
  assert.equal(canChangeTone(null, 1, 1), true);
  assert.equal(canChangeTone("kind", 1, 1), false);
  assert.equal(canChangeTone("kind", 1, 2), false);
  assert.equal(canChangeTone("kind", 1, 3), true);
  assert.equal(canChangeTone("kind", 3, 5), false);
  assert.equal(canChangeTone("kind", 3, 6), true);
  assert.equal(canChangeTone("kind", 2, 9), true);
});

test("the tone command: choose free, refuse a bad or repeated tone, change at a milestone with a suspicion bump", () => {
  const state = createState(21);
  const host = state.actors[0];
  assert.ok(host);
  const rejected = (events: ReturnType<typeof step>): string[] =>
    events.flatMap((e) => e.type === "commandRejected" ? [e.reason] : []);

  assert.deepEqual(rejected(step(state, [{ kind: "tone", tone: "kind" }])), []);
  assert.equal(state.parasite.tone, "kind");
  assert.equal(host.mind.suspicion, 0, "the first choice costs nothing");

  assert.equal(rejected(step(state, [{ kind: "tone", tone: "kind" }])).length, 1, "already kind");
  assert.equal(rejected(step(state, [{ kind: "tone", tone: "nasty" as never }])).length, 1, "unknown");
  assert.equal(rejected(step(state, [{ kind: "tone", tone: "stern" }])).length, 1, "no milestone yet");
  assert.equal(state.parasite.tone, "kind");

  state.parasite.xp = XP_AT[2] ?? 0; // level 3
  state.parasite.level = 3;
  const before = host.mind.suspicion;
  assert.deepEqual(rejected(step(state, [{ kind: "tone", tone: "stern" }])), []);
  assert.equal(state.parasite.tone, "stern");
  assert.equal(state.parasite.toneAt, 3);
  assert.ok(host.mind.suspicion >= before + TONE_CHANGE_SUSPICION - 0.01, "the host senses the change");
  assert.equal(rejected(step(state, [{ kind: "tone", tone: "cunning" }])).length, 1, "one change per milestone");
});

test("no tone change without a living host", () => {
  const state = createState(22);
  state.parasite.adrift = { sinceStep: state.step };
  const events = step(state, [{ kind: "tone", tone: "kind" }]);
  assert.equal(state.parasite.tone, null);
  assert.ok(events.some((e) => e.type === "commandRejected"));
});

test("Cunning gains less suspicion from the same thought", () => {
  const a = createState(30);
  const b = createState(30);
  b.parasite.tone = "cunning";
  const ha = a.actors[0];
  const hb = b.actors[0];
  assert.ok(ha && hb);
  gainSuspicion(a, ha.mind, 10);
  gainSuspicion(b, hb.mind, 10);
  assert.ok(hb.mind.suspicion < ha.mind.suspicion);
});

test("save backfill: junk tone drops, level bounds toneAt, tone survives a save and replays", () => {
  assert.equal(cleanParasite({ xp: 0, tone: "loud" }).tone, null);
  assert.equal(cleanParasite({ xp: 0, tone: "stern" }).tone, "stern");
  assert.equal(cleanParasite({ xp: 0, toneAt: 99 }).toneAt, 1);
  assert.equal(cleanParasite({ xp: 0 }).toneAt, 1);

  const a = createState(55);
  step(a, [{ kind: "tone", tone: "cunning" }]);
  for (let n = 0; n < 200; n++) step(a, []);
  const loaded = parseSave(serializeSave(a));
  assert.ok(loaded.ok);
  assert.equal(loaded.state.parasite.tone, "cunning");
  assert.equal(hashState(loaded.state), hashState(a));
  const b = createState(55);
  step(b, []);
  for (let n = 0; n < 200; n++) step(b, []);
  assert.notEqual(hashState(b), hashState(a), "the tone is in the hash");
});
