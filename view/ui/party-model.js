// Party UI view-model (plan.md Companion C5): the pure decisions behind the
// candidate picker, party strip, actor sheet and dialogue panel — selection
// limits, chip text, proposal wording and outcome lines. No DOM, no engine:
// the app passes plain data in (Hud.party, candidate cards) and the view
// (view/ui/party.js) draws what this returns. Unit-tested in tests/view/.

// One shirt/avatar colour per actor id, so a companion reads the same on the
// map, in the strip and on their sheet. The hero keeps the classic red.
export const COLOURS = ["#d9573f", "#3f7fd9", "#8a5fd0", "#2e9e6b", "#c9a83c"];
export const colourFor = id => COLOURS[Math.abs(Number.isInteger(id) ? id : 0) % COLOURS.length];
export const initialOf = name => (String(name || "?").trim()[0] || "?").toUpperCase();

// ---- Candidate picker ----
// Toggle one candidate in the selection. At the cap, picking a new face is a
// no-op (the view greys the rest); picking a chosen face frees the slot.
// Solo (an empty selection) is always allowed.
export function togglePick(selected, i, cap = 2) {
  const cur = Array.isArray(selected) ? selected : [];
  if (cur.includes(i)) return cur.filter(x => x !== i);
  return cur.length >= cap ? cur : [...cur, i];
}
export const pickFull = (selected, cap = 2) => (selected || []).length >= cap;
// The confirm button says exactly who washes ashore with you.
export function pickLabel(cards, selected) {
  const names = (selected || []).map(i => cards[i]?.name).filter(Boolean);
  return !names.length ? "Start solo" : "Start with " + names.join(" & ");
}
// One candidate card's blurb: background line plus trait names, plain text.
export const cardBlurb = card => card?.blurb || ""; // traits get their own line on the card

// ---- Party strip ----
// Chips for the living companions plus a waiting newcomer. A lone hero (and
// no newcomer) gives no chips at all, so the lone-hero UI stays identical.
export const STANCE_LABEL = { follow: "following", work: "working", guard: "guarding camp" };
export const STANCE_ICON = { follow: "follow", work: "hammer", guard: "guard" };
// Task label already carries its reason ("fishing — hungry"); never double it.
export const taskText = task => !task ? "" : task.reason && !task.label.includes(task.reason)
  ? task.label + " — " + task.reason : task.label;
export function chips(party) {
  const out = [];
  if (party?.crisis) out.push({ id: null, name: party.crisis.name, initial: "!",
    colour: "#c0392b", moodBand: null, stance: null, stanceIcon: "signal", crisis: true,
    taskText: (party.crisis.stage === "done" ? "stole supplies" : CRISIS_WORDS[party.crisis.kind].chip)
      + " · " + party.crisis.ticksLeft + "h — tap to answer", newcomer: false });
  if (party?.rescue) out.push({ id: null, name: "Rescue boat", initial: "!", colour: "#c9a83c",
    moodBand: null, stance: null, stanceIcon: "signal", rescue: true,
    taskText: "room for " + party.rescue.room + " · " + party.rescue.ticksLeft + "h left — choose who boards",
    newcomer: false });
  out.push(...(party?.actors || []).filter(a => !a.hero && a.alive).map(a => ({
    id: a.id, name: a.name, initial: initialOf(a.name), colour: colourFor(a.id),
    moodBand: a.moodBand, moodClass: ["low", "despairing"].includes(a.moodBand) ? "low" : ["hopeful", "elated"].includes(a.moodBand) ? "high" : "mid", stance: a.stance, stanceIcon: STANCE_ICON[a.stance] || "follow",
    taskText: (a.task ? taskText(a.task) : STANCE_LABEL[a.stance] || a.stance) + (a.queue?.length ? " · " + a.queue.length + " queued" : ""),
    progress: Number.isFinite(a.task?.progress) ? a.task.progress : null,
    newcomer: false
  })));
  if (party?.newcomer) out.push({
    id: null, name: party.newcomer.name, initial: initialOf(party.newcomer.name), colour: "#9db3a4",
    moodBand: null, stance: null, stanceIcon: "person", taskText: "waiting — tap to meet them", newcomer: true
  });
  return out;
}
export const hasPartyChrome = party => chips(party).length > 0;

// Party controls lock while a turn plays back / the AI thinks, and once the
// game is over — same rule as the main action buttons (#171). The app passes
// busy/over in; the view disables, the app handlers also refuse.
export const controlsOff = (busy, over) => !!(busy || over);

