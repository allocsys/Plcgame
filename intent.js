// Local intent parser: plain commands ("fish", "chop wood then light a fire") become a plan without an AI call.
// Strict on purpose: every part of the command must match in full. Anything else (questions, dialogue, names,
// unknown words) returns null and goes to the AI. Loaded by index.html (global `Intent`) and by the tests.
(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const Sv = node ? require("./survival.js") : globalThis.Survival;

  const PLACES = {
    water: "water", lake: "water", shore: "water", river: "water", pond: "water", forest: "forest", woods: "forest", trees: "forest",
    rocks: "rocks", sand: "sand", beach: "sand", grass: "grass", fire: "fire", campfire: "fire", shelter: "shelter", camp: "shelter"
  };
  const some = "(?: a| an| the| my| some| more)?";
  // First match wins. Each pattern must cover the whole clause.
  const ACTS = [
    ["signal", `(?:light|make|build|start)${some} signal(?: fire)?|signal(?: for (?:help|rescue))?`],
    ["fire", `(?:light|make|build|start)${some} (?:camp ?)?fire|(?:camp ?)?fire`],
    ["shelter", `(?:build|make|put up)${some} shelter|build|shelter`],
    ["sleep", `(?:go to )?(?:sleep|rest)(?: (?:a while|a bit|for the night))?|take a (?:nap|rest)`],
    ["wait", `wait(?: a (?:while|bit|moment))?`],
    ["fish", `(?:go )?(?:fish|fishing|catch${some} fish)(?: (?:in|at) the (?:water|lake|river))?`],
    ["drink", `(?:go )?(?:drink|get a drink)(?:${some} water)?(?: (?:from|at) the (?:water|lake|river))?`],
    ["cook", `cook(?:${some} (?:food|fish|meat))?`],
    ["eat", `eat(?:${some} (?:food|something|fish|meat|berries))?`],
    ["chop", `(?:go )?(?:chop|(?:chop|cut|gather|collect|get|find)(?: down)?${some} (?:wood|firewood|trees?))`],
    ["forage", `(?:go )?(?:forage|foraging|gather|(?:forage|look|search) for${some} (?:food|berries)|(?:gather|pick|collect|find|get)${some} (?:food|berries))`],
    ["hunt", `(?:go )?(?:hunt|hunting)(?:(?: for)?${some}(?: small)? (?:game|food|meat))?`],
    ["treat", `treat(?: (?:myself|(?:my |the )?(?:wound|injury|illness)))?|use${some} herbs?`]
  ].map(([act, p]) => [act, new RegExp("^(?:" + p + ")$")]);
  const GOTO = new RegExp("^(?:go|head|walk|return)(?: back)?(?: to)?(?: the| my| a)? (" + Object.keys(PLACES).join("|") + ")$");
  const LEAD = /^(?:(?:ok|okay|please|now|lets|let's|i'll|i will|i want to|i wanna|i'd like to|i|try to|go and) )+/;

  function step(clause) {
    const c = clause.replace(LEAD, "").replace(/(?: (?:please|now))+$/, "");
    const hit = ACTS.find(([, re]) => re.test(c));
    if (hit) return { act: hit[0] };
    const m = c.match(GOTO);
    return m ? { act: "goto", to: PLACES[m[1]] } : null;
  }

  // Returns { narration: "", route: [], steps } or null when the command is not plain.
  function parse(text) {
    const t = String(text || "").toLowerCase().replace(/\u2019/g, "'").replace(/\s+/g, " ").trim();
    if (!t || t.length > 120 || /[?"\[\]:]/.test(t)) return null;
    const clauses = t.split(/[,;.!]|\band\b|\bthen\b/).map(c => c.trim()).filter(Boolean);
    if (!clauses.length || clauses.length > Sv.MAX_STEPS) return null;
    const steps = clauses.map(step);
    return steps.includes(null) ? null : { narration: "", route: [], steps };
  }

  const api = { parse };
  if (node) module.exports = api; else globalThis.Intent = api;
})();
