// Provider router + story memory/prompt acceptance (S5-T3/T4/T5):
// fake fetch only -- no real keys, no network. Covers per-provider
// request shapes, tolerant parsing, malformed -> dropped event +
// fallback, slow provider never blocking sim steps, the 2/day cap
// counted in provider calls, no-key full play on the fallback
// table, config storage outside the save, prompt/memory caps,
// and the say command with and without AI.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_CONFIG, cleanConfig, directorReady, loadConfig, saveConfig,
} from "../../src/director/config.ts";
import type { DirectorConfig } from "../../src/director/config.ts";
import { createDirectorController } from "../../src/director/controller.ts";
import { MEMORY_MAX_CHARS, buildStoryMemory } from "../../src/director/memory.ts";
import { PROMPT_MAX_CHARS, buildDirectorPrompt, buildSayPrompt } from "../../src/director/prompt.ts";
import {
  buildProviderRequest, createProviderDirector, extractProviderText,
} from "../../src/director/providers.ts";
import type { FetchLike } from "../../src/director/providers.ts";
import { buildSummary } from "../../src/director/summary.ts";
import { extractJson } from "../../src/director/validate.ts";
import { createMemoryStorage } from "../../src/platform/memory-storage.ts";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import type { Command } from "../../src/sim/commands.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import type { SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { journalModel } from "../../src/ui/model.ts";

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

interface Captured { url: string; headers: Record<string, string>; body: Record<string, unknown> }

function fakeFetch(reply: unknown, captured: Captured[] = [], status = 200): FetchLike {
  return (url, init) => {
    captured.push({
      url, headers: init.headers,
      body: JSON.parse(init.body) as Record<string, unknown>,
    });
    return Promise.resolve({
      ok: status >= 200 && status < 300, status,
      json: () => Promise.resolve(reply),
    });
  };
}

const cfg = (patch: Partial<DirectorConfig>): DirectorConfig =>
  cleanConfig({ enabled: true, key: "test-key", ...patch });

const batchText = JSON.stringify({
  narration: "A held breath of a morning.",
  beats: [{ kind: "dream", trigger: { kind: "now" }, params: { intensity: "faint" },
    narration: "Salt and distant bells." }],
});

const replies: Record<string, unknown> = {
  anthropic: { content: [{ type: "text", text: batchText }] },
  openai: { choices: [{ message: { content: batchText } }] },
  gemini: { candidates: [{ content: { parts: [{ text: batchText }] } }] },
  local: { choices: [{ message: { content: batchText } }] },
};

function harness(seed = 42): {
  state: SimState; queue: Command[]; run(steps?: number): SimEvent[];
} {
  const state = createState(seed);
  // Director tests are not survival tests: keep the hero fed
  // so two idle days do not end the tale (S6-T1 part B).
  const heroActor = state.actors[0];
  if (heroActor) {
    heroActor.needs.hunger = 100; heroActor.needs.thirst = 100;
    heroActor.needs.warmth = 100; heroActor.needs.energy = 100;
    heroActor.needs.maxHp = 10000; heroActor.needs.hp = 10000;
  }
  const queue: Command[] = [];
  return {
    state, queue,
    run(steps = 1) {
      const out: SimEvent[] = [];
      for (let i = 0; i < steps; i++) out.push(...step(state, queue.splice(0)));
      return out;
    },
  };
}