// ---- Dialogue ----
// The proposal buttons. `proposal` is the plain shape the engine's
// makeProposal/persuade take; the app fills in nothing else.
export const PROPOSALS = [
  { key: "follow", label: "Follow me", icon: "follow", proposal: { kind: "stance", stance: "follow" } },
  { key: "work", label: "Work on your own", icon: "hammer", proposal: { kind: "stance", stance: "work" } },
  { key: "guard", label: "Guard the camp", icon: "guard", proposal: { kind: "stance", stance: "guard" } },
  { key: "rest", label: "Rest", icon: "moon", proposal: { kind: "rest" } },
  { key: "share", label: "Share food", icon: "share", proposal: { kind: "share" } },
  { key: "split", label: "Split up", icon: "party", proposal: { kind: "split" } }
];
// Camp work the hero can hand out (todo #3): the same acts the typed orders
// cover (planning/intent-talk.js), grouped for the dialogue and group panels.
const order = (act, label, risk = 0.2) => ({ key: act, label, proposal: { kind: "do", act, risk } });
export const WORK_ORDERS = [
  { title: "Gather", orders: [order("chop", "Chop wood"), order("gather", "Gather stones"), order("dig", "Dig clay"),
    order("forage", "Forage"), order("fish", "Fish"), order("hunt", "Hunt", 0.45), order("fill", "Fetch water"),
    order("check", "Check the traps")] },
  { title: "Camp", orders: [order("fire", "Light a fire"), order("stoke", "Stoke the fire"), order("cook", "Cook"),
    order("dry", "Dry the food"), order("collect", "Collect the dried food")] },
  { title: "Build", orders: [order("shelter", "Build a shelter"), order("bed", "Make a bed"),
    order("rack", "Build a drying rack"), order("bench", "Build a workbench"), order("storage", "Dig a storage pit"),
    order("firepit", "Build a firepit"), order("hearth", "Build a hearth"), order("hut", "Build a hut"),
    order("expand", "Expand the shelter"), order("insulate", "Insulate the shelter"),
    order("garden", "Plant a garden"), order("lookout", "Build a lookout")] }
];
const WORK_WORDS = Object.fromEntries(WORK_ORDERS.flatMap(g => g.orders).map(o => [o.key, o.label.toLowerCase()]));
// A lined-up job as a row label.
export const jobLabel = e => {
  const text = e.kind === "rest" ? "rest" : proposalLabel(e);
  return text[0].toUpperCase() + text.slice(1);
};
// Only work and rest can wait in line; stances and sharing happen at once.
export const queueable = p => ["do", "go", "rest"].includes(p.kind);
export const SHARE_MAX = 6; // jobs picked at once for sharing out
// Sharing is one-to-one, so the whole-party panel leaves it out.
export const GROUP_PROPOSALS = PROPOSALS.filter(p => p.proposal.kind !== "share");

// How a proposal reads in a sentence, for counter-offers and log lines.
export function proposalLabel(p) {
  if (!p) return "that";
  if (p.kind === "stance") return { follow: "follow you", work: "work on their own", guard: "guard the camp" }[p.stance] || "change stance";
  if (p.kind === "rest") return "rest first";
  if (p.kind === "share") return "share their food with you";
  if (p.kind === "feed") return "eat first — you share your food with them";
  if (p.kind === "split") return "split up";
  if (p.kind === "join") return "camp at the edge first and decide later";
  if (p.kind === "do") return WORK_WORDS[p.act] || p.act || "do that";
  if (p.kind === "go") return "go to " + (p.to || "there");
  return p.kind;
}
// The outcome of a persuasion roll as one readable line. Reasons come from
// the engine; the counter-offer is named so it can be accepted as-is.
export function outcomeLine(name, result, original) {
  if (!result) return "";
  const why = result.reasons?.length ? " (" + result.reasons.join("; ") + ")" : "";
  if (result.outcome === "wait") return name + " has just answered — give them a moment and ask again later.";
  if (result.outcome === "queueFull") return name + "'s queue is full — clear a job first.";
  if (result.outcome === "accept") return name + (original?.queue ? " agrees to do it after." : " agrees.") + why;
  if (result.outcome === "counter") return name + " counters: " + proposalLabel(result.counter) +
    (original && proposalLabel(result.counter) === proposalLabel(original) ? ", but on their terms" : "") + "." + why;
  if (result.reaction) return outcomeLine(name, { ...result, reaction: "" }, original) + " " + result.reaction;
  if (result.outcome === "full") return "The party is full — there is no room for " + name + " just now.";
  if (result.outcome === "none") return "Nobody is waiting any more.";
  return name + " refuses." + why;
}
// How a newcomer is introduced, by where they came from.
export function arrivalLine(kind, name) {
  return kind === "wreck" ? name + " survived the wreck and has been living rough near it."
    : kind === "cave" ? name + " has been sheltering in the cave, alone."
    : name + " washed ashore in the storm and is still standing.";
}

