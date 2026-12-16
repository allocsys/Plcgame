// The live-key script against mock providers, so it is known to work before real keys are used.
import test from "node:test";
import assert from "node:assert/strict";
import { check } from "../../../scripts/live.mjs";

const reply = JSON.stringify({ narration: "Waves.", route: [], steps: [{ act: "forage" }], choices: [] });
const res = (status, body) => ({ ok: status < 300, status, headers: { get: () => null }, json: async () => body });
const mock = async url => {
  if (/models(\?|$)/.test(url)) return res(200, {});
  if (url.includes("anthropic")) return res(200, { content: [{ text: reply }] });
  if (url.includes("openai")) return res(200, { choices: [{ message: { content: reply } }] });
  if (url.includes("googleapis")) return res(200, { candidates: [{ content: { parts: [{ text: reply }] } }] });
  return res(404, {});
};

test("every provider with a key passes against a mock", async () => {
  const out = await check({ ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "o", GEMINI_API_KEY: "g" }, mock);
  assert.deepEqual(out.map(r => [r.prov, r.ok]), [["anthropic", true], ["openai", true], ["gemini", true]]);
});

test("a rejected key is reported, and providers without a key are skipped", async () => {
  const out = await check({ OPENAI_API_KEY: "bad" }, async () => res(401, {}));
  assert.equal(out.length, 1);
  assert.equal(out[0].ok, false);
  assert.match(out[0].detail, /Invalid OpenAI/);
});