test("request shapes per provider (fake fetch captures URL/headers/body)", async () => {
  const summary = buildSummary(createState(42), { reason: "dawn" });
  const prompt = buildDirectorPrompt(summary);
  for (const provider of ["anthropic", "openai", "gemini", "local"] as const) {
    const config = cfg({ provider, model: provider === "local" ? "llama3.1" : "" });
    const captured: Captured[] = [];
    const director = createProviderDirector(config, { fetch: fakeFetch(replies[provider], captured) });
    const batch = await director.plan(summary);
    assert.equal(batch.narration, "A held breath of a morning.", provider);
    assert.equal(captured.length, 1, provider);
    const [call] = captured as [Captured];
    assert.ok(!call.url.includes("test-key"), `${provider}: key must not ride in the URL`);
    const bodyText = JSON.stringify(call.body);
    assert.ok(bodyText.includes("BeatBatch") || bodyText.includes("beats"), provider);
    assert.ok(!bodyText.includes("test-key"), `${provider}: key must not ride in the body`);
    if (provider === "anthropic") {
      assert.equal(call.url, "https://api.anthropic.com/v1/messages");
      assert.equal(call.headers["x-api-key"], "test-key");
      assert.equal(call.headers["anthropic-version"], "2023-06-01");
      assert.equal(call.headers["anthropic-dangerous-direct-browser-access"], "true");
      assert.equal(typeof call.body.system, "string");
      assert.equal(call.body.max_tokens, 900);
    } else if (provider === "openai") {
      assert.equal(call.url, "https://api.openai.com/v1/chat/completions");
      assert.equal(call.headers.authorization, "Bearer test-key");
      assert.deepEqual(call.body.response_format, { type: "json_object" });
    } else if (provider === "gemini") {
      assert.match(call.url, /generativelanguage\.googleapis\.com\/v1beta\/models\/.+:generateContent$/);
      assert.equal(call.headers["x-goog-api-key"], "test-key");
      assert.ok(call.body.systemInstruction);
      assert.deepEqual(call.body.generationConfig, { responseMimeType: "application/json" });
    } else {
      assert.equal(call.url, "http://localhost:11434/v1/chat/completions");
      assert.equal(call.headers.authorization, "Bearer test-key");
      assert.equal(call.body.model, "llama3.1");
      assert.equal(call.body.response_format, undefined);
    }
  }
  // Local without a key sends no authorization; custom base URL honoured.
  const local = buildProviderRequest(
    cfg({ provider: "local", model: "m", key: "", baseUrl: "http://192.168.1.5:1234/v1/" }),
    prompt,
  );
  assert.equal(local.url, "http://192.168.1.5:1234/v1/chat/completions");
  assert.equal(local.headers.authorization, undefined);
  // Gemma folds the system text into the turn (old router shape).
  const gemma = buildProviderRequest(cfg({ provider: "gemini", model: "gemma-4-31b-it" }), prompt);
  assert.equal(gemma.body.systemInstruction, undefined);
  assert.match(JSON.stringify(gemma.body), /story director/);
});

test("reply text extraction tolerates odd shapes", () => {
  assert.equal(extractProviderText("anthropic", replies.anthropic), batchText);
  assert.equal(extractProviderText("gemini", replies.gemini), batchText);
  assert.equal(extractProviderText("openai", { choices: [] }), "");
  assert.equal(extractProviderText("local", null), "");
  assert.equal(extractProviderText("anthropic", { content: "nope" }), "");
});

test("tolerant JSON: fences and prose stripped, garbage is null", () => {
  assert.deepEqual(extractJson("```json\n{\"a\":1}\n```"), { a: 1 });
  assert.deepEqual(extractJson("Sure! {\"a\":2} hope that helps"), { a: 2 });
  assert.equal(extractJson("no json here"), null);
  assert.equal(extractJson("{broken"), null);
});

test("config: cleaning, readiness, storage round-trip, never in the save", async () => {
  assert.equal(directorReady(DEFAULT_CONFIG), false, "off by default");
  assert.equal(directorReady(cfg({ provider: "openai", key: "" })), false, "cloud needs a key");
  assert.equal(directorReady(cfg({ provider: "local", model: "", key: "" })), false);
  assert.equal(directorReady(cfg({ provider: "local", model: "llama3.1", key: "" })), true);
  assert.equal(cleanConfig({ provider: "nope" }).provider, "anthropic");
  assert.equal(cleanConfig({ provider: "openai", model: " " }).model, "gpt-5.4-mini");
  assert.equal(cleanConfig({ baseUrl: "javascript:alert(1)" }).baseUrl,
    "http://localhost:11434/v1");
  const storage = createMemoryStorage();
  const saved = await saveConfig(storage, cfg({ provider: "gemini", key: "sekrit" }));
  assert.deepEqual(await loadConfig(storage), saved);
  assert.ok(!serializeSave(createState(42)).includes("sekrit"), "key stays out of saves");
});

