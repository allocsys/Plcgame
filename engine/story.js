// Story policy and the story's memory of a game: when a local action earns an AI call, what the turn marks as seen,
// and how the reply is kept. Plain state in and out: no DOM, no network (the app makes the call).
(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const Turn = node ? require("./turn.js") : globalThis.Turn;
  const Mem = node ? require("./memory.js") : globalThis.Memory;

  const MODES = ["off", "key", "always"];
  const SUMMARIZE_AT = 20, KEEP_AFTER_SUMMARY = 8, KEEP = 40; // history messages
  const mode = v => MODES.includes(v) ? v : "key";
  const summaryDue = S => S.h.length >= SUMMARIZE_AT;

  // Mark what has been seen and return the key moments of this turn.
  function mark(S, before, res) {
    const m = Turn.moments(before, S.g, S.world, res.trail, S), found = Turn.finds(res.events);
    S.seen = m.seen; S.nightDay = m.nightDay;
    // A camp found is a key moment; a site found only leaves its lead in memory, so discovery
    // never earns an AI call of its own.
    if (found.length) { if (found.some(e => e.camp)) m.list.push("finding the remains of an earlier castaway"); Mem.mergeMemory(S.mem, { facts: Turn.findFacts(found) }) }
    return m.list;
  }
  // Does this local action get an AI call? Only for key moments, a due summary, or "always".
  const wantsCall = (S, { ready, story, list }) => !!ready && mode(story) !== "off" && (list.length > 0 || summaryDue(S) || mode(story) === "always");

  function trim(S, summarized) {
    if (summarized) S.h = S.h.slice(-KEEP_AFTER_SUMMARY);
    else if (S.h.length > Turn.MAX_HIST) S.h = S.h.slice(-KEEP);
  }
  // A local action goes into the history so the next AI turn knows about it; its old story choices are stale.
  function noteLocal(S, label, events) {
    S.h.push(...Turn.localHistory(label, events, S.g, S.world));
    trim(S, false);
    S.choices = [];
  }
  // Keep an AI reply: memory, then the exchange in history. said is what the history records as the answer.
  function remember(S, user, reply, sumReq, said = reply.plan.narration) {
    Mem.mergeMemory(S.mem, { ...reply.update, summary: sumReq ? reply.update.summary : "" });
    S.h.push({ role: "user", content: user.replace("\n[SUMMARIZE]", "") }, { role: "assistant", content: said });
    trim(S, sumReq && !!reply.update.summary);
    S.choices = S.g.over ? [] : reply.choices;
  }

  const api = { MODES, mode, summaryDue, mark, wantsCall, noteLocal, remember };
  if (node) module.exports = api; else globalThis.Story = api;
})();
