// Branches (P7f-4, plan.md 8c): the tier rules, the branch command, the
// respec that only a rebirth earns, what each path changes, and saves.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BRANCHES, BRANCH_LEVELS, cleanBranches, effectsOf, openTiers, pick, pickRefusal, rebirth, startBranches, steps,
} from "../../src/rules/branches.ts";
import type { Branch } from "../../src/rules/branches.ts";
import { echoXp, echoes } from "../../src/rules/echoes.ts";
import { poolAccept } from "../../src/rules/hive.ts";
import { XP_AT, cleanParasite, nudgeCostFactor } from "../../src/rules/parasite.ts";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { applyEchoes } from "../../src/sim/echoes.ts";
import { hashState } from "../../src/sim/hash.ts";
import { updateHive } from "../../src/sim/hive.ts";
import { enterHost } from "../../src/sim/host-change.ts";
import { gainSuspicion } from "../../src/sim/parasite.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

const close = (a: number, b: number): void => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
const rejected = (events: ReturnType<typeof step>): string[] =>
  events.flatMap((e) => e.type === "commandRejected" ? [e.reason] : []);

function levelTo(state: SimState, level: number): void {
  state.parasite.xp = XP_AT[level - 1] ?? 0;
  state.parasite.level = level;
}

function party(seed: number): { state: SimState; host: ActorState; crew: [ActorState, ActorState] } {
  const state = createState(seed);
  const host = state.actors[0] as ActorState;
  step(state, [
    { kind: "recruit", actor: host.id, candidate: 0 },
    { kind: "recruit", actor: host.id, candidate: 1 },
  ]);
  const crew = state.actors.slice(1) as [ActorState, ActorState];
  assert.equal(crew.length, 2);
  return { state, host, crew };
}

test("a fresh voice has no path and every effect is neutral", () => {
  const e = effectsOf(startBranches(), 10);
  assert.deepEqual(
    [e.quiet, e.toll, e.sign, e.carriers, e.overshadow, e.upkeep, e.reveal, e.echo, e.hive, e.pool],
    [1, 1, 1, 0, 1, 1, 1, 1, 1, 1],
  );
  assert.deepEqual(startBranches().picks, [null, null, null]);
  assert.equal(startBranches().respec, false);
});

test("tiers open at levels 3, 6 and 9", () => {
  assert.deepEqual(BRANCH_LEVELS, [3, 6, 9]);
  assert.deepEqual(openTiers(2), []);
  assert.deepEqual(openTiers(3), [0]);
  assert.deepEqual(openTiers(6.5), [0, 1]);
  assert.deepEqual(openTiers(9), [0, 1, 2]);
  assert.deepEqual(openTiers(Number.NaN), []);
});

test("pick refusals: bad tier, bad path, tier not open, same path, no respec", () => {
  const s = startBranches();
  assert.ok(pickRefusal(s, 9, 7, "scholar"));
  assert.ok(pickRefusal(s, 9, -1, "scholar"));
  assert.ok(pickRefusal(s, 9, 1.5, "scholar"));
  assert.ok(pickRefusal(s, 9, "0", "scholar"));
  assert.ok(pickRefusal(s, 9, 0, "dancer"));
  assert.match(pickRefusal(s, 2, 0, "scholar") ?? "", /level 3/);
  assert.match(pickRefusal(s, 5, 1, "scholar") ?? "", /level 6/);
  assert.equal(pickRefusal(s, 3, 0, "scholar"), null);
  pick(s, 0, "scholar");
  assert.ok(pickRefusal(s, 3, 0, "scholar"), "already that path");
  assert.match(pickRefusal(s, 3, 0, "chorus") ?? "", /rebirth/);
  assert.equal(pickRefusal(s, 6, 1, "scholar"), null, "another tier is free to pick");
});

test("a rebirth earns one change; a first pick never uses it", () => {
  const s = startBranches();
  rebirth(s);
  assert.equal(s.respec, false, "nothing picked, nothing to change");
  pick(s, 0, "whisperer");
  assert.equal(s.respec, false);
  rebirth(s);
  assert.equal(s.respec, true);
  pick(s, 1, "chorus"); // an empty tier keeps the change
  assert.equal(s.respec, true);
  assert.equal(pickRefusal(s, 6, 0, "scholar"), null);
  pick(s, 0, "scholar");
  assert.equal(s.respec, false, "changing a pick uses it");
  assert.equal(s.picks[0], "scholar");
});

