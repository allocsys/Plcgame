// Party wiring (plan.md Companion C5): connects the engine's companion rules
// (candidate pool, arrivals, persuasion, rationing) to the party UI
// (view/ui/party.js). Bootstrap owns the session; this module gets it through
// the deps object D: S/busy getters, add (log line), ui (repaint), persist.
// No rule lives here — persuade/offerJoin/setRation decide, this only asks
// and reports. A lone hero with no newcomer never sees any of it.
import Survival from "../engine/index.js";
import Intent from "../engine/planning/intent.js";
import Hud from "../engine/story/hud.js";
import PartyView from "../view/ui/party.js";
import { cardFor, companionsOf } from "./party-data.js";
import { arrivalLine, controlsOff, jobLabel, outcomeLine, proposalLabel, rationLabel } from "../view/ui/party-model.js";

export { cardFor };

export function createParty(D) {
  const g = () => D.S.g;
  const companions = () => companionsOf(g());
  // Party controls lock during playback / an AI wait and after game over,
  // like the main action buttons (#171): the view disables them and the
  // handlers below refuse, so a stale dialog cannot act mid-turn.
  const off = () => controlsOff(D.busy, g().over);
  const actorById = id => Survival.actorsOf(g()).find(a => a.id === id);
  const partyData = () => Hud.party(g());
  let seenNewcomer = "", seenRescue = "", seenCrisis = ""; // prompts show once, then their chip reopens them

  // Candidate picker after hero creation: the pool derives from the new
  // game's seed, so the same seed always offers the same faces. Confirm
  // hands the picked specs back; solo is an empty list.
  function openPicker(seed, done) {
    const pool = Survival.candidatePool(seed);
    PartyView.picker(pool.map(cardFor), Survival.PICK_CAP,
      indices => done(Survival.pickCandidates(pool, indices) || []));
  }

  // Strip + menu entry + the one-time arrival prompt, called from ui().
  function drawParty() {
    const data = partyData();
    PartyView.strip(data, { off: off(), onActor: openActor, onNewcomer: () => openArrival(), onRescue: openRescue, onCrisis: openCrisis });
    const menuBtn = D.$("#pbtn");
    if (menuBtn) menuBtn.hidden = !(data.actors.some(a => !a.hero && a.alive) || data.newcomer || data.rescue || data.crisis);
    if (data.rescue && !D.busy && !g().over) {
      const key = data.rescue.x + "," + data.rescue.y + ":" + data.rescue.room + ":" + (g().time + data.rescue.ticksLeft);
      if (key !== seenRescue && !document.querySelector("dialog[open]")) { seenRescue = key; openRescue(); }
    }
    if (data.crisis && !D.busy && !g().over) {
      const key = data.crisis.kind + ":" + data.crisis.stage + ":" + data.crisis.actorId + ":" + (g().time + data.crisis.ticksLeft);
      if (key !== seenCrisis && !document.querySelector("dialog[open]")) { seenCrisis = key; openCrisis(); }
    }
    const n = data.newcomer;
    if (n && !D.busy && !g().over) {
      const key = n.kind + ":" + n.name + ":" + n.arrivedAt;
      if (key !== seenNewcomer && !document.querySelector("dialog[open]")) {
        seenNewcomer = key;
        openArrival();
      }
    }
  }

  // state: { outcome, joined (the real actor, #170), counter, kind }.
  function openArrival(state = {}) {
    const n = g().newcomer;
    if (!n && !state.joined) return PartyView.close();
    const name = n?.char?.name || Survival.actorName(state.joined);
    const kind = n?.kind || state.kind;
    PartyView.arrival({
      card: cardFor(state.joined ? state.joined.char : n.char),
      line: arrivalLine(kind, name), outcome: state.outcome, joined: !!state.joined,
      counter: state.counter || null, askWait: !!partyData().newcomer?.askWait, off: off()
    }, {
      onOffer: () => {
        if (off()) return;
        const res = Survival.offerJoin(g());
        const line = res.outcome === "accept"
          ? name + " joins the party. Another pair of hands, another mouth."
          : outcomeLine(name, res);
        D.add(res.outcome === "accept" ? "n" : "dice", line);
        D.persist(); D.ui();
        openArrival({ outcome: line, joined: res.outcome === "accept" ? res.actor : null,
          counter: res.outcome === "counter" ? res.counter : null, kind });
      },
      // Accept their counter (#169): they join on their terms, no re-roll.
      onAcceptCounter: counter => {
        if (off()) return;
        const res = Survival.acceptJoinCounter(g(), counter);
        const line = res.outcome === "accept"
          ? name + " joins the party, on their terms: " + proposalLabel(counter) + "."
          : outcomeLine(name, res);
        D.add(res.outcome === "accept" ? "n" : "dice", line);
        D.persist(); D.ui();
        openArrival({ outcome: line, joined: res.outcome === "accept" ? res.actor : null, kind });
      },
      onRefuse: () => {
        if (off()) return;
        Survival.dismissNewcomer(g());
        D.add("n", "You turn " + name + " away. They move on alone.");
        PartyView.close(); D.persist(); D.ui();
      }
    });
  }

  // Rescue boarding (C6): the engine decides room/window/conduct; this
  // only asks who boards and reports. Hero aboard ends the game.
  function openRescue() {
    const data = partyData();
    if (!data.rescue) return PartyView.close();
    PartyView.rescue(data, {
      onBoard: ids => {
        const res = Survival.boardRescue(g(), ids);
        for (const line of res.notes) D.add(res.ok ? "n" : "dice", line);
        if (!res.ok && res.msg) D.add("dice", res.msg);
        PartyView.close(); D.persist(); D.ui();
        if (g().over) D.finish?.();
      },
      onWave: () => {
        const line = Survival.dismissRescue(g());
        if (line) D.add("n", line);
        PartyView.close(); D.persist(); D.ui();
      }
    });
  }

  // Raft departure (M2): the dialog picks who boards and the supplies cap;
  // the confirmed choice goes back as an explicit launch step.
  function openRaft(onLaunch) {
    const data = partyData();
    if (!data.raft) return PartyView.close();
    PartyView.raft(data, {
      onLaunch: (ids, supplies) => { PartyView.close(); onLaunch(ids, supplies); }
    });
  }

  // Conduct crisis (L3): confront / share / let go; the engine resolves.
  function answerCrisis(choice) {
    const res = Survival.resolveCrisis(g(), choice);
    D.add(res.ok ? "n" : "dice", res.msg);
    for (const line of res.notes || []) D.add("n", line);
    PartyView.close(); D.persist(); D.ui();
    if (g().over) D.finish?.();
    return res;
  }
  function openCrisis() {
    const data = partyData();
    if (!data.crisis) return PartyView.close();
    PartyView.crisis(data, { onCrisisChoice: answerCrisis });
  }

  function openActor(id) {
    const data = partyData();
    const actor = data.actors.find(a => a.id === id) || data.actors[1] || data.actors[0];
    PartyView.sheet({ party: data, actor, card: cardFor(actor.char), off: off() }, {
      onSwitch: openActor,
      onNewcomer: () => openArrival(),
      onTalk: openTalk,
      onEveryone: () => openEveryone({ from: actor.id }),
      onQueueMove: (i, dir) => editQueue(actor.id, a => Survival.moveQueued(a, i, dir)),
      onQueueRemove: i => editQueue(actor.id, a => Survival.dequeue(a, i)),
      onQueueClear: () => editQueue(actor.id, Survival.clearQueue),
      onRation: key => {
        if (off()) return;
        const before = g().ration;
        const res = Survival.setRation(g(), key);
        if (res && before !== key) {
          D.add("n", "Rations from now on: " + rationLabel(key).toLowerCase() + "." +
            (res.objectors?.length ? " Not everyone is pleased." : ""));
          for (const id of res.objectors || []) {
            const a = actorById(id), line = a && Survival.reactionLine(g(), a);
            if (line) D.add("n", line);
          }
          D.persist(); D.ui();
        }
        openActor(actor.id);
      }
    });
  }

  // Reordering or removing lined-up work needs no roll: it is the hero's list.
  function editQueue(id, change) {
    const real = actorById(id);
    if (off() || !real) return;
    change(real); D.persist(); D.ui();
    openActor(id);
  }

  // One proposal to one companion: the engine rolls, the log and the dialogue
  // both show the answer. A counter-offer stays on screen to accept as-is.
  function propose(actor, proposal, label, inDialogue) {
    if (off()) return null;
    D.add("you", "> " + Survival.actorName(actor) + ", " + (proposal.queue && !/^(then|after|later|next|queue)\b/i.test(label || "") ? "then " : "") + (label || proposalLabel(proposal)).toLowerCase());
    const res = Survival.persuade(g(), actor, Survival.makeProposal(proposal.kind, proposal));
    const line = outcomeLine(Survival.actorName(actor), res, proposal);
    D.add(res.outcome === "accept" ? "n" : "dice", line);
    D.persist(); D.ui();
    if (inDialogue) openTalk(actor.id, { outcome: line, counter: res.outcome === "counter" ? res.counter : null });
    return res;
  }

  function openTalk(id, state = {}) {
    const data = partyData();
    const actor = data.actors.find(a => a.id === id);
    const real = actorById(id);
    if (!actor || !real) return openActor(id);
    PartyView.dialogue({ actor, outcome: state.outcome || "", counter: state.counter || null, off: off() }, {
      onProposal: (proposal, label) => propose(real, proposal, label, true),
      onText: text => {
        const parsed = Intent.parseProposal(text, [Survival.actorName(real)]);
        if (parsed?.proposal) propose(real, parsed.proposal, text.replace(/^[^,]+,\s*/, ""), true);
        else if (parsed?.ration) { setRationFromText(parsed.ration); openTalk(id, { outcome: "Rations: " + rationLabel(parsed.ration).toLowerCase() + "." }); }
        else openTalk(id, { outcome: Survival.actorName(real) + " waits. Try “follow me”, “guard the camp”, “rest”, or “share food”." });
      },
      onAcceptCounter: counter => {
        if (off()) return;
        Survival.applyProposal(real, counter, g().time);
        const line = "You agree: " + Survival.actorName(real) + " will " + proposalLabel(counter) + ".";
        D.add("n", line); D.persist(); D.ui();
        openTalk(id, { outcome: line });
      },
      onDeclineCounter: () => openTalk(id, { outcome: "You leave it there." }),
      onBack: openActor
    });
  }

  // Whole-party panel (todo #3): one proposal, each companion's own answer.
  function openEveryone(state = {}) {
    const crew = companions();
    if (!crew.length) return openActor(state.from);
    const rows = partyData().actors;
    PartyView.everyone({
      names: crew.map(a => Survival.actorName(a)), outcomes: state.outcomes || [], counters: state.counters || [],
      askWait: crew.every(a => rows.find(r => r.id === a.id)?.askWait), off: off()
    }, {
      onProposal: (proposal, label) => {
        if (off()) return;
        const outcomes = [], counters = [];
        for (const a of companions()) {
          const res = propose(a, proposal.kind === "do" ? { ...proposal, together: true } : proposal, label, false);
          if (!res) continue;
          const name = Survival.actorName(a);
          outcomes.push(outcomeLine(name, res, proposal));
          if (res.outcome === "counter") counters.push({ id: a.id, name, counter: res.counter });
        }
        openEveryone({ from: state.from, outcomes, counters });
      },
      onShareOut: acts => {
        if (off()) return;
        openEveryone({ from: state.from, outcomes: shareOut(acts) });
      },
      onAcceptCounter: c => {
        const real = actorById(c.id);
        if (off() || !real) return;
        Survival.applyProposal(real, c.counter, g().time);
        const line = "You agree: " + c.name + " will " + proposalLabel(c.counter) + ".";
        D.add("n", line); D.persist(); D.ui();
        openEveryone({ from: state.from, outcomes: [line], counters: (state.counters || []).filter(x => x.id !== c.id) });
      },
      onBack: () => openActor(state.from)
    });
  }

  // Several jobs at once: the engine picks who to ask for each; this reports.
  function shareOut(acts) {
    D.add("you", "> Everyone, share the work: " + acts.map(act => jobLabel({ kind: "do", act }).toLowerCase()).join(", ") + ".");
    const lines = Survival.shareOutJobs(g(), acts).map(j => {
      const job = jobLabel({ kind: "do", act: j.act }).toLowerCase();
      return j.id == null ? "Nobody takes on: " + job + "." : j.name + " takes it on: " + job + (j.queued ? ", after their other work." : ".");
    });
    for (const line of lines) D.add("n", line);
    D.persist(); D.ui();
    return lines;
  }

  function setRationFromText(key) {
    const before = g().ration;
    const res = Survival.setRation(g(), key);
    if (res && before !== key) {
      D.add("n", "Rations from now on: " + rationLabel(key).toLowerCase() + "." +
        (res.objectors?.length ? " Not everyone is pleased." : ""));
      D.persist();
    }
    D.ui();
  }

  // Typed commands addressed to a companion (or rationing orders) run here,
  // before plain commands and the AI: "Mara, guard the camp" is a proposal,
  // never a hero step. Returns true when handled.
  function handleText(text) {
    // A crisis answer typed plainly: "confront Mara", "share with Mara",
    // "let Mara go" — only while a crisis is open, and only as the whole
    // command, aimed at nobody in particular or at the one in crisis.
    // Anything else ("share berries with Ivo") is a proposal, not an answer.
    const crisis = Survival.activeCrisis(g());
    if (crisis) {
      const t = String(text).trim().toLowerCase().replace(/[.!]+$/, "");
      let m, choice = null, target = "";
      if ((m = t.match(/^confront(?: (.+))?$/))) { choice = "confront"; target = m[1] || ""; }
      else if ((m = t.match(/^share(?: with (.+))?$/))) { choice = "share"; target = m[1] || ""; }
      else if ((m = t.match(/^let (?:(.+) )?go$/))) { choice = "letGo"; target = m[1] || ""; }
      const who = actorById(crisis.actorId), full = who ? Survival.actorName(who).toLowerCase() : "";
      if (choice && (!target || ["them", "him", "her"].includes(target) || (full && (target === full || target === full.split(" ")[0])))) {
        D.add("you", "> " + text);
        answerCrisis(choice);
        return true;
      }
    }
    const names = companions().map(a => Survival.actorName(a));
    const parsed = Intent.parseProposal(text, names);
    if (!parsed) return false;
    if (parsed.ration) { D.add("you", "> " + text); setRationFromText(parsed.ration); return true; }
    // "everyone gather stones": the same proposal to each living companion, each answering for themselves.
    if (parsed.all) {
      const crew = companions();
      if (!crew.length) return false;
      if (parsed.split) { shareOut(parsed.split); return true; }
      for (const a of crew) propose(a, parsed.proposal, text.replace(/^(?:(?:ask|tell|get) )?(?:everyone|everybody|all of you|all)(?: to)?[, ]*/i, ""), false);
      return true;
    }
    const actor = companions().find(a => Survival.actorName(a) === parsed.who) || companions()[0];
    if (!actor || !parsed.proposal) return false;
    propose(actor, parsed.proposal, text.replace(/^[^,]+,\s*/, ""), false);
    return true;
  }

  // Menu entry: straight to the newcomer if one waits alone, else the sheet.
  function openParty() {
    const data = partyData();
    if (data.newcomer && !data.actors.some(a => !a.hero && a.alive)) return openArrival();
    openActor((data.actors.find(a => !a.hero && a.alive) || data.actors[0]).id);
  }

  return { openPicker, drawParty, openArrival, openActor, openTalk, openParty, openRescue, openRaft, openCrisis, handleText };
}
