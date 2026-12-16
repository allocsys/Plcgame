import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const Router = createRequire(import.meta.url)("../engine/router.js");

const res = (status, body, headers = {}) => ({ ok: status >= 200 && status < 300, status, headers: { get: k => headers[k] ?? null }, json: async () => body });
const memStore = () => { const m = new Map(); return { m, getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
const msgs = [{ role: "user", content: "hi" }];

test("orderModels: cheapest tier first, rotate inside a tier", () => {
  const p = Router.PROVIDERS.openai, all = ["gpt-5.4", "gpt-5.4-mini", "gpt-4.1-mini", "gpt-5.4-nano"];
  assert.deepEqual(Router.orderModels(all, p, 0), ["gpt-5.4-nano", "gpt-5.4-mini", "gpt-4.1-mini", "gpt-5.4"]);
  assert.deepEqual(Router.orderModels(all, p, 1), ["gpt-5.4-nano", "gpt-4.1-mini", "gpt-5.4-mini", "gpt-5.4"]);
});

test("orderModels: Claude rotates only among the newest version of a tier", () => {
  const p = Router.PROVIDERS.anthropic, all = ["claude-opus-5-5", "claude-haiku-5-5", "claude-haiku-5-5-20261001", "claude-haiku-4-5", "claude-sonnet-5-5"];
  assert.deepEqual(Router.orderModels(all, p, 0), ["claude-haiku-5-5", "claude-haiku-5-5-20261001", "claude-haiku-4-5", "claude-sonnet-5-5", "claude-opus-5-5"]);
  assert.deepEqual(Router.orderModels(all, p, 1), ["claude-haiku-5-5-20261001", "claude-haiku-5-5", "claude-haiku-4-5", "claude-sonnet-5-5", "claude-opus-5-5"]);
});

test("gemini: daily quota cools a model and falls through to the next", async () => {
  const store = memStore(), calls = [];
  const f = async url => {
    const m = url.match(/models\/([^:]+):/)[1];
    calls.push(m);
    if (m == "gemini-3.5-flash-lite") return res(429, { error: { message: "quota", details: [{ violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel" }] }] } });
    return res(200, { candidates: [{ content: { parts: [{ text: '{"ok":1}' }] } }] });
  };
  const R = Router.create({ fetch: f, store });
  assert.equal(await R.route("gemini", "sys", msgs, "auto", "k"), '{"ok":1}');
  assert.deepEqual(calls, ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]);
  assert.equal(R.via, "gemini-3.1-flash-lite");
  assert.ok(JSON.parse(store.m.get("pclHealth"))["gem:gemini-3.5-flash-lite"], "cooldown persisted");
  calls.length = 0;
  await R.route("gemini", "sys", msgs, "auto", "k");
  assert.ok(!calls.includes("gemini-3.5-flash-lite"), "cooled model is skipped");
});

test("gemini: all models failing gives a clear error", async () => {
  const R = Router.create({ fetch: async () => res(500, {}), store: memStore() });
  await assert.rejects(R.route("gemini", "s", msgs, "auto", "k"), /All Gemini models are busy or unavailable.*overloaded.*Next try in about 30 s/);
});

test("gemini: invalid key is fatal", async () => {
  const R = Router.create({ fetch: async () => res(400, { error: { message: "API key not valid" } }), store: memStore() });
  await assert.rejects(R.route("gemini", "s", msgs, "auto", "bad"), /API key not valid/);
});

test("openai: out-of-credit is fatal and not retried", async () => {
  const calls = [];
  const f = async url => {
    calls.push(url);
    if (url.endsWith("/models")) return res(200, { data: [{ id: "gpt-5.4-mini" }, { id: "gpt-4.1-mini" }] });
    return res(429, { error: { code: "insufficient_quota", message: "You exceeded your current quota" } });
  };
  const R = Router.create({ fetch: f, store: memStore() });
  await assert.rejects(R.route("openai", "s", msgs, "auto", "sk-test123"), /no credit or quota left/);
  assert.equal(calls.filter(u => u.includes("chat/completions")).length, 1);
});

test("openai: model discovery is cached per key", async () => {
  const store = memStore();
  let listCalls = 0;
  const f = async url => url.endsWith("/models")
    ? (listCalls++, res(200, { data: [{ id: "gpt-5.4-mini" }] }))
    : res(200, { choices: [{ message: { content: "{}" } }] });
  const R = Router.create({ fetch: f, store });
  await R.route("openai", "s", msgs, "auto", "sk-abcdef");
  await R.route("openai", "s", msgs, "auto", "sk-abcdef");
  assert.equal(listCalls, 1);
  R.reset();
  await R.route("openai", "s", msgs, "auto", "sk-abcdef");
  assert.equal(listCalls, 2, "reset clears the model cache");
});

test("claude: discovers models, skips an unavailable one", async () => {
  const calls = [];
  const f = async (url, init) => {
    if (url.startsWith("https://api.anthropic.com/v1/models")) return res(200, { data: [{ id: "claude-haiku-5-5" }, { id: "claude-sonnet-5-5" }] });
    const m = JSON.parse(init.body).model;
    calls.push(m);
    return m == "claude-haiku-5-5" ? res(404, { error: { message: "model: claude-haiku-5-5" } }) : res(200, { content: [{ text: "ok" }] });
  };
  const R = Router.create({ fetch: f, store: memStore() });
  assert.equal(await R.route("anthropic", "s", msgs, "auto", "sk-ant-abcdef"), "ok");
  assert.deepEqual(calls, ["claude-haiku-5-5", "claude-sonnet-5-5"]);
  assert.equal(R.via, "claude-sonnet-5-5");
});

test("claude: invalid key on model discovery is fatal", async () => {
  const R = Router.create({ fetch: async () => res(401, {}), store: memStore() });
  await assert.rejects(R.route("anthropic", "s", msgs, "auto", "bad-key-1"), /Invalid Anthropic API key/);
});

test("a custom model is tried first", async () => {
  const calls = [];
  const f = async (url, init) => { calls.push(JSON.parse(init.body).model); return res(200, { content: [{ text: "ok" }] }); };
  const R = Router.create({ fetch: f, store: memStore() });
  await R.route("anthropic", "s", msgs, "claude-custom-1", "k").catch(() => {});
  assert.equal(calls[0], "claude-custom-1");
});

test("network errors and unknown providers surface clearly", async () => {
  const R = Router.create({ fetch: async () => { throw new Error("offline"); }, store: memStore() });
  await assert.rejects(R.route("gemini", "s", msgs, "auto", "k"), /Network error: offline/);
  await assert.rejects(R.route("nope", "s", msgs, "auto", "k"), /Unknown provider: nope/);
});

// A fetch that never answers but honours the abort signal, like the real one.
const hang = (url, init) => new Promise((_, rej) => init.signal.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" }))));

test("timeout: a hung model is cooled down and the next one answers", async () => {
  const calls = [];
  const f = (url, init) => {
    const m = url.match(/models\/([^:]+):/)[1];
    calls.push(m);
    return m == "gemini-3.5-flash-lite" ? hang(url, init) : Promise.resolve(res(200, { candidates: [{ content: { parts: [{ text: "ok" }] } }] }));
  };
  const store = memStore(), R = Router.create({ fetch: f, store, timeoutMs: 20 });
  assert.equal(await R.route("gemini", "s", msgs, "auto", "k"), "ok");
  assert.deepEqual(calls, ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]);
  assert.equal(JSON.parse(store.m.get("pclHealth"))["gem:gemini-3.5-flash-lite"].why, "timeout");
});

test("timeout: two hung requests in a row give a clear error instead of hanging", async () => {
  const R = Router.create({ fetch: hang, store: memStore(), timeoutMs: 20 });
  await assert.rejects(R.route("gemini", "s", msgs, "auto", "k"), /Gemini is not answering.*timeout/);
});

test("timeout: a hung model list falls back to the seed models", async () => {
  const calls = [];
  const f = (url, init) => {
    if (url.endsWith("/models")) return hang(url, init);
    calls.push(JSON.parse(init.body).model);
    return Promise.resolve(res(200, { choices: [{ message: { content: "ok" } }] }));
  };
  const R = Router.create({ fetch: f, store: memStore(), timeoutMs: 20 });
  assert.equal(await R.route("openai", "s", msgs, "auto", "sk-test123"), "ok");
  assert.ok(Router.PROVIDERS.openai.seed.includes(calls[0]));
});

test("gemini: discovers newest stable models per tier, key sent as a header", async () => {
  const calls = [];
  const model = (n, methods = ["generateContent"]) => ({ name: "models/" + n, supportedGenerationMethods: methods });
  const f = async (url, init) => {
    if (url.includes("/models?")) {
      assert.equal(init.headers["x-goog-api-key"], "key-abcdef");
      assert.ok(!url.includes("key-abcdef"));
      return res(200, { models: [model("gemini-2.0-flash-lite"), model("gemini-4.0-flash-lite"), model("gemini-3.5-flash-lite"), model("gemini-4.0-flash"),
        model("gemini-4.0-pro"), model("gemini-4.0-flash-image"), model("gemini-4.0-flash-preview-tts"), model("gemma-4-31b-it"), model("gemini-9-flash", ["embedContent"])] });
    }
    calls.push(url.match(/models\/([^:]+):/)[1]);
    return res(500, {});
  };
  const R = Router.create({ fetch: f, store: memStore() });
  await assert.rejects(R.route("gemini", "s", msgs, "auto", "key-abcdef"), /busy or unavailable/);
  assert.deepEqual(calls, ["gemini-4.0-flash-lite", "gemini-3.5-flash-lite", "gemini-4.0-flash", "gemma-4-31b-it"]);
});

test("gemini: an empty or failed model list falls back to the seed models", async () => {
  const calls = [];
  const f = async url => {
    if (url.includes("/models?")) return res(503, {});
    calls.push(url.match(/models\/([^:]+):/)[1]);
    return res(200, { candidates: [{ content: { parts: [{ text: "ok" }] } }] });
  };
  const R = Router.create({ fetch: f, store: memStore() });
  await R.route("gemini", "s", msgs, "auto", "k");
  assert.equal(calls[0], Router.PROVIDERS.gemini.seed[0]);
});

test("local: lists models from the given address and needs no key", async () => {
  const calls = [];
  const f = async (url, init) => {
    calls.push([url, init.headers.authorization]);
    return url.endsWith("/models") ? res(200, { data: [{ id: "nomic-embed" }, { id: "llama3" }] }) : res(200, { choices: [{ message: { content: "hi" } }] });
  };
  const R = Router.create({ fetch: f, store: memStore() });
  assert.equal(await R.route("local", "s", msgs, "auto", "", "http://pc:1234/v1/"), "hi");
  assert.deepEqual(calls.map(c => c[0]), ["http://pc:1234/v1/models", "http://pc:1234/v1/chat/completions"]);
  assert.equal(calls[1][1], undefined);
  assert.equal(R.via, "llama3");
});

test("local: a bad address falls back to Ollama, and no models gives a clear error", async () => {
  assert.equal(Router.localBase("javascript:alert(1)"), Router.LOCAL_URL);
  const R = Router.create({ fetch: async () => res(200, { data: [] }), store: memStore() });
  await assert.rejects(R.route("local", "s", msgs, "auto", "", ""), /No models found at http:\/\/localhost:11434\/v1/);
});
