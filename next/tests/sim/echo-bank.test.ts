// ECHOES-1: the voice banks a share of what each host learns, per domain,
// and the bank outlives the host.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BANK_CAP, BANK_SHARE, ECHO_LEVEL_AT, ECHO_MAX_LEVEL, bankGain, cleanEchoBank, echoLevel, startEchoBank,
} from "../../src/rules/echo-bank.ts";
import { cleanParasite, startParasite } from "../../src/rules/parasite.ts";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { updateEchoBank } from "../../src/sim/echo-bank.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";

function setup(): { state: SimState; host: ActorState } {
  const state = createState(7);
  state.step = STEPS_PER_OLD_TICK * 10; // on an hour mark
  const host = state.actors[0] as ActorState;
  host.skillXp = {};
  return { state, host };
}
const nextHour = (state: SimState): void => { state.step += STEPS_PER_OLD_TICK; };

test("rules: a share of new xp is banked, slowing to nothing at the cap", () => {
  assert.equal(bankGain(0, 100), 100 * BANK_SHARE);
  assert.ok(bankGain(75, 100) < bankGain(0, 100));
  assert.equal(bankGain(BANK_CAP, 100), 0);
  assert.equal(bankGain(0, 0), 0);
  assert.equal(bankGain(0, -5), 0);
  assert.equal(bankGain(Number.NaN, 5), 0);
  assert.ok(bankGain(BANK_CAP - 1, 1e6) <= 1, "never overshoots the cap");
});

test("rules: echo levels step up at the thresholds", () => {
  assert.equal(echoLevel(undefined), 0);
  assert.equal(echoLevel(0), 0);
  assert.equal(echoLevel((ECHO_LEVEL_AT[0] ?? 0) - 0.1), 0);
  assert.equal(echoLevel(ECHO_LEVEL_AT[0]), 1);
  assert.equal(echoLevel(ECHO_LEVEL_AT[2]), 3);
  assert.equal(echoLevel(BANK_CAP), ECHO_MAX_LEVEL);
  assert.equal(echoLevel(Number.NaN), 0);
});

test("rules: a save without a bank starts empty, junk drops, values are capped", () => {
  assert.deepEqual(cleanEchoBank(undefined), startEchoBank());
  assert.deepEqual(cleanEchoBank([1]), startEchoBank());
  const bank = cleanEchoBank({ skills: { fishing: 9999, bogus: 5, hunting: "x" }, seen: { fishing: 12 }, host: 3.7 });
  assert.deepEqual(bank.skills, { fishing: BANK_CAP });
  assert.deepEqual(bank.seen, { fishing: 12 });
  assert.equal(bank.host, 3);
  const saved = startParasite();
  saved.echo.skills.crafting = 40;
  assert.equal(cleanParasite(JSON.parse(JSON.stringify(saved))).echo.skills.crafting, 40);
  assert.deepEqual(cleanParasite({}).echo, startEchoBank());
});

test("bank: the first hour only starts counting, later hours bank a share", () => {
  const { state, host } = setup();
  host.skillXp = { fishing: 50 };
  updateEchoBank(state);
  assert.deepEqual(state.parasite.echo.skills, {}, "what he came with is not banked");
  assert.equal(state.parasite.echo.host, host.id);
  nextHour(state);
  host.skillXp.fishing = 150;
  updateEchoBank(state);
  assert.equal(state.parasite.echo.skills.fishing, 100 * BANK_SHARE);
  nextHour(state);
  updateEchoBank(state);
  assert.equal(state.parasite.echo.skills.fishing, 100 * BANK_SHARE, "no new xp, no new bank");
});

test("bank: only echo domains count, and it runs once an hour", () => {
  const { state, host } = setup();
  updateEchoBank(state);
  host.skillXp = { fighting: 200, cooking: 200, hunting: 20 };
  state.step += 1; // not an hour mark
  updateEchoBank(state);
  assert.deepEqual(state.parasite.echo.skills, {});
  nextHour(state);
  state.step -= 1;
  nextHour(state);
  assert.ok(state.step % STEPS_PER_OLD_TICK === 1);
  state.step -= 1;
  updateEchoBank(state);
  assert.deepEqual(Object.keys(state.parasite.echo.skills), ["hunting"]);
});

test("bank: it survives a change of host and never banks the new host's starting skills", () => {
  const { state, host } = setup();
  updateEchoBank(state);
  nextHour(state);
  host.skillXp = { building: 100 };
  updateEchoBank(state);
  const kept = state.parasite.echo.skills.building;
  assert.equal(kept, 100 * BANK_SHARE);
  // The next host: a different actor with skills of his own, lifted by an echo.
  const other = state.actors[1] ?? { ...host, id: host.id + 100 };
  const swapped = other as ActorState;
  swapped.id = host.id + 100;
  swapped.skillXp = { building: 80 };
  state.actors[0] = swapped;
  nextHour(state);
  updateEchoBank(state);
  assert.equal(state.parasite.echo.skills.building, kept, "starting xp is not banked");
  assert.equal(state.parasite.echo.host, swapped.id);
  nextHour(state);
  swapped.skillXp.building = 180;
  updateEchoBank(state);
  assert.ok((state.parasite.echo.skills.building ?? 0) > kept, "his own learning is banked on top");
});

test("bank: a dead host or an adrift voice banks nothing", () => {
  const { state, host } = setup();
  updateEchoBank(state);
  nextHour(state);
  host.skillXp = { crafting: 100 };
  host.dead = true;
  updateEchoBank(state);
  assert.deepEqual(state.parasite.echo.skills, {});
  host.dead = false;
  state.parasite.adrift = { sinceStep: state.step };
  updateEchoBank(state);
  assert.deepEqual(state.parasite.echo.skills, {});
});
