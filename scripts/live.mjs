// Live-key check: one real opening turn and one real command per provider, through the same router and prompt the game uses.
// Run by hand with your own keys (never stored or printed):
//   ANTHROPIC_API_KEY=... OPENAI_API_KEY=... GEMINI_API_KEY=... node scripts/live.mjs
// Optional: LOCAL_URL=http://localhost:11434/v1 to check a local server. Providers without a key are skipped.
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const Router = require("../engine/router.js"), Turn = require("../engine/turn.js");
const PROVIDERS = [["anthropic", "ANTHROPIC_API_KEY"], ["openai", "OPENAI_API_KEY"], ["gemini", "GEMINI_API_KEY"], ["local", "LOCAL_URL"]];

// Returns [{ prov, ok, detail }] for every provider that has a key (or address) in `env`.
export async function check(env, fetch) {
  const out = [];
  for (const [prov, name] of PROVIDERS) {
    if (!env[name]) continue;
    const local = prov === "local", R = Router.create({ fetch }), S = Turn.fresh(1);
    try {
      const sys = Turn.system(S.world, S.mem), h = [];
      for (const text of ["[OPENING] I wake up on the shore.", "find something to eat before dark"]) {
        const user = Turn.userMessage(S.g, S.world, text, false);
        const a = Turn.readReply(await R.route(prov, sys, [...h, { role: "user", content: user }], "auto", local ? "" : env[name], local ? env[name] : undefined), S.world);
        if (!a.plan.narration) throw new Error("no narration in the reply");
        if (h.length && !a.plan.steps.length) throw new Error("no steps planned for a command");
        h.push({ role: "user", content: user }, { role: "assistant", content: a.plan.narration });
      }
      out.push({ prov, ok: true, detail: "via " + R.via });
    } catch (e) { out.push({ prov, ok: false, detail: e.message }); }
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const out = await check(process.env);
  if (!out.length) console.log("Set at least one of: " + PROVIDERS.map(p => p[1]).join(", "));
  for (const r of out) console.log((r.ok ? "ok   " : "FAIL ") + r.prov + ": " + r.detail);
  process.exit(out.length && out.every(r => r.ok) ? 0 : 1);
}