test("a path picked in several tiers stacks, and only opened tiers count", () => {
  const all: Branch[] = ["whisperer", "whisperer", "whisperer"];
  const s = { picks: all, respec: false };
  assert.equal(steps(s, 9, "whisperer"), 3);
  assert.equal(steps(s, 5, "whisperer"), 1, "level 5 has opened one tier");
  assert.equal(steps(s, 9, "scholar"), 0);
  const w = effectsOf(s, 9);
  close(w.quiet, 0.7);
  close(w.toll, 0.76);
  close(w.sign, 0.55);
  const p = effectsOf({ picks: ["puppeteer", "puppeteer", "puppeteer"], respec: false }, 9);
  assert.equal(p.carriers, 2);
  close(p.overshadow, 1.75);
  close(p.upkeep, 0.55);
  assert.equal(effectsOf({ picks: ["puppeteer", null, null], respec: false }, 9).carriers, 1);
  assert.equal(effectsOf({ picks: ["puppeteer", "puppeteer", null], respec: false }, 9).carriers, 1);
  const sc = effectsOf({ picks: ["scholar", "scholar", "scholar"], respec: false }, 9);
  close(sc.reveal, 0.64);
  close(sc.echo, 1.6);
  const c = effectsOf({ picks: ["chorus", "chorus", "chorus"], respec: false }, 9);
  close(c.hive, 1.75);
  close(c.pool, 1.9);
  for (const b of BRANCHES) {
    const e = effectsOf({ picks: [b, b, b], respec: false }, 9);
    assert.ok(e.quiet >= 0.4 && e.toll >= 0.4 && e.sign >= 0.4 && e.upkeep >= 0.4 && e.reveal >= 0.4, "the floor holds");
  }
});

test("save backfill: junk drops to an empty slot, the respec needs a pick", () => {
  assert.deepEqual(cleanBranches(null), startBranches());
  assert.deepEqual(cleanBranches("scholar"), startBranches());
  assert.deepEqual(cleanBranches([]), startBranches());
  const messy = cleanBranches({ picks: ["scholar", "nope", 5, "chorus"], respec: true });
  assert.deepEqual(messy.picks, ["scholar", null, null]);
  assert.equal(messy.respec, true);
  assert.equal(cleanBranches({ picks: [], respec: true }).respec, false);
  assert.deepEqual(cleanParasite({ xp: 0 }).branches, startBranches(), "an old save starts empty");
});

test("the branch command: level gate, bad input, no repeats, no change without a rebirth", () => {
  const state = createState(7);
  assert.equal(rejected(step(state, [{ kind: "branch", tier: 0, branch: "scholar" }])).length, 1, "level 1");
  levelTo(state, 3);
  assert.deepEqual(rejected(step(state, [{ kind: "branch", tier: 0, branch: "scholar" }])), []);
  assert.equal(state.parasite.branches.picks[0], "scholar");
  assert.equal(rejected(step(state, [{ kind: "branch", tier: 0, branch: "scholar" }])).length, 1, "same path");
  assert.equal(rejected(step(state, [{ kind: "branch", tier: 0, branch: "chorus" }])).length, 1, "no rebirth yet");
  assert.equal(rejected(step(state, [{ kind: "branch", tier: 1, branch: "chorus" }])).length, 1, "tier not open");
  assert.equal(rejected(step(state, [{ kind: "branch", tier: 5, branch: "chorus" }])).length, 1, "no such tier");
  assert.equal(rejected(step(state, [{ kind: "branch", tier: 0, branch: "dancer" as never }])).length, 1, "no such path");
  assert.equal(state.parasite.branches.picks[0], "scholar");
  rebirth(state.parasite.branches);
  assert.deepEqual(rejected(step(state, [{ kind: "branch", tier: 0, branch: "chorus" }])), []);
  assert.equal(state.parasite.branches.picks[0], "chorus");
  assert.equal(state.parasite.branches.respec, false);
});

test("entering a new host is a rebirth", () => {
  const { state, host, crew } = party(31);
  enterHost(state, crew[0], host, false, []);
  assert.equal(state.parasite.branches.respec, false, "nothing picked: nothing to change");
  state.parasite.branches.picks[0] = "whisperer";
  enterHost(state, crew[1], crew[0], false, []);
  assert.equal(state.parasite.branches.respec, true);
});