test("prompt and memory caps hold however big the inputs", () => {
  const state = createState(42);
  for (let i = 0; i < 80; i++) {
    state.director.journal.push({
      step: i, day: 1 + Math.floor(i / 4), source: i % 5 ? "fallback" : "say",
      text: `Entry ${i} ${"x".repeat(200)}`,
    });
  }
  const memory = buildStoryMemory(state);
  assert.ok(memory.line.length <= MEMORY_MAX_CHARS, `memory ${memory.line.length}`);
  assert.ok(memory.recent.length <= 6 && memory.decisions.length <= 4);
  assert.match(memory.line, /Earlier \(Days/);
  const summary = buildSummary(state, {
    reason: "dawn", recentEvents: Array.from({ length: 20 }, () => "y".repeat(300)),
  });
  const prompt = buildDirectorPrompt(summary);
  assert.ok(prompt.system.length + prompt.user.length <= PROMPT_MAX_CHARS,
    `prompt ${prompt.system.length + prompt.user.length}`);
  assert.match(prompt.system, /ONLY JSON/);
  assert.match(prompt.user, /STORY SO FAR/);
  const say = buildSayPrompt(summary, "z".repeat(500));
  assert.ok(say.system.length + say.user.length <= PROMPT_MAX_CHARS);
  // Journal sheet model heads with the memory line.
  assert.match(journalModel(state, [])[0] ?? "", /^Memory: /);
});

test("story memory keeps recent beats and say-lines, condenses older days", () => {
  const state = createState(42);
  const entry = (day: number, source: string, text: string) =>
    state.director.journal.push({ step: day * 100, day, source, text });
  entry(1, "fallback", "Woke on the shore.");
  entry(1, "say", "I will build a signal fire.");
  entry(2, "fallback", "Rain all day.");
  entry(3, "say", "The raft can wait until the hut stands.");
  for (let day = 4; day <= 9; day++) entry(day, "fallback", `Day ${day} passed.`);
  const memory = buildStoryMemory(state);
  // Say-lines (the player's decisions) stay verbatim, oldest first.
  assert.deepEqual(memory.decisions, [
    "I will build a signal fire.",
    "The raft can wait until the hut stands.",
  ]);
  // Only the last six entries are recent; older days condense.
  assert.equal(memory.recent.length, 6);
  assert.match(memory.recent[0] ?? "", /^Day 4: /);
  assert.match(memory.line, /Earlier \(Days 1–3\):/);
  assert.match(memory.line, /The castaway said: I will build a signal fire\./);
  // Memory is derived from the journal alone: same journal, same
  // memory, and a save round-trip keeps it identical.
  const reloaded = parseSave(serializeSave(state));
  assert.ok(reloaded.ok);
  if (reloaded.ok) assert.deepEqual(buildStoryMemory(reloaded.state), memory);
});

test("no key, no network: two full days play on the fallback table", async () => {
  const h = harness();
  const controller = createDirectorController({
    director: null,
    enqueue: (command) => h.queue.push(command), getState: () => h.state,
  });
  for (let day = 0; day < 2; day++) {
    controller.tick([]);
    await flush();
    h.run(10);
    controller.tick([{ type: "actorDied", actor: 99, cause: "hunger" }]);
    await flush();
    h.run(STEPS_PER_DAY);
  }
  assert.ok(h.state.director.journal.length >= 4, "dawn + event narration both days");
  assert.equal(h.state.step, 2 * (STEPS_PER_DAY + 10));
});

test("cap enforced in provider calls: 2/day, later big events fall back", async () => {
  const h = harness();
  const captured: Captured[] = [];
  const director = createProviderDirector(cfg({ provider: "openai" }),
    { fetch: fakeFetch(replies.openai, captured) });
  const controller = createDirectorController({
    director, enqueue: (command) => h.queue.push(command), getState: () => h.state,
  });
  const death: SimEvent = { type: "actorDied", actor: 99, cause: "hunger" };
  controller.tick([]); await flush(); h.run(2);
  controller.tick([death]); await flush(); h.run(2);
  controller.tick([death]); await flush(); h.run(2);
  controller.tick([]); await flush(); h.run(2);
  assert.equal(captured.length, 2, "dawn + reserve only");
  h.state.step += STEPS_PER_DAY;
  controller.tick([]); await flush(); h.run(2);
  assert.equal(captured.length, 3, "new day, new dawn call");
});

test("slow fake provider never blocks sim steps; batch lands when ready", async () => {
  const h = harness();
  let release: (value: { ok: boolean; status: number; json(): Promise<unknown> }) => void =
    () => undefined;
  const slowFetch: FetchLike = () => new Promise((resolve) => { release = resolve; });
  const director = createProviderDirector(cfg({ provider: "anthropic" }), { fetch: slowFetch });
  const controller = createDirectorController({
    director, enqueue: (command) => h.queue.push(command), getState: () => h.state,
  });
  controller.tick([]);
  const before = h.state.step;
  h.run(300);
  assert.equal(h.state.step, before + 300, "sim kept stepping");
  assert.equal(controller.pending, true);
  release({ ok: true, status: 200, json: () => Promise.resolve(replies.anthropic) });
  await flush();
  h.run(2);
  assert.ok(h.state.director.journal.some((e) => e.text === "A held breath of a morning."));
});

test("malformed provider text drops with an event and falls back; HTTP error too", async () => {
  for (const fetchFn of [
    fakeFetch({ choices: [{ message: { content: "the sea says no json" } }] }),
    fakeFetch({ error: "nope" }, [], 500),
  ]) {
    const h = harness();
    const director = createProviderDirector(cfg({ provider: "openai" }), { fetch: fetchFn });
    const controller = createDirectorController({
      director, enqueue: (command) => h.queue.push(command), getState: () => h.state,
    });
    controller.tick([]);
    await flush();
    const events = h.run(2);
    assert.ok(h.state.director.journal.length >= 1, "fallback narration landed");
    assert.ok(h.state.director.beats.length >= 1, "fallback beats pending");
    if (events.some((e) => e.type === "beatDropped")) {
      // Unparseable text: the malformed batch drops announced.
      assert.ok(events.some((e) => e.type === "beatDropped"));
    }
  }
  // Explicitly: unparseable text announces the drop.
  const h = harness();
  const director = createProviderDirector(cfg({ provider: "openai" }), {
    fetch: fakeFetch({ choices: [{ message: { content: "prose only" } }] }),
  });
  createDirectorController({
    director, enqueue: (command) => h.queue.push(command), getState: () => h.state,
  }).tick([]);
  await flush();
  assert.ok(h.run(2).some((e) => e.type === "beatDropped"));
});

test("say: AI narration beat with a provider, local echo without", async () => {
  const h = harness();
  const director = createProviderDirector(cfg({ provider: "openai" }), {
    fetch: fakeFetch({ choices: [{ message: { content: '{"narration":"The tide answers, briefly."}' } }] }),
  });
  const controller = createDirectorController({
    director, enqueue: (command) => h.queue.push(command), getState: () => h.state,
  });
  controller.say("please, a sign");
  h.run(1); // echo lands at once, AI still thinking
  assert.ok(h.state.director.journal.some((e) => e.text === "You: please, a sign"));
  await flush();
  h.run(2);
  assert.ok(h.state.director.journal.some((e) => e.text === "The tide answers, briefly."));
  // Say spent no dawn/event slot.
  assert.equal(h.state.director.dawnCalls + h.state.director.eventCalls, 0);

  const h2 = harness();
  createDirectorController({
    director: null, enqueue: (command) => h2.queue.push(command), getState: () => h2.state,
  }).say("hello island");
  await flush();
  h2.run(2);
  assert.deepEqual(h2.state.director.journal.map((e) => e.text), ["You: hello island"]);
});
