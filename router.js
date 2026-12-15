// Provider-agnostic AI router.
// Loaded by index.html (global `Router`) and by the tests (CommonJS).
// A provider is plain data plus a few small functions; the router owns model
// ordering, rotation, cooldowns, model discovery and error handling for all of them.
(function () {
  "use strict";
  const DAY = 864e5, TTL = 216e5;

  const fmtWait = s => s > 5400 ? Math.round(s / 3600) + " h" : s > 90 ? Math.round(s / 60) + " min" : s + " s";
  const pacificMidnightMs = () => {
    const p = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles" })), n = new Date(p);
    n.setHours(24, 0, 0, 0);
    return n - p;
  };
  // Default cooldown rules shared by every provider. `gone` = the body says the model is unavailable.
  const generic = (r, gone) =>
    r.status == 429 ? { ms: ((+r.headers?.get?.("retry-after") || 60) + 1) * 1e3, why: "rate limit" }
    : gone || r.status == 404 || r.status == 403 ? { ms: DAY, why: "unavailable" }
    : r.status >= 500 ? { ms: 3e4, why: "overloaded" }
    : { ms: 6e4, why: "error" };

  // A local OpenAI-compatible server (Ollama, LM Studio, llama.cpp). Only http(s) addresses; anything else falls back to Ollama's.
  const LOCAL_URL = "http://localhost:11434/v1";
  const localBase = v => { const s = String(v || "").trim().replace(/\/+$/, ""); return /^https?:\/\/[^\s?#]+$/i.test(s) ? s : LOCAL_URL; };
  const localHeaders = key => ({ "content-type": "application/json", ...(key ? { authorization: "Bearer " + key } : {}) });

  // ---- Providers ----
  // listUrl+headers+parseList+seed         : where candidate models come from (seed = fallback)
  // tier(id) (+ver, rotateTop)             : cheapest tier first; newest first inside a tier
  // req / text / err                       : build the request, read the reply, classify failures
  //   err returns {fatal:message} to stop, or {ms,why} to cool the model down and try the next.
  const GEM_TIERS = [["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"], ["gemini-3.8-flash", "gemini-3.6-flash"], ["gemma-4-31b-it", "gemma-4-26b-a4b-it"]];
  const OAI_BAD = /audio|realtime|image|tts|transcribe|embed|moderation|search|codex|research|instruct|-pro|sora|whisper|computer|robotics|live|\d{4}-\d{2}-\d{2}/i;
  const antHeaders = key => ({ "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" });
  const oaiHeaders = key => ({ "content-type": "application/json", authorization: "Bearer " + key });

  const PROVIDERS = {
    local: {
      label: "Local", prefix: "loc:", max: 3, local: true, timeoutMs: 18e4,
      listUrl: base => base + "/models", headers: localHeaders, invalid: "The local server rejected the key",
      seed: [],
      parseList: j => (j.data || []).map(x => String(x.id || "")).filter(id => id && !/embed/i.test(id)),
      tier: () => 0,
      req: (m, sys, msgs, key, base) => ({ url: base + "/chat/completions", headers: localHeaders(key), body: { model: m, max_tokens: 900, messages: [{ role: "system", content: sys }, ...msgs] } }),
      text: j => j.choices?.[0]?.message?.content || "",
      // Short cooldowns: a local server is usually fixed within seconds (start it, pull the model).
      err: (r, j) => r.status == 401 ? { fatal: "The local server rejected the key" } : { ms: 5e3, why: String(j?.error?.message || j?.error || "HTTP " + r.status).slice(0, 80) },
    },
    gemini: {
      label: "Gemini", prefix: "gem:", max: 8,
      listUrl: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",
      headers: key => ({ "x-goog-api-key": key }),
      invalid: "Invalid Gemini API key",
      seed: GEM_TIERS.flat(),
      // Stable text models only, and the two newest of each tier so rotation never drifts to old ones.
      parseList(j) {
        const ids = (j.models || []).filter(x => (x.supportedGenerationMethods || []).includes("generateContent"))
          .map(x => String(x.name || "").replace(/^models\//, ""))
          .filter(id => /^gemini-\d+(\.\d+)?-flash(-lite)?$|^gemma-\d+-.*-it$/.test(id));
        return [0, 1, 2].flatMap(t => ids.filter(id => this.tier(id) == t).sort((a, b) => this.ver(b) - this.ver(a)).slice(0, 2));
      },
      tier: id => /flash-lite/.test(id) ? 0 : /flash/.test(id) ? 1 : 2,
      ver: id => parseFloat((id.match(/\d+(?:\.\d+)?/) || [0])[0]),
      req(m, sys, msgs, key) {
        const body = { contents: msgs.map(x => ({ role: x.role == "user" ? "user" : "model", parts: [{ text: x.content }] })) };
        if (m.startsWith("gemma")) body.contents[0].parts[0].text = sys + "\n\n" + body.contents[0].parts[0].text;
        else { body.systemInstruction = { parts: [{ text: sys }] }; body.generationConfig = { responseMimeType: "application/json" }; }
        return { url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(key)}`, headers: { "content-type": "application/json" }, body };
      },
      text: j => (j.candidates?.[0]?.content?.parts || []).map(p => p.text || "").join(""),
      err(r, j) {
        const msg = j?.error?.message || "", q = JSON.stringify(j?.error?.details || []);
        if (r.status == 401 || /API key not valid|API_KEY_INVALID/i.test(msg + q)) return { fatal: msg || "Invalid API key" };
        if (r.status == 429) {
          if (/limit: 0/i.test(msg)) return { ms: DAY, why: "no free quota" };
          if (/PerDay/i.test(q + msg)) return { ms: pacificMidnightMs(), why: "daily quota" };
          const d = q.match(/"retryDelay":"(\d+(?:\.\d+)?)s"/);
          return { ms: (d ? Math.ceil(+d[1]) : 60) * 1e3 + 1e3, why: "rate limit" };
        }
        return generic(r, /no longer available|not found|deprecated/i.test(msg));
      },
    },
    openai: {
      label: "OpenAI", prefix: "oai:", max: 6,
      listUrl: "https://api.openai.com/v1/models", headers: oaiHeaders, invalid: "Invalid OpenAI API key",
      seed: ["gpt-5.4-mini", "gpt-4.1-mini", "gpt-4o-mini"],
      parseList: j => (j.data || []).map(x => x.id).filter(id => /^gpt-/.test(id) && !OAI_BAD.test(id) && /luna|nano|mini|terra/.test(id)),
      tier: id => /luna|nano/.test(id) ? 0 : /mini|terra/.test(id) ? 1 : 2,
      ver: id => parseFloat((id.match(/\d+(?:\.\d+)?/) || [0])[0]),
      req: (m, sys, msgs, key) => ({ url: "https://api.openai.com/v1/chat/completions", headers: oaiHeaders(key), body: { model: m, response_format: { type: "json_object" }, messages: [{ role: "system", content: sys }, ...msgs] } }),
      text: j => j.choices?.[0]?.message?.content || "",
      err(r, j) {
        const e = j?.error || {}, code = e.code || e.type || "", msg = e.message || "";
        if (r.status == 401) return { fatal: "Invalid OpenAI API key" };
        if (code == "insufficient_quota" || /exceeded your current quota|billing/i.test(msg)) return { fatal: "Your OpenAI account has no credit or quota left. Add credit in your OpenAI billing settings, then try again." };
        return generic(r, code == "model_not_found" || /does not exist|deprecated|no longer/i.test(msg));
      },
    },
    anthropic: {
      label: "Claude", prefix: "ant:", max: 6, rotateTop: true,
      listUrl: "https://api.anthropic.com/v1/models?limit=100", headers: antHeaders, invalid: "Invalid Anthropic API key",
      seed: ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"],
      parseList: j => (j.data || []).map(x => x.id).filter(id => /haiku|sonnet|opus/.test(id)),
      tier: id => /haiku/.test(id) ? 0 : /sonnet/.test(id) ? 1 : 2,
      ver: id => { const m = id.match(/(\d+)(?:-(\d{1,2})(?!\d))?/); return m ? parseFloat(m[1] + "." + (m[2] || 0)) : 0; },
      req: (m, sys, msgs, key) => ({ url: "https://api.anthropic.com/v1/messages", headers: antHeaders(key), body: { model: m, max_tokens: 900, system: sys, messages: msgs } }),
      text: j => (j.content || []).map(b => b.text || "").join(""),
      err(r, j) {
        const msg = j?.error?.message || "";
        if (r.status == 401) return { fatal: "Invalid Anthropic API key" };
        if (/credit balance|billing/i.test(msg)) return { fatal: "Your Anthropic account has no credit left. Add credit in the Anthropic Console billing page, then try again." };
        return generic(r, /model/i.test(msg) && /not found|deprecated|retired|not available/i.test(msg));
      },
    },
  };

  // Cheapest tier first. Inside a tier: newest first (if the provider has `ver`),
  // then rotate by `rot` so calls spread over models (only among the newest version when `rotateTop`).
  function orderModels(all, p, rot) {
    const out = [];
    [...new Set(all.map(p.tier))].sort((a, b) => a - b).forEach(t => {
      let g = all.filter(m => p.tier(m) == t);
      if (p.ver) g = g.slice().sort((a, b) => p.ver(b) - p.ver(a));
      const n = p.rotateTop && p.ver ? g.filter(m => p.ver(m) == p.ver(g[0])).length : g.length, k = rot % n;
      out.push(...g.slice(k, n), ...g.slice(0, k), ...g.slice(n));
    });
    return out;
  }

  function create(opts = {}) {
    const f = opts.fetch || ((...a) => globalThis.fetch(...a));
    const timeoutMs = opts.timeoutMs ?? 3e4;
    // fetch + read the JSON body under one deadline. A hang rejects with {timeout:true} instead of leaving the caller waiting forever.
    async function req(url, init, ms = timeoutMs) {
      const ctl = new AbortController(), id = setTimeout(() => ctl.abort(), ms);
      try {
        const r = await f(url, { ...init, signal: ctl.signal });
        const j = await r.json().catch(() => ({}));
        if (ctl.signal.aborted) throw new Error("aborted");
        return [r, j];
      } catch (e) {
        if (ctl.signal.aborted) throw Object.assign(new Error("Request timed out after " + Math.round(ms / 1e3) + " s"), { timeout: true });
        throw e;
      } finally { clearTimeout(id); }
    }
    const store = opts.store || { getItem: () => null, setItem() {}, removeItem() {} };
    const now = opts.now || Date.now;
    const read = (k, d) => { try { return JSON.parse(store.getItem(k)) ?? d; } catch { return d; } };
    const write = (k, v) => { try { store.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } };
    let health = Object.fromEntries(Object.entries(read("pclHealth", {})).filter(([k, v]) => /^(gem|oai|ant|loc):/.test(k) && v && v.until > now()));
    let rot = 0, via = "";
    const cool = (k, ms, why) => { health[k] = { until: now() + ms, why }; write("pclHealth", health); };

    async function models(p, id, key, base) {
      const c = read("pclModels", {})[id], tag = base + key.slice(-6);
      if (c && c.k == tag && now() - c.t < TTL) return c.m;
      try {
        const [r, j] = await req(p.local ? p.listUrl(base) : p.listUrl, { headers: p.headers(key) });
        if (r.status == 401) { const e = new Error(p.invalid); e.fatal = true; throw e; }
        const m = p.parseList(j);
        if (m.length) { const all = read("pclModels", {}); all[id] = { k: tag, t: now(), m }; write("pclModels", all); return m; }
      } catch (e) { if (e.fatal) throw e; }
      return p.seed;
    }

    async function route(id, sys, msgs, custom, key = "", url) {
      const p = PROVIDERS[id];
      if (!p) throw new Error("Unknown provider: " + id);
      const order = [], base = p.local ? localBase(url) : "", ms = p.timeoutMs && opts.timeoutMs == null ? p.timeoutMs : timeoutMs;
      if (custom && custom != "auto") order.push(custom);
      order.push(...orderModels(await models(p, id, key, base), p, rot));
      rot++;
      const list = [...new Set(order)].slice(0, p.max), tried = [];
      if (!list.length) throw new Error("No models found at " + base + ". Start the server, pull a model, and allow this page (CORS).");
      let timeouts = 0;
      for (const m of list) {
        const hk = p.prefix + m, h = health[hk];
        if (h && h.until > now()) { tried.push(m + " (" + h.why + ")"); continue; }
        const q = p.req(m, sys, msgs, key, base);
        let r, j;
        try {
          [r, j] = await req(q.url, { method: "POST", headers: q.headers, body: JSON.stringify(q.body) }, ms);
        } catch (e) {
          if (!e.timeout) throw new Error("Network error: " + e.message + (p.local ? ". Is the server running at " + base + " and does it allow this page (CORS)?" : ""));
          cool(hk, 3e4, "timeout"); tried.push(m + " (timeout)");
          if (++timeouts >= 2) throw new Error(p.label + " is not answering (" + tried.join(", ") + "). Check your connection and try again.");
          continue;
        }
        if (r.ok) {
          const t = p.text(j);
          if (t) { via = m; return t; }
          cool(hk, 6e4, "empty reply"); tried.push(m + " (empty reply)"); continue;
        }
        const c = p.err(r, j);
        if (c.fatal) throw new Error(c.fatal);
        cool(hk, c.ms, c.why); tried.push(m + " (" + c.why + ")");
      }
      const s = Math.max(1, Math.round((Math.min(...list.map(m => health[p.prefix + m]?.until || 1 / 0)) - now()) / 1e3));
      throw new Error("All " + p.label + " models are busy or unavailable: " + tried.join(", ") + ". Next try in about " + fmtWait(s));
    }

    function reset() {
      health = {};
      write("pclHealth", health);
      ["pclModels", "pclOai", "pclAnt"].forEach(k => { try { store.removeItem(k); } catch { /* ignore */ } });
    }

    return { route, reset, get via() { return via; } };
  }

  const api = { create, orderModels, localBase, LOCAL_URL, PROVIDERS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.Router = api;
})();