test("Whisperer: less suspicion for the same thought and a cheaper nudge", () => {
  const plain = createState(30);
  const walker = createState(30);
  for (const s of [plain, walker]) levelTo(s, 9);
  walker.parasite.branches.picks = ["whisperer", "whisperer", "whisperer"];
  const hp = plain.actors[0];
  const hw = walker.actors[0];
  assert.ok(hp && hw);
  gainSuspicion(plain, hp.mind, 10);
  gainSuspicion(walker, hw.mind, 10);
  assert.ok(hw.mind.suspicion < hp.mind.suspicion);
  assert.ok(nudgeCostFactor(walker.parasite, 1, null) < nudgeCostFactor(plain.parasite, 1, null));
});

test("Scholar: echoes carry more and an insight costs less strain", () => {
  assert.equal(echoXp(100, 4, false), 25);
  close(echoXp(100, 4, false, 1.6), 40);
  assert.equal(echoXp(1000, 2, false), 50);
  close(echoXp(1000, 2, false, 1.6), 80);
  assert.equal(echoXp(100, 4, false, Number.NaN), 25, "junk scale reads as none");
  assert.equal(echoXp(100, 4, false, 0), 25);
  assert.equal(echoXp(100, 4, false, -2), 25);
  assert.equal(echoes({ a: 100 }, {}, 4, false)[0]?.gain, 25);
  close(echoes({ a: 100 }, {}, 4, false, 1.6)[0]?.gain ?? 0, 40);

  const a = party(40);
  const b = party(40);
  for (const p of [a, b]) levelTo(p.state, 3);
  b.state.parasite.branches.picks[0] = "scholar";
  const skill = Object.keys(a.host.skillXp)[0];
  assert.ok(skill);
  for (const p of [a, b]) {
    p.host.skillXp[skill as keyof typeof p.host.skillXp] = 100;
    p.crew[0].skillXp[skill as keyof typeof p.host.skillXp] = 0;
    applyEchoes(p.state, p.host, p.crew[0], false, []);
  }
  const got = (p: { crew: [ActorState, ActorState] }): number => p.crew[0].skillXp[skill as keyof ActorState["skillXp"]];
  assert.equal(got(a), 25);
  close(got(b), 30);

  const lone = createState(41);
  const scholar = createState(41);
  for (const s of [lone, scholar]) levelTo(s, 3);
  scholar.parasite.branches.picks[0] = "scholar";
  for (const s of [lone, scholar]) {
    const h = s.actors[0];
    assert.ok(h);
    step(s, [{ kind: "nudge", actor: h.id, nudge: "insight", skill }]);
  }
  const strain = (s: SimState): number => s.actors[0]?.mind.strain ?? 0;
  assert.ok(strain(lone) > 0);
  assert.ok(strain(scholar) < strain(lone), "the Scholar pays less for the same insight");
});

test("Chorus: the hive evens strain faster and a pooled nudge lands easier", () => {
  const hour = 5 * STEPS_PER_OLD_TICK;
  const run = (chorus: boolean): [number, number] => {
    const { state, crew } = party(31);
    levelTo(state, 3);
    if (chorus) state.parasite.branches.picks[0] = "chorus";
    for (const mate of crew) {
      mate.mind.infection.stage = "carrier";
      mate.mind.infection.sinceStep = 0;
    }
    crew[0].mind.strain = 80;
    crew[1].mind.strain = 20;
    state.step = hour;
    updateHive(state);
    return [crew[0].mind.strain, crew[1].mind.strain];
  };
  const [plainA, plainB] = run(false);
  const [chorA, chorB] = run(true);
  close(plainA, 71);
  close(plainB, 29);
  close(chorA, 68.75);
  close(chorB, 31.25);
  const pool = effectsOf({ picks: ["chorus", null, null], respec: false }, 3).pool;
  assert.ok(poolAccept(1) * pool > poolAccept(1));
});

test("a path survives a save and is part of the hash", () => {
  const a = createState(55);
  levelTo(a, 6);
  step(a, [{ kind: "branch", tier: 0, branch: "puppeteer" }, { kind: "branch", tier: 1, branch: "scholar" }]);
  for (let n = 0; n < 120; n++) step(a, []);
  assert.deepEqual(a.parasite.branches.picks, ["puppeteer", "scholar", null]);
  const loaded = parseSave(serializeSave(a));
  assert.ok(loaded.ok);
  assert.deepEqual(loaded.state.parasite.branches, a.parasite.branches);
  assert.equal(hashState(loaded.state), hashState(a));
  const b = createState(55);
  levelTo(b, 6);
  for (let n = 0; n < 121; n++) step(b, []);
  assert.notEqual(hashState(b), hashState(a), "the picks are in the hash");
});
