// Story memory: scenario bible, NPCs, facts and a rolling summary. The AI proposes, the code merges with caps.
// Loaded by index.html (global `Memory`), by turn.js and by the tests (CommonJS). No DOM, no network.
(function () {
  "use strict";
  const str = (v, n) => typeof v === "string" ? v.trim().slice(0, n) : "";

  const MAX_NPC = 8, MAX_FACT = 12, MAX_PAST = 3;
  const emptyMem = () => ({ bible: "", npcs: [], facts: [], summary: "", past: [] });
  const clean = (v, n) => str(typeof v === "string" ? v : "", n);
  const cleanNpcs = v => (Array.isArray(v) ? v : []).map(n => ({ name: clean(n?.name, 24), note: clean(n?.note, 120) })).filter(n => n.name);
  const cleanFacts = v => (Array.isArray(v) ? v : []).map(f => clean(f, 120)).filter(Boolean);
  // Validate a stored memory object (also used when loading a save).
  function cleanMemory(m) {
    const o = m && typeof m === "object" ? m : {};
    return { bible: clean(o.bible, 600), npcs: cleanNpcs(o.npcs).slice(-MAX_NPC), facts: cleanFacts(o.facts).slice(-MAX_FACT), summary: clean(o.summary, 700), past: (Array.isArray(o.past) ? o.past : []).map(p => clean(p, 300)).filter(Boolean).slice(-MAX_PAST) };
  }
  // Merge an AI update into the memory. The bible is set once; NPCs are upserted by name; facts are deduplicated; oldest entries fall off.
  function mergeMemory(mem, upd) {
    const u = upd || {};
    if (!mem.bible && u.bible) mem.bible = u.bible;
    if (u.summary) mem.summary = u.summary;
    for (const n of u.npcs || []) {
      const i = mem.npcs.findIndex(x => x.name.toLowerCase() === n.name.toLowerCase());
      if (i >= 0) mem.npcs.splice(i, 1);
      mem.npcs.push(n);
    }
    for (const f of u.facts || []) if (!mem.facts.includes(f)) mem.facts.push(f);
    mem.npcs = mem.npcs.slice(-MAX_NPC);
    mem.facts = mem.facts.slice(-MAX_FACT);
    return mem;
  }
  // A new castaway on the same island: the story bible, people and facts stay; the old castaway becomes history (one line each, the last few kept).
  const carry = (mem, line) => { const m = cleanMemory(mem); return { ...m, summary: "", past: [...m.past, clean(line, 300)].filter(Boolean).slice(-MAX_PAST) }; };
  const memoryText = m => [
    m.bible && "STORY BIBLE: " + m.bible,
    m.npcs.length && "NPCS: " + m.npcs.map(n => n.name + (n.note ? " (" + n.note + ")" : "")).join("; "),
    m.facts.length && "FACTS: " + m.facts.join("; "),
    m.past?.length && "PREVIOUS CASTAWAYS (dead before the player washed ashore; the player is a new arrival, not them): " + m.past.join(" | "),
    m.summary && "EARLIER EVENTS: " + m.summary
  ].filter(Boolean).join("\n");


  const api = { MAX_NPC, MAX_FACT, MAX_PAST, emptyMem, cleanMemory, mergeMemory, memoryText, carry };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.Memory = api;
})();
