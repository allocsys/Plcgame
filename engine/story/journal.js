import Survival from "../index.js";
import Ch from "../character/character.js";
import Cond from "../character/conditions.js";
import Mood from "../character/mood.js";
import Dreams from "../character/dreams.js";
import Mem from "./memory.js";
import Turn from "./turn.js";
import { partyLogLines } from "../actors/party-log.js";
import { conductLine } from "../actors/react.js";
let __api;
// The journal and the character sheet as plain blocks: no DOM. A block is { tag, text, cls? } or { tag: "ul", items }.
// journal(S) -> the goal and the story memory. sheet(S) -> who the castaway is, what he wears, how he is and what he knows.
(function () {
  "use strict";

  const h = text => ({ tag: "h3", text }), p = (text, cls) => cls ? { tag: "p", text, cls } : { tag: "p", text }, ul = items => ({ tag: "ul", items });
  const cap = s => s.replace(/^./, c => c.toUpperCase());
  const days = n => n + " day" + (n > 1 ? "s" : "");

  function journal(S) {
    const m = Mem.cleanMemory(S.mem), g = S.g;
    const out = [h("Goal"), p("Survive as long as you can. If you want off the island, light a signal fire on the rocks on " + Survival.ESCAPE_SIGNALS + " different days when a ship is passing, in dry weather (" + g.signalDays.length + " seen so far) — the safe road; a signal mirror (a shell polished at a workbench) flashed from high ground in clear daylight counts the same when a ship sees it, at its own odds. " + Survival.shipHint(g).text + " Or build a raft (parts at a workbench, assembled on the shore) and launch: quicker, but the sea decides, and foul weather can lose you.")];
    if (g.over) out.push(p(Turn.endText(g), g.escaped ? "qdone" : "qfail"));
    if (g.rescue && !g.over) out.push(p("A rescue boat waits at the signal point (" + g.rescue.x + "," + g.rescue.y
      + ") with room for " + g.rescue.room + ", for about " + Math.max(0, g.rescue.until - g.time)
      + " more hours. Gather everyone there and choose who boards — or wave it off and signal again.", "qdone"));
    // The party (C6/L2): who is here, how they are led, and the turning
    // points the engine recorded. Absent for a lone hero.
    if (Array.isArray(g.actors) && g.actors.length > 1) {
      out.push(h("The party"), ul(g.actors.map((a, i) => (a.char?.name || "A companion")
        + (i === 0 ? " (you)" : "") + " — " + (a.hp <= 0 ? (a.deathCause || "dead")
          : a.fate === "rescued" ? "rescued, gone from the island"
          : a.fate === "deserted" ? "deserted the party"
          : "hp " + a.hp + "/" + a.max + ", mood " + Mood.band(a).kind
            + (i ? ", bond " + Survival.bondLabel(a) : "")))));
      out.push(p(conductLine(g) + " Rations: " + (g.ration || "equal") + "."));
      { const c = Survival.activeCrisis(g);
        if (c && !g.over) { const a = g.actors.find(x => x.id === c.actorId);
          out.push(p("Crisis: " + (a?.char?.name || "A companion")
            + (c.stage === "done" ? " stole supplies and has not answered for it"
              : c.kind === "mutiny" ? " is gathering support for a mutiny"
              : c.kind === "desertion" ? " may desert the party"
              : " may steal supplies")
            + " — about " + Math.max(0, c.until - g.time)
            + " hours to confront them, share supplies, or let it go.", "qfail")); } }
      const log = partyLogLines(g, 8);
      if (log.length) out.push(h("Party turning points"), ul(log));
    }
    out.push(h("Sky"), p("It is " + Survival.seasonOf(g) + ", day " + Survival.seasonDay(Survival.dayNum(g.time)) + " of " + Survival.SEASON_LEN + ". Today: " + Survival.WEATHER[Survival.weatherOf(g)].name + ". " + Survival.forecast(g).text));
    const moodLine = "Mood: " + Mood.band(g).kind + " (" + Math.round(Mood.moodOf(g)) + "/100)" + (Mood.report(g).length ? ", " + Mood.report(g).map(r => r.label + " for " + r.left + " more ticks").join(", ") : "") + ".";
    out.push(h("Spirits"), p(moodLine));
    if (Dreams.DREAMS[g.omens?.dreamKind]) out.push(p("Last dream (day " + g.omens.dreamDay + "): " + Dreams.DREAMS[g.omens.dreamKind].label + "."
      + (Dreams.OMENS[g.omens.omenKind] ? " Last omen (day " + g.omens.omenDay + "): " + Dreams.OMENS[g.omens.omenKind].label + "." : "")));
    else if (Dreams.OMENS[g.omens?.omenKind]) out.push(p("Last omen (day " + g.omens.omenDay + "): " + Dreams.OMENS[g.omens.omenKind].label + "."));
    { const marked = Dreams.milestoneList(g), next = Dreams.nextMilestones(g);
      out.push(h("Milestones"), ...(marked.length ? [ul(marked.map(m => "Day " + m.day + " — " + m.label))] : [p("None marked yet.")]),
        ...(next.length ? [p("Still ahead: " + next.map(m => m.hint.charAt(0).toLowerCase() + m.hint.slice(1)).join("; ") + ".")] : [p("Every milestone marked. The island has no more firsts to give.")]));
    }
    if (g.illness > 0) { const stage = Survival.illnessStage(g);
      out.push(h("Health"), p("You are " + stage.label + (g.sick?.cause && g.sick.cause !== "unknown" ? ", from " + g.sick.cause : "")
        + ". " + stage.why.replace(/^./, c => c.toUpperCase()) + ". Remedy: " + stage.hint + "."
        + (g.sick?.careUntil > g.time ? " Remedy care is on you for " + (g.sick.careUntil - g.time) + " more ticks; rest does more good." : ""))); }
    const buildings = [
      ...(g.huts || []).map(p => "hut at " + p + " (warm, safe, the best rest with a bed)"),
      ...(g.stores || []).map(t => "storage pit at " + t.x + "," + t.y + " holding " + Survival.storedCount(t) + "/" + Survival.STORE_CAP + " portions (ages at half rate)"),
      ...(g.firepits || []).map(p => Survival.FIRE_LEVELS[Survival.fireLevelAt(g, p[0], p[1])].name + " at " + p[0] + "," + p[1] + " (longer, storm-proof fires)"),
      ...(g.lookouts || []).map(([x, y]) => "lookout platform at " + x + "," + y + " (climb to spot places and read the sky)"),
      ...(g.gardens || []).map(t => "garden plot at " + t.x + "," + t.y + (t.planted == null ? " (empty)" : Survival.gardenRipe(g, t) ? " (ripe: harvest)" : " (growing)")),
      ...(g.benches || []).map(([x, y]) => "workbench at " + x + "," + y + " (advanced tools and arrows are made and mended there)")
    ];
    if (buildings.length) out.push(h("Buildings"), ul(buildings));
    if (g.raft) out.push(h("Raft"), p("Your raft waits at " + g.raft.x + "," + g.raft.y + ", hull " + g.raft.hull + "/100, room for " + Survival.raftCapacity(g) + ". Launch odds in this weather, with what you carry: about " + Math.round(Survival.raftOdds(g) * 100) + "%. Food and clean water aboard steady her; a calm day and a sound hull are worth waiting for."
      + (Survival.raftSize(g) === 1 ? " Two more raft parts and a rope enlarge her for the whole party of three." : " She can carry the whole party.")));
    else if ((g.inv.raftpart || 0) > 0) out.push(h("Raft"), p("Raft parts in the pack: " + g.inv.raftpart + "/" + Survival.RAFT_PARTS + ". Three parts assemble a raft on the shore, room for two; two more parts and rope enlarge her for three."));
    if (Survival.torchLit(g)) out.push(p("A torch burns in your hand (" + (g.torchUntil - g.time) + " ticks left)."));
    { const d = Survival.dogOf(g);
      if (d.seen) out.push(h("Companion"), p(d.state === "dead" ? d.name + " is dead. The camp is quieter without him."
        : d.state === "gone" ? d.name + " has gone. A camp that smells of food again might draw him back."
        : d.state === "wild" ? "A wild dog watches from the edge of camp. Feed him over a few days to win his trust."
        : d.name + ": " + d.state + ", trust " + Math.round(d.trust) + "/100, " + (d.hunger < 20 ? "hungry" : d.hunger < 45 ? "peckish" : "fed") + (d.injury ? ", hurt (injury " + d.injury + ")" : "") + (d.state === "tamed" ? d.following ? ", following you" : ", staying where you left him" : "") + ". " +
          (d.state === "tamed" ? "With you he finds tracks, warns of predators, and keeps the loneliness off. Keep him fed, shelter him in storms, and treat his wounds."
            : "The first portion of each day wins the most trust.")));
    }
    { const gift = g.legacyGift;
      if (gift) { const skills = Object.entries(gift.skills || {}), c = gift.camp || {};
        const standing = [[c.shelters, "shelter"], [c.huts, "hut"], [c.lookouts, "lookout platform"], [c.benches, "workbench"], [c.firepits, "stone firepit"], [c.stores, "storage pit"], [c.gardens, "garden plot"], [c.racks, "drying rack"], [c.traps, "trap"]]
          .filter(([n]) => n > 0).map(([n, k]) => n + " " + k + (n > 1 ? "s" : ""));
        out.push(h("What " + gift.who + " left"), p((skills.length ? "Their know-how came with the island: " + skills.map(([k, xp]) => k + " level " + Ch.levelOf(xp)).join(", ") + " inherited. " : "No skills came down to you. ")
          + (standing.length ? "Still standing from their camp: " + standing.join(", ") + ". " : "Nothing of their camp still stands. ")
          + (c.raftHull ? "Their raft waits on the shore, hull " + c.raftHull + "/100. " : "") + (c.dog ? "Their dog waits at the old camp, wary: win him over with food. " : "")
          + "What fell or rotted is gone; what stands is yours to use.")); } }
    { const graves = (g.camps || []).filter(k => k.found);
      if (graves.length) out.push(h("Graves"), ul(graves.map(k => k.who + "'s grave at " + k.x + "," + k.y + " — carved \"" + k.who + " — " + days(k.days) + ", " + k.cause + "\". Pay respects there once a day for their " + (k.skill || "foraging") + " lesson (remembered and inspired)." + (k.respectsDay === Survival.dayNum(g.time) ? " Respects paid today." : "")))); }
    if ((g.traps || []).length) out.push(h("Traps"), ul(g.traps.map(t => Survival.TRAPS[t.kind].name + " at " + t.x + "," + t.y + ", set " + (g.time - t.set) + " ticks ago, " + t.uses + " checks left")));
    if (S.world) { // the island's wildlife, as drawn on the map: kinds and how to use them, no coordinates to beeline to
      const counts = {};
      for (const a of Survival.animals(S.world)) counts[a.kind] = (counts[a.kind] || 0) + 1;
      const kinds = Object.keys(Survival.ANIMALS).filter(k => counts[k]);
      if (kinds.length) out.push(h("Wildlife"), ul(kinds.map(k => counts[k] + " " + Survival.ANIMALS[k].note)));
    }
    const places = S.world ? Survival.sites(S.world).filter(p => Survival.seenSite(g, p.kind)) : [];
    if (places.length) out.push(h("Places found"), ul(places.map(p => Survival.SITES[p.kind].name + " at " + p.x + "," + p.y + (p.kind === "wreck" ? Survival.siteState(g, p.kind).looted ? ", searched" : ", not searched yet" : p.kind === "cave" ? ", shelter and loose stones" : ", clean water"))));
    if (m.bible) out.push(h("The tale"), p(m.bible));
    if (m.npcs.length) out.push(h("People"), ul(m.npcs.map(n => n.name + (n.note ? ": " + n.note : ""))));
    if (m.facts.length) out.push(h("Leads"), ul(m.facts));
    if (m.summary) out.push(h("So far"), p(m.summary));
    if (!m.bible && !m.npcs.length && !m.facts.length && !m.summary) out.push(p("Nothing noted yet. Play on and the story will fill this in.", "qempty"));
    return out;
  }

  function skill(g, k) {
    const xp = g.xp[k], n = Ch.levelOf(xp);
    return n + (n < Ch.MAX_LEVEL ? " (" + Math.floor((xp - Ch.xpFor(n)) / (Ch.xpFor(n + 1) - Ch.xpFor(n)) * 100) + "% to " + (n + 1) + ")" : "");
  }
  function garment(g, n) {
    if (!n) return "nothing";
    const d = Survival.GARMENTS[n], thin = Survival.wearFactor(g, n) < 1;
    return d.name + " (" + Math.round(d.warm * 100) + "% warmer, sheds " + Math.round(d.rain * 100) + "% of rain" + (thin ? "; worn thin, half protection" : "") + ")";
  }
  // The sheet is split into pages so none is a long scroll: [{ title, blocks }]. A "dl" block is rows of [name, value, note?].
  const dl = rows => ({ tag: "dl", rows });
  function sheet(S) {
    const g = S.g, c = g.char, B = Ch.BACKGROUNDS[c.bg];
    const found = (g.camps || []).filter(k => k.found), known = Object.keys(Ch.TOPICS).filter(k => Ch.knows(c, g.xp, g.lessons, k));
    const about = [h((c.name || "The castaway") + ", " + c.age), p(B.name + ". " + B.info),
      ...(S.mode === "permadeath" ? [p("Permadeath: one life. If he dies, he is gone for good.")] : []),
      ...(c.traits.length ? [h("Traits"), dl(c.traits.map(k => { const t = Ch.TRAITS[k]; return [t.name, "", [t.up, t.down].filter(Boolean).join("; ")] }))] : []),
      ...(S.legacy.length ? [h("Before you"), ...S.legacy.map(r => p((r.name || "A castaway") + ", " + Ch.BACKGROUNDS[r.bg].name.toLowerCase() + ", lasted " + days(r.days) + " and " + r.cause + "."))] : []),
      ...(g.legacyGift && Object.keys(g.legacyGift.skills || {}).length ? [p("Inherited from " + g.legacyGift.who + ": " + Object.entries(g.legacyGift.skills).map(([k, xp]) => k + " level " + Ch.levelOf(xp)).join(", ") + ".")] : []),
      ...(found.length ? [h("Remains found"), ...found.map(k => p(k.who + "'s grave at " + k.x + "," + k.y + " — lasted " + days(k.days) + ", " + k.cause + ". Their " + (k.skill || "foraging") + " lesson waits at the cairn (pay respects, once a day)."))] : []),
      h("Milestones"),
      ...(Dreams.milestoneList(g).length ? [dl(Dreams.milestoneList(g).map(m => [m.label, "day " + m.day]))] : [p("None marked yet.")]),
      ...(Dreams.nextMilestones(g).length ? [p("Still ahead: " + Dreams.nextMilestones(g).map(m => m.hint.charAt(0).toLowerCase() + m.hint.slice(1)).join("; ") + ".")] : [])];
    const abilities = [h("Stats"), dl(Object.entries(Ch.STATS).map(([k, d]) => [d.name, c[k] + "/5", d.info])),
      h("Skills"), dl(Ch.SKILLS.map(k => [cap(k), skill(g, k)]))];
    const moodTarget = Mood.target(g, Survival.moodContext(g, S.world)), drivers = moodTarget.drivers;
    const condition = [h("Condition"), dl([...(g.illness > 0 ? [["Illness", cap(Survival.illnessLabel(g)),
        Survival.illnessStage(g).why + ". Remedy: " + Survival.illnessStage(g).hint + (g.sick?.cause && g.sick.cause !== "unknown" ? " (from " + g.sick.cause + ")" : "")]] : []),
      ...Cond.report(g).map(r => [cap(r.key), r.now ? r.now : "fine", (r.now ? r.nowWhy + ". " : "") + "Debt " + r.debt + "/100" + (r.long ? ", " + r.long + " (" + r.longWhy + ")" : "")])]),
      h("Mood"), p(cap(Mood.band(g).kind) + " (" + Math.round(Mood.moodOf(g)) + "/100), heading for " + Math.round(moodTarget.target) + "."),
      ...(drivers.length ? [dl(drivers.slice(0, 6).map(d => [cap(d.label), (d.delta > 0 ? "+" : "") + d.delta]))] : []),
      ...(Mood.report(g).length ? [h("Effects"), dl(Mood.report(g).map(r => [cap(r.label), r.left + " ticks left", r.why]))] : [p("No effects on him just now.")]),
      h("Clothing"), dl([...Survival.SLOTS.map(k => [k, g.worn[k]]), ...(g.gear || []).map(n => ["pack", n])].map(([k, n]) => [cap(k), garment(g, n)])), p("You are " + Survival.wetLabel(g.wet) + "."),
      ...(Object.keys(Survival.TOOLS).some(k => Survival.toolKnown(g, k)) ? [h("Tools"), dl(Object.keys(Survival.TOOLS).filter(k => Survival.toolKnown(g, k)).map(k => [cap(Survival.TOOLS[k].name), Survival.toolUses(g, k) === 0 ? "broken" : Survival.toolUses(g, k) + " of " + Survival.TOOLS[k].uses + " uses left", Survival.TOOLS[k].info]))] : [])];
    const knows = [h("Knows"), ...(known.length ? known.map(k => p(Ch.TOPICS[k])) : [p("Nothing in particular yet. Mistakes teach.")])];
    return [{ title: "About", blocks: about }, { title: "Abilities", blocks: abilities }, { title: "Condition", blocks: condition }, { title: "Knows", blocks: knows }];
  }

  const api = { journal, sheet };
  __api = api;
})();
export default __api;
