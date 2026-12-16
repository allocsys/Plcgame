// The journal and the character sheet as plain blocks: no DOM. A block is { tag, text, cls? } or { tag: "ul", items }.
// journal(S) -> the goal and the story memory. sheet(S) -> who the castaway is, what he wears, how he is and what he knows.
(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const Survival = node ? require("./survival.js") : globalThis.Survival;
  const Ch = node ? require("./character.js") : globalThis.Character;
  const Cond = node ? require("./conditions.js") : globalThis.Conditions;
  const Mem = node ? require("./memory.js") : globalThis.Memory;
  const Turn = node ? require("./turn.js") : globalThis.Turn;

  const h = text => ({ tag: "h3", text }), p = (text, cls) => cls ? { tag: "p", text, cls } : { tag: "p", text }, ul = items => ({ tag: "ul", items });
  const cap = s => s.replace(/^./, c => c.toUpperCase());
  const days = n => n + " day" + (n > 1 ? "s" : "");

  function journal(S) {
    const m = Mem.cleanMemory(S.mem), g = S.g;
    const out = [h("Goal"), p("Survive as long as you can. If you want off the island, light a signal fire on the rocks on " + Survival.ESCAPE_SIGNALS + " different days (" + g.signalDays.length + " so far).")];
    if (g.over) out.push(p(Turn.endText(g), g.escaped ? "qdone" : "qfail"));
    if (m.bible) out.push(h("The tale"), p(m.bible));
    if (m.npcs.length) out.push(h("People"), ul(m.npcs.map(n => n.name + (n.note ? ": " + n.note : ""))));
    if (m.facts.length) out.push(h("Leads"), ul(m.facts));
    if (m.summary) out.push(h("So far"), p(m.summary));
    if (!m.bible && !m.npcs.length && !m.facts.length && !m.summary) out.push(p("Nothing noted yet. Play on and the story will fill this in.", "qempty"));
    return out;
  }

  function skill(g, k) {
    const xp = g.xp[k], n = Ch.levelOf(xp);
    return cap(k) + " " + n + (n < Ch.MAX_LEVEL ? " (" + Math.floor((xp - Ch.xpFor(n)) / (Ch.xpFor(n + 1) - Ch.xpFor(n)) * 100) + "% to " + (n + 1) + ")" : "");
  }
  function garment(n) {
    if (!n) return "nothing";
    const d = Survival.GARMENTS[n];
    return d.name + " (" + Math.round(d.warm * 100) + "% warmer, sheds " + Math.round(d.rain * 100) + "% of rain)";
  }
  function sheet(S) {
    const g = S.g, c = g.char, B = Ch.BACKGROUNDS[c.bg];
    const found = (g.camps || []).filter(k => k.found), known = Object.keys(Ch.TOPICS).filter(k => Ch.knows(c, g.xp, g.lessons, k));
    return [h((c.name || "The castaway") + ", " + c.age), p(B.name + ". " + B.info), h("Stats"), ...Object.entries(Ch.STATS).map(([k, d]) => p(d.name + " " + c[k] + "/5: " + d.info)),
      ...(S.mode === "permadeath" ? [p("Permadeath: one life. If he dies, he is gone for good.")] : []),
      ...(S.legacy.length ? [h("Before you"), ...S.legacy.map(r => p((r.name || "A castaway") + ", " + Ch.BACKGROUNDS[r.bg].name.toLowerCase() + ", lasted " + days(r.days) + " and " + r.cause + "."))] : []),
      ...(found.length ? [h("Remains found"), ...found.map(k => p(k.who + "'s camp at " + k.x + "," + k.y))] : []),
      ...c.traits.map(k => { const t = Ch.TRAITS[k]; return p(t.name + ": " + [t.up, t.down].filter(Boolean).join("; ")) }),
      h("Skills"), ...Ch.SKILLS.map(k => p(skill(g, k))),
      h("Clothing"), ...[...Survival.SLOTS.map(k => [k, g.worn[k]]), ...(g.gear || []).map(n => ["pack", n])].map(([k, n]) => p(cap(k) + ": " + garment(n))), p("You are " + Survival.wetLabel(g.wet) + "."),
      h("Condition"), ...Cond.report(g).map(r => p(cap(r.key) + ": " + (r.now ? r.now + " (" + r.nowWhy + ")" : "fine") + ". Debt " + r.debt + "/100" + (r.long ? ", " + r.long + " (" + r.longWhy + ")" : "") + ".")),
      h("Knows"), ...(known.length ? known.map(k => p(Ch.TOPICS[k])) : [p("Nothing in particular yet. Mistakes teach.")])];
  }

  const api = { journal, sheet };
  if (node) module.exports = api; else globalThis.Journal = api;
})();
