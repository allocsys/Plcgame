// Local intent parser: plain commands ("fish", "chop wood then light a fire") become a plan without an AI call.
// Strict on purpose: every part of the command must match in full. Anything else (questions, dialogue, names,
// unknown words) returns null and goes to the AI. Loaded by index.html (global `Intent`) and by the tests.
(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const Sv = node ? require("./survival.js") : globalThis.Survival;

  const PLACES = {
    water: "water", lake: "water", shore: "water", river: "water", pond: "water", forest: "forest", woods: "forest", trees: "forest",
    rocks: "rocks", swamp: "swamp", marsh: "swamp", hills: "hills", hill: "hills", sand: "sand", beach: "sand", grass: "grass", fire: "fire", campfire: "fire", shelter: "shelter", camp: "shelter"
  };
  const some = "(?: a| an| the| my| some| more)?";
  // First match wins. Each pattern must cover the whole clause.
  const ACTS = [
    ["spear", `(?:make|craft|carve|build)${some}(?: wooden)? spear|spear`],
    ["signal", `(?:light|make|build|start)${some} signal(?: fire)?|signal(?: for (?:help|rescue))?`],
    ["fire", `(?:light|make|build|start)${some} (?:camp ?)?fire|(?:camp ?)?fire`],
    ["shelter", `(?:build|make|put up)${some} shelter|build|shelter`],
    ["sleep", `(?:go to )?(?:sleep|rest)(?: (?:a while|a bit|for the night))?|take a (?:nap|rest)`],
    ["wait", `wait(?: a (?:while|bit|moment))?`],
    ["fish", `(?:go )?(?:fish|fishing|catch${some} fish)(?: (?:in|at) the (?:water|lake|river))?`],
    ["drink", `boil(?:${some} water)?|(?:go )?drink${some} boiled water`, { boil: true }],
    ["drink", `(?:go )?(?:drink|get a drink)(?:${some} water)?(?: (?:from|at) the (?:water|lake|river))?`],
    ["cook", `cook(?:${some} (?:food|fish|meat))?`],
    ["eat", `eat(?:${some} (?:food|something|fish|meat|berries))?`],
    ["chop", `(?:go )?(?:chop|(?:chop|cut|gather|collect|get|find)(?: down)?${some} (?:wood|firewood|trees?))`],
    ["forage", `(?:go )?(?:forage|foraging|gather|(?:forage|look|search) for${some} (?:food|berries)|(?:gather|pick|collect|find|get)${some} (?:food|berries))`],
    ["hunt", `(?:go )?(?:hunt|hunting)(?:(?: for)?${some}(?: small)? (?:game|food|meat))?`],
    ["treat", `treat(?: (?:myself|(?:my |the )?(?:wound|injury|illness)))?|use${some} herbs?`]
  ].map(([act, p, extra]) => [act, new RegExp("^(?:" + p + ")$"), extra]);
  const GOTO = new RegExp("^(?:go|head|walk|return)(?: back)?(?: to)?(?: the| my| a)? (" + Object.keys(PLACES).join("|") + ")$");
  const LEAD = /^(?:(?:ok|okay|please|now|lets|let's|i'll|i will|i want to|i wanna|i'd like to|i|try to|go and) )+/;

  function step(clause) {
    const c = clause.replace(LEAD, "").replace(/(?: (?:please|now))+$/, "");
    const hit = ACTS.find(([, re]) => re.test(c));
    if (hit) return { act: hit[0], ...hit[2] };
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

  // Up to 3 short commands computed from the game state, most urgent first. Each one parses 1:1, so tapping it needs no AI.
  function suggest(g, world) {
    if (!g || g.over) return [];
    const out = [], add = c => { if (c && !out.includes(c)) out.push(c) };
    const food = Sv.FOOD.some(f => g.inv[f] > 0), raw = g.inv.fish + g.inv.meat > 0, fire = Sv.fireNear(g), night = Sv.isNight(g.time);
    // A storm stops fires being lit in the open, so then a shelter comes first.
    const stormy = Sv.weatherOf(g) === "storm" && !Sv.sheltered(g), foul = !["clear", "overcast"].includes(Sv.weatherOf(g)) && !Sv.sheltered(g);
    const canFire = !fire && g.inv.wood >= Sv.WOOD.fire && !stormy, canShelter = !Sv.sheltered(g) && g.inv.wood >= Sv.WOOD.shelter;
    const warmUp = () => canFire ? "light a fire" : stormy && canShelter ? "build a shelter" : "chop wood";
    // Critical needs, worst first.
    const needs = ["thirst", "hunger", "warmth", "energy"].filter(k => g[k] < Sv.LOW).sort((a, b) => g[a] - g[b]);
    for (const k of needs) {
      if (k === "thirst") add("drink");
      else if (k === "hunger") add(food ? "eat" : "forage");
      else if (k === "energy") add("sleep");
      else if (!fire) add(warmUp());
    }
    if ((g.injury || g.illness) && g.inv.herbs) add("treat myself");
    if (night && !fire) add(warmUp());
    if ((night || foul) && canShelter) add("build a shelter");
    if (foul && !canShelter && !Sv.sheltered(g)) add("chop wood");
    // Useful next steps.
    if (raw) add(fire ? "cook" : canFire ? "light a fire" : stormy && canShelter ? "build a shelter" : "chop wood");
    if (g.thirst < 60) add("drink");
    if (g.hunger < 60) add(food ? "eat" : "forage");
    if (g.inv.wood < Sv.WOOD.shelter) add("chop wood"); else if (canShelter) add("build a shelter");
    add("forage"); add("fish"); add("go to the forest");
    return out.slice(0, 3);
  }

  // What to show: local suggestions by default. AI choices are kept only when they add something a plain command does not.
  function choices(local, ai) {
    const extra = (ai || []).filter(c => !parse(c)).slice(0, 2);
    return [...local.slice(0, 3 - extra.length), ...extra];
  }

  const api = { parse, suggest, choices };
  if (node) module.exports = api; else globalThis.Intent = api;
})();
