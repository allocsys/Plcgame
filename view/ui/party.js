import Icons from "../icons.js";
import { CRISIS_WORDS, GROUP_PROPOSALS, PROPOSALS, SHARE_MAX, WORK_ORDERS, RATIONS, SUPPLY_CHOICES, boardLabel, cardBlurb, chips, colourFor, crisisChoices, defaultBoard, defaultRaftBoard, initialOf, jobLabel, needRows, pickFull, pickLabel, proposalLabel, queueable, raftLaunchLabel, raftRows, relationRows, rescueRows, taskText, toggleBoard, togglePick } from "./party-model.js";
let __api;
// The party UI (plan.md Companion C5): candidate picker, arrival prompt,
// party strip, actor sheet with switcher, and the dialogue panel. Plain data
// in, callbacks out — every decision (selection limits, wording) lives in
// party-model.js and every rule in the engine; this file only draws.
// One dialog (#party-dlg) hosts picker/arrival/sheet/dialogue; the strip
// lives in the story sheet and is absent for a lone hero.
(function () {
  "use strict";
  const $ = s => document.querySelector(s);
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e };
  const btn = (label, cls, fn) => { const b = el("button", null, cls); b.type = "button"; if (label) b.append(label); b.onclick = fn; return b };
  const avatar = (name, colour, cls) => { const a = el("span", initialOf(name), "avatar" + (cls ? " " + cls : "")); a.style.background = colour; a.setAttribute("aria-hidden", "true"); return a };
  const iconBtn = (icon, label, cls, fn) => { const b = btn(null, cls, fn); b.append(Icons.el(icon), el("span", label)); return b };

  function open(title, ...kids) {
    $("#party-title").textContent = title;
    $("#party-body").replaceChildren(...kids);
    const d = $("#party-dlg");
    if (!d.open) d.showModal();
    $("#party-body").scrollTop = 0;
    requestAnimationFrame(() => { $("#party-body").scrollTop = 0 }); // focus must not scroll the tabs away
  }
  const close = () => { const d = $("#party-dlg"); if (d.open) d.close() };
  $("#party-x").onclick = close;
  $("#party-dlg").addEventListener("click", e => { if (e.target === e.currentTarget) close() });

  // A character card: avatar, name, age/background, blurb, stat row, traits.
  // Used by the picker (as a toggle button) and the arrival prompt (plain).
  function card(c, colour) {
    const head = el("div", null, "pcard-head");
    head.append(avatar(c.name, colour, "big"), (() => { const t = el("div"); t.append(el("b", c.name), el("small", c.age + " · " + c.bgName)); return t })());
    const stats = el("div", null, "pstats");
    for (const [label, v] of c.stats || []) { const s = el("span"); s.append(el("i", label), el("b", String(v))); stats.append(s) }
    const kids = [head, el("p", cardBlurb(c), "pblurb"), stats];
    if (c.traits?.length) kids.push(el("p", c.traits.join(" · "), "ptraits"));
    return kids;
  }

  // Candidate picker: tap up to `cap` faces, or none for solo. Confirm starts
  // the game; Cancel returns to hero creation (still open underneath).
  function picker(cards, cap, onConfirm) {
    let selected = [];
    const grid = el("div", null, "pgrid"), note = el("p", null, "pnote"), go = btn(null, "primary pgo", () => { close(); onConfirm(selected) });
    const draw = () => {
      grid.replaceChildren(...cards.map((c, i) => {
        const on = selected.includes(i), b = btn(null, "pcard" + (on ? " on" : ""), () => { selected = togglePick(selected, i, cap); draw() });
        b.setAttribute("aria-pressed", String(on));
        b.setAttribute("aria-label", (on ? "Unpick " : "Pick ") + c.name);
        if (!on && pickFull(selected, cap)) b.disabled = true;
        b.append(...card(c, colourFor(i + 1)), el("span", on ? "Coming with you" : "Tap to bring them", "ppick"));
        return b;
      }));
      note.textContent = "Pick up to " + cap + " to wash ashore with you — or start solo.";
      go.textContent = pickLabel(cards, selected);
    };
    draw();
    open("Your party", note, grid, (() => { const r = el("div", null, "row"); r.append(btn("Back", "", close), go); return r })());
  }

  // Arrival prompt: meet the newcomer, offer a place, turn them away, or
  // decide later (they wait; the strip chip reopens this). `outcome` is the
  // persuasion result line after an offer, shown in place.
  function arrival(view, hooks) {
    const kids = [el("p", view.line, "pnote"), (() => { const d = el("div", null, "pcard plain"); d.append(...card(view.card, "#9db3a4")); return d })()];
    if (view.outcome) kids.push(el("p", view.outcome, "poutcome"));
    const row = el("div", null, "row");
    if (view.joined) row.append(btn("Welcome aboard", "primary", close));
    else {
      const turn = btn("Turn away", "", hooks.onRefuse);
      turn.disabled = !!view.off;
      row.append(turn, btn("Later", "", close));
      if (view.counter) { // their counter can be accepted as-is (#169)
        const agree = btn("Agree: " + proposalLabel(view.counter), "primary", () => hooks.onAcceptCounter(view.counter));
        agree.disabled = !!view.off;
        row.append(agree);
      } else {
        const offer = btn(view.outcome ? "Offer again" : "Offer a place", "primary", hooks.onOffer);
        // Just refused/countered this tick: re-asking cannot change the
        // answer until time passes (#168); busy/over locks it too (#171).
        offer.disabled = !!view.off || !!view.askWait;
        if (view.askWait && !view.off) offer.title = "Give them a moment — ask again later";
        row.append(offer);
      }
    }
    kids.push(row);
    open(view.card.name + " is here", ...kids);
  }

  // Party strip in the story sheet: one chip per living companion (avatar,
  // name, mood, task and why, stance icon) plus a waiting newcomer. No chips,
  // no strip — a lone hero sees exactly the old UI. Redraws only on change,
  // so keyboard focus on a chip survives a ui() pass.
  let stripKey = "";
  function strip(party, hooks) {
    const list = chips(party), box = $("#party");
    const key = JSON.stringify(list) + (hooks.off ? "|off" : "");
    if (key === stripKey) return;
    stripKey = key;
    box.hidden = !list.length;
    box.replaceChildren(...list.map(c => {
      const b = btn(null, "pchip" + (c.newcomer || c.rescue || c.crisis ? " newcomer" : ""),
        () => c.crisis ? hooks.onCrisis() : c.rescue ? hooks.onRescue() : c.newcomer ? hooks.onNewcomer() : hooks.onActor(c.id));
      b.disabled = !!hooks.off;
      b.setAttribute("aria-label", c.rescue ? c.name + ", " + c.taskText
        : c.newcomer ? "Meet " + c.name + ", waiting" : c.name + ", " + c.taskText + ", mood " + c.moodBand);
      const t = el("span", null, "pchip-t");
      t.append(el("b", c.name), el("small", c.taskText));
      const av = el("span", null, "pav"); av.append(avatar(c.name, c.colour));
      if (Number.isFinite(c.progress)) { // circular progress around the avatar, matching the map ring
        const pr = el("i", null, "pring");
        pr.style.background = "conic-gradient(" + c.colour + " " + Math.round(c.progress * 360) + "deg, rgba(255,255,255,.18) 0)";
        av.append(pr);
      }
      if (c.moodClass) av.append(el("i", null, "pmood " + c.moodClass)); // mood as a dot; the sheet words it
      b.append(av, t, Icons.el(c.stanceIcon));
      return b;
    }));
  }

  const dl = rows => { const d = el("dl", null, "pdl"); for (const r of rows) { const w = el("div"); w.append(el("dt", r.label), el("dd", r.text)); d.append(w) } return d };
  function needs(actor) {
    const box = el("div", null, "pneeds");
    for (const r of needRows(actor)) {
      const row = el("div", null, "pneed" + (r.low ? " low" : "")), bar = el("span", null, "pbar"), fill = el("i");
      fill.style.width = Math.max(0, Math.min(100, r.pct)) + "%"; bar.append(fill);
      row.append(el("span", r.label), bar, el("b", r.text)); box.append(row);
    }
    return box;
  }
  const packLine = actor => {
    const items = (actor.pack || []).map(p => p.name + " ×" + p.n);
    const gear = [...(actor.gear || []), ...(actor.tools || []).map(t => t.name + " (" + t.uses + ")")];
    return [items.length ? "Pack: " + items.join(", ") : "Pack: empty",
      gear.length ? "Gear: " + gear.join(", ") : null].filter(Boolean).join(". ") + ".";
  };

  // Actor sheet with a switcher across the whole party (hero included, in the
  // same spirit as the character sheet), relation/conduct read, the ration
  // control, and a way into dialogue. view: { party, actor, card }.
  function sheet(view, hooks) {
    const { party, actor } = view;
    const tabs = el("div", null, "ptabs"); tabs.setAttribute("role", "tablist");
    for (const a of party.actors) {
      const b = btn(null, "ptab" + (a.id === actor.id ? " on" : "") + (a.alive ? "" : " dead"), () => hooks.onSwitch(a.id));
      b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(a.id === actor.id));
      b.append(avatar(a.name, colourFor(a.id)), el("span", a.hero ? a.name + " (you)"
        : a.name + (a.fate === "rescued" ? " — rescued" : a.fate === "deserted" ? " — deserted" : a.alive ? "" : " — dead")));
      tabs.append(b);
    }
    const kids = [tabs];
    if (party.newcomer) { const meet = iconBtn("person", party.newcomer.name + " is waiting — meet them", "pmeet", hooks.onNewcomer);
      meet.disabled = !!view.off; kids.push(meet); }
    const head = el("div", null, "pcard plain"); head.append(...card(view.card, colourFor(actor.id))); kids.push(head, needs(actor));
    if (!actor.hero && actor.alive) { const talk = iconBtn("talk", "Talk to " + actor.name, "primary ptalk", () => hooks.onTalk(actor.id));
      talk.disabled = !!view.off; kids.push(talk); }
    if (party.actors.filter(a => !a.hero && a.alive).length > 1) {
      const all = iconBtn("party", "Give everyone an order", "pmeet", hooks.onEveryone);
      all.disabled = !!view.off; kids.push(all);
    }
    if (!actor.hero && actor.alive) kids.push(...queueList(actor, !!view.off, hooks));
    if (!actor.hero) kids.push(dl(relationRows(actor)));
    else kids.push(el("p", "Mood: " + actor.moodBand + " (" + actor.mood + ").", "pnote"));
    kids.push(el("p", packLine(actor), "pnote"));
    if (party.actors.filter(a => a.alive).length > 1) {
      kids.push(el("h3", "How the party shares", "ph3"),
        el("p", (party.conductLine || "They read you as " + party.conduct + ".")
          + " Rations: " + RATIONS.find(r => r.key === party.ration)?.label.toLowerCase() + ".", "pnote"));
      const seg = el("div", null, "pseg"); seg.setAttribute("role", "group"); seg.setAttribute("aria-label", "Rationing policy");
      for (const r of RATIONS) {
        const b = btn(r.label, party.ration === r.key ? "on" : "", () => hooks.onRation(r.key));
        b.disabled = !!view.off;
        b.setAttribute("aria-pressed", String(party.ration === r.key)); seg.append(b);
      }
      kids.push(seg);
    }
    open(actor.hero ? "Your party" : actor.name, ...kids);
  }

  // "Do now" or "Add to queue" for the work and rest buttons below it.
  let lineUp = false;
  function modeToggle(disabled, extra = [], onChange) {
    const seg = el("div", null, "pseg"); seg.setAttribute("role", "group"); seg.setAttribute("aria-label", "When to do it");
    const buttons = [["Do now", false], ["Add to queue", true], ...extra].map(([label, value]) => {
      const b = btn(label, lineUp === value ? "on" : "", () => {
        lineUp = value; onChange?.();
        for (const [other, v] of buttons) { other.className = lineUp === v ? "on" : ""; other.setAttribute("aria-pressed", String(lineUp === v)) }
      });
      b.disabled = disabled; b.setAttribute("aria-pressed", String(lineUp === value));
      return [b, value];
    });
    seg.append(...buttons.map(([b]) => b));
    return seg;
  }
  const timed = onProposal => (proposal, label) =>
    onProposal(lineUp === true && queueable(proposal) ? { ...proposal, queue: true } : proposal, label);

  // The jobs lined up for a companion, with reorder, remove and clear.
  function queueList(actor, off, hooks) {
    const jobs = actor.queue || [];
    if (!jobs.length && !actor.order) return [];
    const list = el("ol", null, "pqueue");
    if (actor.order) { const li = el("li", null, "now"); li.append(el("span", "Next: " + jobLabel(actor.order))); list.append(li) }
    jobs.forEach((job, i) => {
      const li = el("li"), name = jobLabel(job);
      const act = (glyph, label, disabled, fn) => { const b = btn(glyph, "", fn); b.disabled = off || disabled; b.setAttribute("aria-label", label + " " + name); return b };
      li.append(el("span", name), act("↑", "Sooner:", i === 0, () => hooks.onQueueMove(i, -1)),
        act("↓", "Later:", i === jobs.length - 1, () => hooks.onQueueMove(i, 1)),
        act("✕", "Remove:", false, () => hooks.onQueueRemove(i)));
      list.append(li);
    });
    const out = [el("h3", "Work queue", "ph3"), list];
    if (jobs.length) { const clear = btn("Clear the queue", "pback", hooks.onQueueClear); clear.disabled = off; out.push(clear) }
    return out;
  }

  // Stance/rest buttons plus the camp work list (folded, so the panel stays
  // short on a phone), shared by the one-to-one and whole-party panels.
  function proposalGrid(proposals, disabled, onProposal) {
    const grid = el("div", null, "pprops");
    for (const p of proposals) {
      const b = iconBtn(p.icon, p.label, "pprop", () => onProposal(p.proposal, p.label));
      b.disabled = disabled; grid.append(b);
    }
    return grid;
  }
  let workOpen = false; // the list stays open across the repaint after an order
  function workList(disabled, onProposal, picking) {
    const box = el("details", null, "pwork");
    box.open = workOpen;
    box.ontoggle = () => { workOpen = box.open };
    box.append(el("summary", "Camp work"));
    for (const group of WORK_ORDERS) {
      const grid = el("div", null, "pprops");
      for (const o of group.orders) {
        const b = btn(o.label, "pprop", () => picking?.on() ? picking.toggle(o.key, b) : onProposal(o.proposal, o.label));
        picking?.track(o.key, b);
        b.disabled = disabled; grid.append(b);
      }
      box.append(el("h3", group.title, "ph3"), grid);
    }
    return box;
  }

  // Whole-party orders: the same proposal to each living companion, each
  // answering for themselves; counter-offers can be accepted one by one.
  // view: { names, outcomes, counters, off, askWait }.
  function everyone(view, hooks) {
    const disabled = !!view.off || !!view.askWait;
    // Share out: tap jobs to pick them, then send the list in one go.
    const picked = [], marks = new Map();
    const go = btn(null, "primary pgo", () => { if (picked.length) hooks.onShareOut([...picked]) });
    const draw = () => {
      const on = lineUp === "share";
      go.hidden = !on; go.disabled = disabled || !picked.length;
      go.textContent = picked.length ? "Share out " + picked.length + (picked.length === 1 ? " job" : " jobs") : "Pick jobs under Camp work";
      for (const [key, b] of marks) { const sel = on && picked.includes(key); b.classList.toggle("on", sel); b.setAttribute("aria-pressed", String(sel)) }
    };
    const picking = { on: () => lineUp === "share", track: (key, b) => marks.set(key, b),
      toggle: key => { const i = picked.indexOf(key); if (i >= 0) picked.splice(i, 1); else if (picked.length < SHARE_MAX) picked.push(key); draw() } };
    const work = workList(disabled, timed(hooks.onProposal), picking);
    const mode = modeToggle(disabled, [["Share out", "share"]], () => queueMicrotask(() => { if (lineUp === "share") work.open = true; draw() }));
    if (lineUp === "share") work.open = true;
    draw();
    const kids = [el("p", "Ask " + view.names.join(", ") + ". Each answers for themselves.", "pnote"),
      ...view.outcomes.map(line => el("p", line, "poutcome")),
      ...(view.askWait && !view.off ? [el("p", "They have just answered — give them a moment before asking again.", "pnote")] : []),
      mode, proposalGrid(GROUP_PROPOSALS, disabled, timed(hooks.onProposal)), go, work];
    for (const c of view.counters) {
      const agree = btn("Agree with " + c.name + ": " + proposalLabel(c.counter), "primary", () => hooks.onAcceptCounter(c));
      agree.disabled = !!view.off; kids.push(agree);
    }
    kids.push(btn("Back", "pback", hooks.onBack));
    open("Order everyone", ...kids);
  }

  // Dialogue panel: proposal buttons, a free-text line (routed through the
  // same proposal parser as typed commands), and the outcome — including a
  // counter-offer that can be accepted as-is. view: { actor, outcome, counter }.
  function dialogue(view, hooks) {
    const { actor } = view;
    const kids = [el("p", actor.name + " is " + (actor.task ? taskText(actor.task) : "waiting") +
      ". Mood " + actor.moodBand + ", bond " + (actor.bondLabel || actor.bond) + ".", "pnote")];
    if (actor.reaction) kids.push(el("p", actor.reaction, "poutcome")); // L2: how they read their leader
    if (view.outcome) kids.push(el("p", view.outcome, "poutcome"));
    if (lineUp === "share") lineUp = false;
    const disabled = !!view.off || !!actor.askWait; // #171 busy/over, #168 just answered
    if (actor.askWait && !view.off)
      kids.push(el("p", actor.name + " has just answered — give them a moment before asking again.", "pnote"));
    kids.push(modeToggle(disabled), proposalGrid(PROPOSALS, disabled, timed(hooks.onProposal)), workList(disabled, timed(hooks.onProposal)));
    const form = el("form", null, "ptalk-form"), input = el("input");
    input.placeholder = "Or say it: “" + actor.name + ", guard the camp”";
    input.setAttribute("aria-label", "Say something to " + actor.name);
    input.autocomplete = "off"; input.enterKeyHint = "send";
    input.disabled = !!view.off || !!actor.askWait;
    const say = btn("Say", "primary", null);
    say.disabled = !!view.off || !!actor.askWait;
    form.append(input, say);
    form.onsubmit = e => { e.preventDefault(); const v = input.value.trim(); if (v) { input.value = ""; hooks.onText(v) } };
    kids.push(form);
    if (view.counter) {
      const row = el("div", null, "row");
      const agree = btn("Agree: " + proposalLabel(view.counter), "primary", () => hooks.onAcceptCounter(view.counter));
      agree.disabled = !!view.off; // accepting their counter is not a re-ask (#168)
      row.append(btn("No, leave it", "", () => hooks.onDeclineCounter()), agree);
      kids.push(row);
    }
    kids.push(btn("Back to " + actor.name + "'s sheet", "pback", () => hooks.onBack(actor.id)));
    open("Talk to " + actor.name, ...kids);
  }

  // Rescue boarding (C6): the boat's room and window, who is at the signal
  // point, and the deliberate choice of who boards and who is left.
  function rescue(party, hooks) {
    const r = party.rescue;
    if (!r) return close();
    let selected = defaultBoard(party);
    const note = el("p", null, "pnote"), list = el("div", null, "pgrid"), go = btn(null, "primary pgo", () => hooks.onBoard(selected));
    const draw = () => {
      note.textContent = "The boat has room for " + r.room + " and will wait about " + r.ticksLeft
        + " more hours at the signal point. Who boards?";
      list.replaceChildren(...rescueRows(party, selected).map(c => {
        const on = c.selected, b = btn(null, "pcard" + (on ? " on" : ""), () => { selected = toggleBoard(selected, c.id, r.room); draw() });
        b.setAttribute("aria-pressed", String(on));
        if (!c.here || (!on && selected.length >= r.room)) b.disabled = true;
        const head = el("div", null, "pcard-head");
        head.append(avatar(c.name, colourFor(c.id), "big"),
          (() => { const t = el("div"); t.append(el("b", c.name + (c.hero ? " (you)" : "")), el("small", c.note)); return t })());
        b.append(head, el("span", on ? "Boarding" : c.here ? "Tap to board" : "Not here yet", "ppick"));
        return b;
      }));
      go.textContent = boardLabel(party, selected);
      go.disabled = !selected.length;
    };
    draw();
    const row = el("div", null, "row");
    row.append(btn("Wave it off", "", hooks.onWave), btn("Gather first", "", close));
    open("The rescue boat", note, list, go, row);
  }

  // Raft departure (M2): capacity, who is at the raft, supplies taken, and
  // the sea's odds — the deliberate choice, reusing the boarding cards.
  function raft(party, hooks) {
    const r = party.raft;
    if (!r) return close();
    let selected = defaultRaftBoard(party), supplies = 4;
    const note = el("p", null, "pnote"), list = el("div", null, "pgrid"),
      seg = el("div", null, "pseg"), go = btn(null, "primary pgo", () => hooks.onLaunch(selected, supplies));
    seg.setAttribute("role", "group"); seg.setAttribute("aria-label", "Supplies taken");
    const draw = () => {
      note.textContent = "The raft has room for " + r.capacity + " (hull " + r.hull + "/100). "
        + "In this " + r.weather + " weather the odds are about " + Math.round(r.odds * 100)
        + "% with your supplies; failure can lose people at sea. Companions may refuse a foul sea. Who boards?";
      list.replaceChildren(...raftRows(party, selected).map(c => {
        const on = c.selected, b = btn(null, "pcard" + (on ? " on" : ""),
          () => { selected = toggleBoard(selected, c.id, r.capacity); draw() });
        b.setAttribute("aria-pressed", String(on));
        if (!c.here || (!on && selected.length >= r.capacity)) b.disabled = true;
        const head = el("div", null, "pcard-head");
        head.append(avatar(c.name, colourFor(c.id), "big"),
          (() => { const t = el("div"); t.append(el("b", c.name + (c.hero ? " (you)" : "")), el("small", c.note)); return t })());
        b.append(head, el("span", on ? "Boarding" : c.here ? "Tap to board" : "Not here yet", "ppick"));
        return b;
      }));
      seg.replaceChildren(...SUPPLY_CHOICES.map(c => {
        const b = btn(c.label, supplies === c.value ? "on" : "", () => { supplies = c.value; draw() });
        b.setAttribute("aria-pressed", String(supplies === c.value));
        return b;
      }));
      go.textContent = raftLaunchLabel(party, selected);
      go.disabled = !selected.length;
    };
    draw();
    const row = el("div", null, "row");
    row.append(btn("Not yet", "", close));
    open("Launch the raft", note, list, seg, go, row);
  }

  // Conduct crisis (L3): the warning, the deadline, and the choice.
  function crisis(party, hooks) {
    const c = party.crisis;
    if (!c) return close();
    const words = CRISIS_WORDS[c.kind];
    const kids = [el("p", (c.stage === "done"
      ? c.name + " stole supplies from the party and does not deny it."
      : words.text(c.name))
      + " About " + c.ticksLeft + " hours remain before it is settled without you.", "pnote")];
    const grid = el("div", null, "pprops");
    for (const choice of crisisChoices(party))
      grid.append(btn(choice.label, "pprop", () => choice.id === "later" ? close() : hooks.onCrisisChoice(choice.id)));
    kids.push(grid);
    open(c.stage === "done" ? "The theft" : words.title, ...kids);
  }

  __api = { picker, arrival, strip, sheet, dialogue, everyone, rescue, raft, crisis, close };
})();
export default __api;