// ---- Rationing and needs ----
export const RATIONS = [
  { key: "equal", label: "Equal shares" },
  { key: "need", label: "By need" },
  { key: "heroFirst", label: "Hero first" }
];
export const rationLabel = key => RATIONS.find(r => r.key === key)?.label || "Equal shares";
// Need rows for an actor sheet: health first, then the four needs, low flagged.
export function needRows(actor) {
  if (!actor) return [];
  const n = actor.needs || {};
  return [
    { label: "Health", pct: actor.max ? Math.round(actor.hp / actor.max * 100) : 0, text: actor.hp + "/" + actor.max },
    ...[["hunger", "Hunger"], ["thirst", "Thirst"], ["warmth", "Warmth"], ["energy", "Energy"]]
      .map(([k, label]) => ({ label, pct: Math.round(n[k] ?? 0), text: String(Math.round(n[k] ?? 0)) }))
  ].map(r => ({ ...r, low: r.pct < 30 }));
}
// Relation read for a companion sheet: labels, with the numbers kept small
// and honest beside them. Conduct is only ever a label (never a raw score).
export function relationRows(actor) {
  if (!actor || actor.hero) return [];
  return [
    { label: "Bond", text: (actor.bondLabel || "") + " (" + actor.bond + ")" },
    { label: "Respect", text: String(actor.respect) },
    { label: "Grievance", text: actor.grievance ? String(actor.grievance) : "none" },
    { label: "Mood", text: actor.moodBand + " (" + actor.mood + ")" },
    { label: "Stance", text: STANCE_LABEL[actor.stance] || actor.stance },
    { label: "Task", text: actor.task ? taskText(actor.task) : "nothing just now" }
  ];
}

// ---- Rescue boarding (C6): who boards the boat, within its room ----
// Default selection: everyone already at the signal point, hero first, up
// to the room — leaving someone is then a deliberate tap, not an accident.
export function defaultBoard(party) {
  const r = party?.rescue;
  if (!r) return [];
  return [...r.candidates].filter(c => c.here)
    .sort((a, b) => (b.hero - a.hero) || a.id - b.id).slice(0, r.room).map(c => c.id);
}
export const toggleBoard = (selected, id, room) => {
  const cur = Array.isArray(selected) ? selected : [];
  return cur.includes(id) ? cur.filter(x => x !== id) : cur.length >= room ? cur : [...cur, id];
};
export function rescueRows(party, selected) {
  const r = party?.rescue;
  if (!r) return [];
  return r.candidates.map(c => ({ ...c, selected: (selected || []).includes(c.id),
    note: c.here ? "at the signal point" : c.dist + " tiles away — gather first" }));
}
export function boardLabel(party, selected) {
  const names = rescueRows(party, selected).filter(c => c.selected).map(c => c.name);
  if (!names.length) return "Choose who boards";
  const left = rescueRows(party, selected).filter(c => !c.selected).map(c => c.name);
  return "Board: " + names.join(" & ") + (left.length ? " — leave " + left.join(" & ") : "");
}

// ---- Raft departure (M2) and conduct crisis (L3) ----
export const CRISIS_WORDS = {
  theft: { chip: "may steal", title: "Supplies at risk",
    text: n => n + " has been eyeing the stores and counting shares aloud. Left alone, supplies will go missing." },
  desertion: { chip: "may desert", title: "A companion may desert",
    text: n => n + " packs and repacks their bag and talks about the far side of the island. Left alone, they will desert with their own pack." },
  mutiny: { chip: "may mutiny", title: "Mutiny is brewing",
    text: n => n + " is gathering support against your leadership, openly now. Left alone, they may take over the party or leave with their supporters." }
};
export function crisisChoices(party) {
  const c = party?.crisis;
  if (!c) return [];
  return [
    { id: "confront", label: c.stage === "done" ? "Confront and demand it back" : "Confront them" },
    { id: "share", label: "Share your own supplies" },
    { id: "letGo", label: c.kind === "theft" ? "Let it go" : "Let them go" },
    { id: "later", label: "Not yet" }
  ];
}
export function raftRows(party, selected) {
  return (party?.raft?.candidates || []).map(c => ({ ...c,
    selected: (selected || []).includes(c.id),
    note: (c.here ? "at the raft" : c.dist + " tiles from the raft — gather first")
      + " · " + c.food + " food, " + c.water + " water in pack"
      + (c.bondLabel ? " · " + c.bondLabel : "") }));
}
export function defaultRaftBoard(party) {
  const r = party?.raft;
  if (!r) return [];
  return [...r.candidates].filter(c => c.here)
    .sort((a, b) => (b.hero - a.hero) || a.id - b.id).slice(0, r.capacity).map(c => c.id);
}
export const SUPPLY_CHOICES = [
  { value: 0, label: "No supplies" }, { value: 2, label: "Light (2 of each)" },
  { value: 4, label: "Full (4 of each)" }
];
export function raftLaunchLabel(party, selected) {
  const rows = raftRows(party, selected);
  const names = rows.filter(c => c.selected).map(c => c.name);
  if (!names.length) return "Choose who boards";
  const left = rows.filter(c => !c.selected).map(c => c.name);
  return "Launch: " + names.join(" & ") + (left.length ? " — leave " + left.join(" & ") : "");
}
