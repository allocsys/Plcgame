// Turn helpers for the survival game: everything game.js does that needs no DOM, so the tests can cover it.
// Builds the prompt, turns the AI reply into a safe plan, turns engine events into log lines, validates saves.
// Loaded by index.html (global `Turn`) after survival.js and memory.js, and by the tests (CommonJS).
(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const Sv = node ? require("./survival.js") : globalThis.Survival;
  const Ch = node ? require("./character.js") : globalThis.Character;
  const Mem = node ? require("./memory.js") : globalThis.Memory;
  const Steps = node ? require("./steps.js") : globalThis.Steps;

  const SAVE_V = 7, MAX_LOG = 200, MAX_HIST = 60, MAX_SLOTS = 8, MAX_NAME = 30, MAX_FILE = 2e6, MAX_LEGACY = 5;
  // One step per old save format. v3 added the game's name, v4 the character, v5 the mode (normal or permadeath) and the earlier castaways,
  // v6 food batches in place of the fresh stamps (cleanState turns fresh[k] plus inv[k] into one batch), with drying racks,
  // v7 tools with uses in place of spear: true (a held spear migrates at full uses) and garment wear (cleanState fills both).
  const MIGRATIONS = { 2: v => ({ ...v, v: 3, name: "" }), 3: v => ({ ...v, v: 4, g: { ...v.g, char: null } }), 4: v => ({ ...v, v: 5, mode: "normal", legacy: [], g: { ...v.g, camps: [] } }), 5: v => ({ ...v, v: 6, g: { ...v.g, racks: [], drying: [] } }),
    6: v => ({ ...v, v: 7, g: { ...v.g, tools: { ...Sv.emptyTools(), spear: v.g?.spear === true ? Sv.TOOLS.spear.uses : null }, wear: {} } }) };
  function migrate(v) {
    while (v && typeof v === "object" && v.v !== SAVE_V && Object.hasOwn(MIGRATIONS, v.v)) v = MIGRATIONS[v.v](v);
    return v;
  }
  const str = (v, n) => typeof v === "string" ? v.trim().slice(0, n) : "";

  // ---- Prompt ----
  // The map is sent as text so the AI can pick real tiles: a column ruler, then one row per line with its y.
  function mapRows(world) {
    const w = world.rows[0].length, pad = n => String(n).padStart(2, "0");
    return "    " + Array.from({ length: w }, (_, i) => i % 10).join("") + "\n" + world.rows.map((r, y) => pad(y) + "  " + r).join("\n");
  }
  function system(world, mem) {
    const m = Mem.memoryText(Mem.cleanMemory(mem));
    return `You narrate and plan a survival game: a castaway alone on a wild island. The game ENGINE owns the map, the clock, every number and every dice roll. You never invent results, never move the player yourself and never contradict the STATE line.
The player only types what they want to do ("let's fish", "find shelter before dark"). You turn that intent into a short plan the engine can run, using only the ACTIONS below. The engine validates the plan, walks the route, rolls the chances and applies the results.
Reply with ONLY JSON: {"narration":"1-2 short paragraphs, max 90 words","route":[[x,y],...],"steps":[{"act":"fish"},...],"choices":["up to 3 short next commands"]}
- "route": up to ${Sv.MAX_ROUTE} waypoints (land tiles you pick from the MAP) the castaway walks through first; the engine finds the path between them. Use [] to stay where you are. Do NOT guess coordinates for water, forest or rocks: the engine itself walks to the nearest water before fish, drink and fill, to the nearest forest before chop (hunt goes to the nearest forest or animal), to a fire before cook, to the rocks before signal and to a found place (wreck, cave, spring) before search. To go somewhere on purpose use {"act":"goto","to":"${Sv.KINDS.join('|')}"}; use route waypoints only for a specific tile.
- "steps": up to ${Sv.MAX_STEPS} actions done in order after the walk, each {"act": name}; a step may also be {"act":"goto","x":n,"y":n} to walk mid-plan. Plan only what the intent needs; do not pad it. Keep the player alive: if a need is low, say so in the narration and put it first.
- The narration describes the attempt and the mood, written BEFORE the dice are rolled: never say whether something worked, never write numbers, items found, HP or damage. The engine shows the results itself.
- Only if the player's message starts with [OPENING]: route [] and steps [], narrate the arrival on the shore, and add "bible" (2 sentences: who the castaway is, how they were wrecked, the tone). Do not invent places that are not on the MAP.
- If the player's message starts with [STORY]: nothing to plan (route [] steps []). The engine has already shown what happened; write 1-2 sentences of mood for the listed moment, without stating outcomes or numbers.\n- Optional memory fields to keep the tale consistent: "memory": {"npcs":[{"name","note"}],"facts":["short fact"]} (ONLY new story facts, max 3; nothing about the map), and if the user message contains [SUMMARIZE] also "summary": at most 110 words that replace EARLIER EVENTS.
- STATE names the weather now (clear, calm clear, overcast, fog, drizzle, rain, heatwave, cold snap, storm or thunderstorm; it changes over a few hours) and the sky signs for tomorrow, which are the castaway's guess and can be wrong. Let it colour the narration and, when it is bad or coming, favour a shelter, a fire, wood or filled containers. The engine decides what it does: rain and storms burn open fires down faster, cold chills you, heat makes you thirsty and food turn faster, fog hides what is around you, lightning can hurt you in the open, and a storm stops you lighting a fire in the open until you have a shelter. Never change the weather.
- Escape is optional: a signal fire on the rocks (or a signal mirror flashed in clear daylight), seen by passing ships on 3 different days, brings rescue — never flash the mirror unasked; or a raft (parts at a workbench, assembled on the shore) can be launched to sail for rescue, at the sea's mercy. Never mention either unless the player asks about rescue, and never launch a raft unasked.
ACTIONS:
${Sv.menuText()}
MAP (x across, y down; G grass, F forest, S sand, R rocks, M swamp, H hills, W water; water cannot be walked on):
${mapRows(world)}
${m || "(no memory yet)"}`;
  }
  const who = c => c ? " CHARACTER: " + (c.name ? c.name + ", " : "") + c.age + ", " + Ch.BACKGROUNDS[c.bg].name.toLowerCase() + Object.entries(Ch.STATS).filter(([k]) => k === "int" || c[k] !== Ch.STAT.def).map(([k, d]) => ", " + d.name.toLowerCase() + " " + c[k] + "/5").join("") + (c.traits.length ? ", " + c.traits.map(k => Ch.TRAITS[k].name.toLowerCase()).join(", ") : "") + "." : "";
  const userMessage = (g, world, text, summarize) => "[STATE " + Sv.statusText(g, world) + who(g.char) + "]\nPLAYER: " + text + (summarize ? "\n[SUMMARIZE]" : "");

  // ---- Reading the reply ----
  // Take the first JSON object out of the reply. Throws if there is none or it does not parse.
  function parseReply(raw) {
    const t = String(raw || ""), a = t.indexOf("{"), b = t.lastIndexOf("}");
    if (a < 0 || b <= a) throw new Error("The AI did not answer with a plan");
    try { return JSON.parse(t.slice(a, b + 1)); } catch { throw new Error("The AI answer could not be read"); }
  }
  const cleanChoices = v => (Array.isArray(v) ? v : []).map(c => str(c, 60)).filter(Boolean).slice(0, 3);
  // Memory update proposed by the AI, cleaned with the same caps as a stored memory.
  const cleanUpdate = p => Mem.cleanMemory({ bible: p?.bible, npcs: p?.memory?.npcs, facts: p?.memory?.facts, summary: p?.summary });
  // One reply -> { plan, choices, update }. Everything the AI sent beyond this is dropped.
  function readReply(raw, world) {
    const p = parseReply(raw);
    return { plan: Sv.sanitizePlan(p, world), choices: cleanChoices(p.choices), update: cleanUpdate(p) };
  }

  // ---- Showing the result ----
  // Engine events -> log lines [class, text]. Classes match what sfx.js and style.css know: "dice ok", "dice no", "dice".
  function logLines(events) {
    const out = [];
    for (const ev of events || []) {
      if (ev.msg) out.push([ev.act === "journal" ? "n" : ev.act === "plan" ? "dice" : ev.act === "goto" ? (ev.ok ? "dice" : "dice no") : ev.ok ? "dice ok" : "dice no", ev.msg]);
      for (const n of ev.notes || []) out.push(["dice no", n]);
      for (const n of ev.gains || []) out.push(["dice ok", n]);
    }
    return out;
  }
  // Engine events -> playback steps for the UI: walk (along the trail), work (in place, with a progress bubble) and say (log lines).
  // walk and work carry the clock and vitals at both ends and a duration in ms; the whole playback is squeezed under PLAY_MAX_MS.
  const WORK = { forage: "Foraging", fish: "Fishing", hunt: "Hunting", chop: "Chopping wood", gather: "Gathering stones", drink: "Drinking", boil: "Boiling water", fill: "Filling containers", eat: "Eating", cook: "Cooking", fire: "Lighting a fire", stoke: "Stoking the fire", shelter: "Building a shelter", sleep: "Sleeping", treat: "Treating", signal: "Signalling", flash: "Flashing the mirror", respects: "Paying respects", spear: "Carving a spear", bed: "Making a bed", rack: "Building a rack", dry: "Hanging food to dry", collect: "Collecting dried food", set: "Setting a trap", check: "Checking traps", search: "Searching", make: "Making", repair: "Mending", wear: "Dressing", strip: "Undressing", hut: "Building a hut", storage: "Digging a storage pit", stash: "Stashing food", retrieve: "Fetching stored food", firepit: "Building a firepit", hearth: "Upgrading the fireplace", lookout: "Building a lookout", climb: "Climbing the lookout", garden: "Clearing a garden plot", plant: "Planting berries", harvest: "Harvesting berries", bench: "Building a workbench", dig: "Digging clay", salt: "Boiling seawater", cure: "Salting food", light: "Lighting a torch", raft: "Building the raft", launch: "Launching the raft", feed: "Feeding the dog", call: "Calling the dog", stay: "Telling the dog to stay", wait: "Waiting" };
  // Pacing: about 0.4 s per tile walked; work takes 1 s plus 0.8 s per hour of game time (a campfire, 3 hours, is about 3.4 s). One step is capped, and the
  // whole playback is squeezed under PLAY_MAX_MS when a plan is long (a tap on the world skips it anyway).
  const STEP_MS = 600, WALK_MAX_MS = 14000, WORK_BASE_MS = 2200, WORK_TICK_MS = 1700, WORK_MAX_MS = 14000, PLAY_MAX_MS = 150000;
  // The Pace setting scales every walk and job (Slow, Normal, Fast).
  const PACE = { slow: 1.5, normal: 1, fast: 0.5 };
  // Gentle ease in and out for a walk (half way between linear and smoothstep), so the castaway sets off and arrives instead of gliding.
  const ease = p => { const q = Math.max(0, Math.min(1, p)); return q + (q * q * (3 - 2 * q) - q) * 0.5; };
  // Whether playback is skipped. The phone's reduce-motion setting is NOT a reason: walking and work are the game, not decoration (that setting only
  // drops the fades and the weather overlay, in the stylesheet). Skipped for ?fast, a hidden page, or no animation frames.
  const instantPlayback = ({ fast, frames, hidden } = {}) => !!fast || !frames || !!hidden;
  function timeline(events, trail, start, seed = 1, pace = "normal") {
    const k = PACE[pace] || 1;
    const out = [];
    let at = 0, t = start.t, v = start.v;
    for (const [n, ev] of (events || []).entries()) {
      const end = { t1: ev.t ?? t, v1: ev.v || v }, to = ev.at ?? at;
      if (to > at) out.push({ kind: "walk", trail: trail.slice(at, to + 1), t0: t, v0: v, ...end, predator: !!ev.predator, ms: Math.round(k * Math.min(WALK_MAX_MS, (to - at) * STEP_MS)) });
      else if (end.t1 > t) out.push({ kind: "work", act: ev.act, ...(ev.item ? { item: ev.item } : {}), label: WORK[ev.act] || "Resting", t0: t, v0: v, ...end, predator: !!ev.predator, ms: Math.round(k * Math.min(WORK_MAX_MS, WORK_BASE_MS + (end.t1 - t) * WORK_TICK_MS)), ok: !!ev.ok, stages: Steps.stagesFor(ev.act, { seed: seed * 31 + t * 7 + n, ticks: end.t1 - t, ok: !!ev.ok, label: WORK[ev.act] }) });
      at = to; t = end.t1; v = end.v1;
      const lines = logLines([ev]);
      if (lines.length) out.push({ kind: "say", lines });
    }
    const total = out.reduce((n, s) => n + (s.ms || 0), 0);
    if (total > PLAY_MAX_MS) for (const s of out) if (s.ms) s.ms = Math.round(s.ms * PLAY_MAX_MS / total);
    return out;
  }
  // The same events as one line for the AI's history, so the next turn knows what really happened.
  function outcome(events, g, world, max = 420) {
    const bits = [];
    for (const ev of events || []) { if (ev.msg) bits.push(ev.msg); for (const n of ev.notes || []) bits.push(n); }
    const body = bits.join(" ") || "nothing happened";
    return " [ENGINE: " + (body.length > max ? body.slice(0, max) + "..." : body) + " Now: " + Sv.statusText(g, world) + "]";
  }
  // A command the player gave without the AI (a tap): an act name ("fish"), {to: kind} or {x, y} for a walk. Returns a safe plan or null.
  function localPlan(cmd, world) {
    const step = typeof cmd === "string" ? { act: cmd } : cmd && typeof cmd === "object" ? { ...cmd, act: cmd.act || "goto" } : null;
    if (!step) return null;
    const plan = Sv.sanitizePlan({ steps: [step] }, world);
    return plan.steps.length ? plan : null;
  }
  // The pair of history messages for a local action, so the next AI turn knows what happened without an AI call now.
  const localHistory = (label, events, g, world) => [
    { role: "user", content: "PLAYER (tapped, no AI): " + str(label, 80) },
    { role: "assistant", content: outcome(events, g, world).trim() }
  ];
  const endText = (g, mode) => g.escaped ? (g.cause === "rescued by raft" ? "You sail beyond the horizon and a ship finds you. You are rescued!" : "A ship answers your signal fires. You are rescued!")
    : "You did not survive: you " + (g.cause || "died") + "." + (mode === "permadeath" ? " This castaway is gone for good." : "");

  // ---- Item menu ----
  // Tapping a pack item opens a small menu instead of acting at once: what you can do with it right now (and why not, when you cannot) and a
  // "Check" text about it. Each action's cmd goes straight to localPlan, so the menu can never offer something the engine would refuse to parse.
  const ITEM_NAMES = Object.fromEntries(Object.entries(Sv.ITEMS).map(([k, it]) => [k, it.name]));
  // How to get more of an item: [label, act, hint]. Always offered; the engine walks to the right place. Cooked food comes from cooking.
  const GATHER = Object.fromEntries(Object.entries(Sv.ITEMS).filter(([, it]) => it.from).map(([k, it]) => [k, [it.get[0], it.from === "make" || Sv.RECIPES[k] ? { act: it.from, item: k } : it.from, it.get[1]]]));
  const burning = g => (g.fires || []).some(f => f.until > g.time);
  function itemMenu(item, g, world) {
    if (!Object.hasOwn(ITEM_NAMES, item) || !g || !world) return null;
    const n = g.inv[item] || 0, W = Sv.WOOD, E = Sv.EAT, code = Sv.tile(world, g.x, g.y), acts = [], hungry = Sv.MAX_NEED - 5;
    const add = (label, cmd, hint, why, log) => acts.push({ label, cmd, hint, why: why || "", log: log || label.toLowerCase() });
    const lack = need => g.inv.wood < need ? "Needs " + need + " wood (you have " + g.inv.wood + ")" : "";
    const notHungry = g.hunger >= hungry ? "You are not hungry" : "";
    const hungerNow = " Right now your hunger is " + Sv.needLabel(Math.round(g.hunger)) + ".";
    const odds = r => Math.round(r * 10) + " in 10";
    const none = n < 1 ? "You have none" : "";
    const lack0 = need => n < need ? "Needs " + need + " (you have " + n + ")" : "";
    const buildWhy = (kind, hereBad) => { const d = Sv.BUILDINGS[kind], lacking = Object.entries(d.make).find(([m, c]) => Sv.buildHave(g.inv, m) < c);
      return lacking ? "Needs " + lacking[1] + " " + lacking[0] + " (you have " + Sv.buildHave(g.inv, lacking[0]) + (lacking[0] === "wood" ? ", planks count" : lacking[0] === "stones" ? ", bricks count" : "") + ")" : hereBad || ""; };
    // A tool's menu entry: make it, remake it, or mend it, with the bench lock named when it applies.
    const toolAdd = k => { const t = Sv.TOOLS[k], left = Sv.toolUses(g, k), mend = Sv.repairCost(g, k), benchWhy = t.bench && !Sv.benchHere(g) ? "Needs a workbench: stand at one" : "";
      if (mend) add("Mend your " + t.name, { act: "repair", item: k }, Object.entries(mend).map(([m, c]) => c + " " + m).join(", ") + "; " + left + " of " + t.uses + " uses left",
        Object.entries(mend).some(([m, c]) => g.inv[m] < c) ? "Needs " + Object.entries(mend).map(([m, c]) => c + " " + m).join(" and ") : benchWhy, "mend my " + t.name);
      else add((left === 0 ? "Remake a " : "Make a ") + t.name, { act: "make", item: k }, Object.entries(t.make).map(([m, c]) => c + " " + m).join(", ") + "; " + t.info + " (" + t.uses + " uses)",
        left > 0 ? "You already have one (" + left + " uses left)" : Object.entries(t.make).some(([m, c]) => g.inv[m] < c) ? "Needs " + Object.entries(t.make).map(([m, c]) => c + " " + m).join(" and ") : benchWhy, "make a " + t.name); };
    const buildAdd = kind => { const d = Sv.BUILDINGS[kind];
      const hereBad = kind === "hut" ? (Sv.hutHere(g) ? "You already have a hut here" : !Sv.sheltered(g) || Sv.caveHere(g, world) ? "Upgrade a shelter: build one here first" : "")
        : kind === "storage" ? (Sv.storeAt(g, g.x, g.y) ? "You already have a storage pit here" : (g.stores || []).length >= d.max ? "You cannot keep up more than " + d.max + " storage pits" : "")
        : kind === "firepit" ? (Sv.firepitAt(g, g.x, g.y) ? "You already have a firepit here" : (g.firepits || []).length >= d.max ? "You cannot keep up more than " + d.max + " firepits" : "")
        : kind === "lookout" ? (Sv.lookoutAt(g, g.x, g.y) ? "You already have a lookout here" : (g.lookouts || []).length >= d.max ? "You cannot keep up more than " + d.max + " lookouts" : "")
        : kind === "bench" ? (Sv.benchAt(g, g.x, g.y) ? "You already have a workbench here" : (g.benches || []).length >= d.max ? "You cannot keep up more than " + d.max + " workbenches" : "")
        : (Sv.gardenAt(g, g.x, g.y) ? "You already have a garden plot here" : (g.gardens || []).length >= d.max ? "You cannot keep up more than " + d.max + " garden plots" : "");
      add(kind === "hut" ? "Upgrade shelter to a hut" : "Build a " + d.name, kind,
        Object.entries(d.make).map(([m, c]) => c + " " + m).join(", ") + "; " + d.info, buildWhy(kind, hereBad), kind === "hut" ? "upgrade my shelter to a hut" : "build a " + d.name); };
    // A recipe this item goes into: offered on each ingredient's menu, refused with the reason.
    const recipeAdd = () => {
      for (const [k, d] of Object.entries(Sv.RECIPES)) {
        const sets = d.alt || [d.needs];
        if (!sets.some(set => item in set)) continue;
        const missing = Sv.recipeMissing(g, k);
        add((k === "tea" ? "Brew " : k === "trailmix" ? "Mix " : "Cook ") + d.name, { act: "cook", item: k }, d.info,
          missing.length ? "Needs " + missing.map(m => m.n + " more " + m.item).join(" and ")
            : d.vessel && !Sv.canBoil(g) ? "Needs a pot or bamboo flask to boil in"
            : d.water && !Sv.waterCarried(g) && !Sv.waterAt(g, world, g.x, g.y) ? "Needs water: carry some or stand by a source"
            : d.fire && !Sv.fireNear(g) ? "Needs a fire next to you" : "",
          (k === "tea" ? "brew " : "cook ") + d.name);
      }
    };
    let info = "";
    if (item === "wood") {
      add("Light a campfire", "fire", W.fire + " wood, burns " + Sv.FIRE_TICKS + " hours",
        lack(W.fire) || (code === "W" ? "You cannot light a fire on water" : Sv.fireNear(g) ? "A fire is already burning here" : ["storm", "thunder"].includes(Sv.weatherOf(g)) && !Sv.sheltered(g, world) ? "The storm snuffs out an open fire: shelter first" : ""));
      add("Stoke the fire", "stoke", W.stoke + " wood, " + Sv.STOKE_TICKS + " hours more (done by itself when a fire next to you runs low)",
        lack(W.stoke) || (burning(g) ? "" : "No fire is burning"));
      add("Build a shelter", "shelter", W.shelter + " wood, on this tile",
        lack(W.shelter) || (Sv.caveHere(g, world) ? "The cave already shelters you here" : Sv.sheltered(g) ? "You already have a shelter here" : code === "R" ? "The rocks are too hard to build on" : code === "M" ? "The swamp is too wet to build on" : ""));
      add("Build a drying rack", "rack", W.rack + " wood, on this tile; dried food keeps about ten days",
        lack(W.rack) || (Sv.rackAt(g, g.x, g.y) ? "You already have a rack here" : (g.racks || []).length >= Sv.MAX_RACKS ? "You cannot keep up more than " + Sv.MAX_RACKS + " racks" : code === "R" ? "The rocks are too hard to build on" : code === "M" ? "The swamp is too wet to build on" : ""));
      buildAdd("hut"); buildAdd("storage"); buildAdd("lookout"); buildAdd("garden"); buildAdd("bench");
      add("Light a signal fire", "signal", W.signal + " wood, walks to the rocks first, once a day",
        ["rain", "storm", "thunder"].includes(Sv.weatherOf(g)) ? "The rain would drown it" : g.signalDays.includes(Sv.dayNum(g.time)) ? "You already lit a signal today" : lack(W.signal));
      for (const k of ["snare", "fishtrap"]) { const d = Sv.TRAPS[k];
        add("Set a " + d.name, { act: "set", item: k }, Object.entries(d.make).map(([m, c]) => c + " " + m).join(", ") + "; " + d.info + " (" + d.uses + " checks)",
          Object.entries(d.make).some(([m, c]) => g.inv[m] < c) ? "Needs " + Object.entries(d.make).map(([m, c]) => c + " " + m).join(" and ") : Sv.trapAt(g, g.x, g.y) ? "You already have a trap here" : (g.traps || []).length >= Sv.MAX_TRAPS ? "You cannot keep up more than " + Sv.MAX_TRAPS + " traps" : "", "set a " + d.name); }
      if ((g.traps || []).length) add("Check traps", "check", "take any catch and reset; a catch left too long may be robbed", "", "check the traps");
      add("Carve a spear", "spear", W.spear + " wood, better fishing and hunting (" + Sv.TOOLS.spear.uses + " uses)",
        lack(W.spear) || (Sv.hasTool(g, "spear") ? "You already have a spear (" + Sv.toolUses(g, "spear") + " uses left)" : ""));
      info = "You carry " + n + " wood. A campfire takes " + W.fire + ", a shelter " + W.shelter + ", a drying rack " + W.rack + ", a spear " + W.spear + " and a signal fire " + W.signal + ". With leaves it also makes traps, and buildings: a hut upgrades a shelter (6 wood, 4 leaves, 1 hide), a storage pit keeps food at half ageing, a lookout spots places and weather, a garden plot grows berries, and a workbench (4 wood, 2 stones) is where advanced tools and arrows are made. A saw turns chopping into planks, which pay a building's wood share.";
    } else if (Sv.ITEMS[item].eat && !Sv.ITEMS[item].eat.cooksTo) {
      if (item === "cooked") add("Cook all raw food", "cook", "turns raw food into cooked food", Sv.raw(g) < 1 ? "You have nothing raw to cook" : burning(g) ? "" : "No fire is burning");
      if (item === "dried") add("Collect dried food", "collect", "take what has dried on the rack", (g.drying || []).some(d => g.time >= d.done) ? "" : (g.drying || []).length ? "Nothing on the rack is ready yet" : "Nothing is drying on a rack");
      add("Eat", { act: "eat", item }, "+" + E[item].gain + " hunger", none || notHungry, "eat " + ITEM_NAMES[item].toLowerCase());
      if (Sv.dogPresent(g)) add("Feed the dog", { act: "feed", item }, "one portion; wins trust, keeps him fed", none || (Sv.dogOf(g).hunger > 85 ? "The dog is full" : ""), "feed the dog " + item);
      add("Stash food in the pit", "stash", "ages at half rate in a storage pit", (g.stores || []).length ? none : "You need a storage pit first", "stash food in the pit");
      if (Sv.storedFood(g)) add("Fetch stored food", "retrieve", Sv.storedFood(g) + " portions in the pit", "", "retrieve food from the pit");
      if (item === "berries") {
        add("Plant berries", "plant", Sv.PLANT_BERRIES + " berries; ripe in about three days, harvest " + Sv.GARDEN_YIELD, (g.gardens || []).some(t => t.planted == null) ? (n < Sv.PLANT_BERRIES ? "Needs " + Sv.PLANT_BERRIES + " berries (you have " + n + ")" : "") : "You need an empty garden plot first", "plant berries");
        if ((g.gardens || []).some(t => Sv.gardenRipe(g, t))) add("Harvest the garden", "harvest", Sv.GARDEN_YIELD + " portions of berries", "", "harvest the garden");
      }
      recipeAdd();
      info = "You carry " + n + (item === "cooked" ? " cooked portions. " : " " + ITEM_NAMES[item].toLowerCase() + ". ") + "Each one restores " + E[item].gain + " hunger"
        + (Sv.ITEMS[item].eat.thirst ? " and " + Sv.ITEMS[item].eat.thirst + " thirst" : "") + (Sv.ITEMS[item].eat.warmth ? " and warms you" : "")
        + (Sv.ITEMS[item].eat.care ? ". It is a remedy: eaten while ill, rest does more good for a while" : "")
        + (Sv.ITEMS[item].eat.wellFed ? ". A proper meal: it leaves you well-fed" : "") + ""
        + (Sv.spoiled(g, item) ? ", but the oldest has sat too long and smells off." : " and is safe to eat.")
        + (item === "dried" ? " It keeps for about ten days." : item === "salted" ? " Salted, it keeps about twenty days: the longest store there is, and good raft provisions." : item === "cooked" ? " Cooked food turns after a couple of days; dried food keeps far longer." : item === "berries" ? " Berries keep about three days." : "")
        + hungerNow;
    } else if (Sv.ITEMS[item].eat) {
      // What the character knows about the risk: someone who knows raw food is dangerous gets the odds (and a warning about old stock);
      // anyone else can only judge by looks and smell.
      const know = Sv.knows(g, "cook"), risk = Sv.foodRisk(g, item), old = Sv.spoiled(g, item), turned = old ? " It has been in your pack for over a day and smells off." : "";
      add("Eat raw", { act: "eat", item }, "+" + E[item].gain + " hunger, " + (know ? odds(risk) + " chance of illness" : "you are not sure it is safe"), none || notHungry, "eat raw " + item);
      if (Sv.dogPresent(g)) add("Feed the dog", { act: "feed", item }, "one portion; wins trust, keeps him fed", none || (Sv.dogOf(g).hunger > 85 ? "The dog is full" : ""), "feed the dog " + item);
      add("Cook all raw food", "cook", "at a fire, then +" + E[Sv.ITEMS[item].eat.cooksTo].gain + " hunger each and safe", Sv.raw(g) < 1 ? "You have nothing raw to cook" : burning(g) ? "" : "No fire is burning");
      add("Hang to dry", "dry", "on a rack, about a day of dry weather; keeps about ten days dried", Sv.raw(g) < 1 ? "You have nothing raw to dry" : (g.racks || []).length ? "" : "You need a drying rack first");
      add("Salt it", "cure", "1 salt cures 3 portions; salted food keeps about twenty days", Sv.raw(g) < 1 ? "You have nothing raw to salt" : g.inv.salt >= Math.ceil(Sv.raw(g) / 3) ? "" : "Needs " + Math.ceil(Sv.raw(g) / 3) + " salt (you have " + g.inv.salt + "; boil seawater at the shore)", "salt the food");
      add("Stash food in the pit", "stash", "ages at half rate in a storage pit", (g.stores || []).length ? none : "You need a storage pit first", "stash food in the pit");
      recipeAdd();
      info = "You carry " + n + " raw " + item + ". Eaten raw it restores " + E[item].gain + " hunger, but " + (know ? "you know it can make you ill, about " + odds(risk) + " times." : "you cannot say whether it is safe.") + turned
        + " Cooked at a fire it is safe and restores " + E[Sv.ITEMS[item].eat.cooksTo].gain + ". Raw " + item + " rots after about " + Math.round(Sv.ITEMS[item].life.gone / 24) + " days; dried on a rack it keeps about ten, salted about twenty." + hungerNow;
    } else if (item === "leaves" || item === "hides" || item === "feathers") {
      const garments = Object.entries(Sv.GARMENTS).filter(([, d]) => d.make && d.make[item]);
      if (item === "leaves") {
        add("Make a bed", "bed", Sv.BED.leaves + " leaves, rest better on open ground",
          lack0(Sv.BED.leaves) || (Sv.bedHere(g) ? "You already have a bed here" : code === "R" ? "The rocks are too hard" : code === "M" ? "The swamp is too wet" : code === "W" ? "You cannot make a bed on water" : ""));
      }
      for (const [key, d] of garments) {
        const recipe = Object.entries(Sv.garmentMake(g, key)), lacking = recipe.find(([m, c]) => g.inv[m] < c);
        add("Make a " + d.name, { act: "make", item: key }, recipe.map(([m, c]) => c + " " + m).join(", ") + ", " + Math.round(d.warm * 100) + "% warmer, sheds " + Math.round(d.rain * 100) + "% of rain",
          (lacking ? "Needs " + lacking[1] + " " + lacking[0] + " (you have " + g.inv[lacking[0]] + ")" : "") || (g.worn[d.slot] === key || (g.gear || []).includes(key) ? "You already have a " + d.name : ""), "make a " + d.name);
      }
      if (item === "leaves") {
        const t = Sv.TOOLS.line, left = Sv.toolUses(g, "line"), mend = Sv.repairCost(g, "line");
        if (mend) add("Mend your fishing line", { act: "repair", item: "line" }, "2 leaves; " + left + " of " + t.uses + " uses left", lack0(2), "mend my fishing line");
        else add((left === 0 ? "Remake a " : "Make a ") + "fishing line", { act: "make", item: "line" }, "4 leaves, 1 wood; fishing is 15% likelier (" + t.uses + " uses)",
          left > 0 ? "You already have one (" + left + " uses left)" : lack0(4) || (g.inv.wood < 1 ? "Needs 1 wood (you have " + g.inv.wood + ")" : ""), "make a fishing line");
      }
      if (item === "leaves") { toolAdd("rod"); toolAdd("bow");
        add("Make rope", { act: "make", item: "rope" }, "4 leaves; lashes buildings (pays their leaf share) and raft parts", lack0(4), "make rope");
        add("Make a torch", { act: "make", item: "torch" }, "1 wood and 2 leaves; carried flame for the dark", lack0(2) || (g.inv.wood < 1 ? "Needs 1 wood (you have " + g.inv.wood + ")" : ""), "make a torch"); }
      if (item === "feathers") { toolAdd("needle"); add("Make arrows", { act: "make", item: "arrows" }, "1 wood and 1 feather make 3 arrows at a workbench", n < 1 || g.inv.wood < 1 ? "Needs 1 wood and 1 feather" : Sv.benchHere(g) ? "" : "Needs a workbench: stand at one", "make arrows"); }
      if (item === "leaves" || item === "hides") { buildAdd("hut"); if (item === "leaves") { buildAdd("lookout"); buildAdd("garden"); } }
      info = "You carry " + n + " " + item + ". " + (item === "feathers" ? "Feathers come from birds' nests and hunted birds; six of them and two leaves sew a feather cloak, warm and rain-shedding, one with leaves makes a sewing kit that halves garment costs, and one with wood fletches 3 arrows at a workbench. " : item === "leaves" ? "A bed of leaves makes sleeping on open ground bearable (a shelter already has a floor), twisted leaves make a fishing line, and leaves string a fishing rod or a bow at a workbench. " : "Hides come from deer, boar and goats. ")
        + "Garments keep the cold out and the rain off, and wear thin with work and foul weather; heavy ones are hot at midday.";
    } else if (Sv.ITEMS[item].holds) {
      const cap = Sv.waterCap(g), w = Sv.carried(g), know = Sv.knows(g, "boil"), risk = Sv.sickRisk(g, w.risk);
      add("Fill containers", "fill", "at the shore, the spring, in a swamp, or in rain", none || (cap > w.clean + w.dirty ? "" : "Your containers are already full"));
      add("Drink", "drink", "clean water first, then a source, then dirty", "");
      add("Boil carried water", { act: "drink", boil: true }, "at a fire; dirty water becomes clean", !w.dirty ? "You carry no dirty water" : Sv.canBoil(g) ? "" : "Needs a pot or bamboo flask: a shell cannot boil it", "boil water");
      info = "You carry " + n + " " + ITEM_NAMES[item].toLowerCase() + (n > 1 ? "s" : "") + ". It holds " + Sv.ITEMS[item].holds + " drink" + (Sv.ITEMS[item].holds > 1 ? "s" : "") + (Sv.ITEMS[item].boils ? " and can boil water over a fire. " : "; a shell carries water but cannot boil it. ")
        + "Right now you carry " + w.clean + " clean and " + w.dirty + " dirty of " + cap + " drinks. "
        + (w.dirty ? know ? "The dirty water can make you ill, about " + odds(risk) + " times, unless you boil it first." : "You cannot say whether the dirty water is safe; boiling it would settle it."
          : "Fill it at the shore or in a swamp and the water stays dirty until boiled; spring water and rain caught in it count clean.")
        + " Right now your thirst is " + Sv.needLabel(Math.round(g.thirst)) + ".";
    } else if (item === "bamboo") {
      add("Make a bamboo flask", { act: "make", item: "flask" }, "1 bamboo and 1 leaves; holds 2 drinks",
        g.inv.flask ? "You already have a bamboo flask" : lack0(1) || (g.inv.leaves < 1 ? "Needs 1 leaves (you have " + g.inv.leaves + ")" : ""), "make a flask");
      info = "You carry " + n + " bamboo. Foraging in the forest turns it up. A length of it, stopped with leaves, makes a flask that holds 2 drinks and can boil water over a fire.";
    } else if (item === "stones") {
      for (const k of ["axe", "knife", "hammer", "saw", "shovel", "mortar"]) toolAdd(k);
      add("Make a clay pot", { act: "make", item: "pot" }, "3 stones; holds 4 drinks", g.inv.pot ? "You already have a clay pot" : lack0(3), "make a clay pot");
      buildAdd("firepit"); buildAdd("storage"); buildAdd("bench");
      const held = Object.keys(Sv.TOOLS).filter(k => Sv.hasTool(g, k)).map(k => Sv.TOOLS[k].name + " (" + Sv.toolUses(g, k) + " uses left)");
      info = "You carry " + n + " stones. Four stones ring a firepit whose fires burn longer and light in a storm, stones line a storage pit, and 4 wood and 2 stones build a workbench. Knapped stone makes a stone axe (2 stones, 1 wood; chop brings in one more wood) and a stone knife (2 stones; a kill gives more meat and hides) by hand, and 3 stones make a clay pot. At a workbench, stone also makes a hammer (building two ticks faster), a saw (planks from chopping), a shovel (clay, faster digging) and a mortar (medicine from herbs). Tools wear out with use; mend one for about half its recipe before it breaks."
        + (held.length ? " You have a " + held.join(", a ") + "." : "");
    } else if (item === "herbs") {
      add("Treat wounds", "treat", "uses 1 medicine first, else 1 herb", none || (g.injury || g.illness ? "" : "You are not hurt or ill"));
      if (Sv.dogPresent(g) && Sv.dogOf(g).injury > 0) add("Treat the dog", { act: "treat", item: "dog" }, "binds his wound", none, "treat the dog");
      add("Make medicine", { act: "make", item: "medicine" }, "grind 2 herbs in a mortar; treats injury and illness together", n < 2 ? "Needs 2 herbs (you have " + n + ")" : Sv.hasTool(g, "mortar") ? "" : "Needs a mortar (made at a workbench)", "make medicine");
      recipeAdd();
      info = "You carry " + n + " herbs. Brewed with water in a pot or flask they make herb tea, a remedy for illness. One treats an injury or an illness; two ground in a mortar make medicine that treats both together. Foraging finds them, most often in swamps.";
    } else if (item === "planks") {
      buildAdd("hut"); buildAdd("storage"); buildAdd("lookout"); buildAdd("garden"); buildAdd("bench");
      add("Make raft parts", { act: "make", item: "raftpart" }, "2 planks, 1 rope and 2 wood at a workbench; 3 parts assemble a raft", n < 2 || g.inv.rope < 1 || g.inv.wood < 2 ? "Needs 2 planks, 1 rope and 2 wood" : Sv.benchHere(g) ? "" : "Needs a workbench: stand at one", "make raft parts");
      info = "You carry " + n + " planks, sawn while chopping with a saw. Planks pay the wood share of any building, and are spent before logs. With rope and wood at a workbench they also become raft parts.";
    } else if (item === "clay") {
      add("Make clay bricks", { act: "make", item: "bricks" }, "2 clay make 2 bricks; bricks pay the stone share of a building", n < 2 ? "Needs 2 clay (you have " + n + ")" : "", "make clay bricks");
      info = "You carry " + n + " clay, dug from a swamp or wet shore sand (a shovel digs faster and deeper). Two lumps shape into 2 bricks.";
    } else if (item === "bricks") {
      buildAdd("firepit"); buildAdd("storage"); buildAdd("bench");
      info = "You carry " + n + " clay bricks. Bricks pay the stone share of any building, and are spent before stones.";
    } else if (item === "arrows") {
      add("Make arrows", { act: "make", item: "arrows" }, "1 wood and 1 feather make 3 arrows at a workbench", g.inv.wood < 1 || g.inv.feathers < 1 ? "Needs 1 wood and 1 feather" : Sv.benchHere(g) ? "" : "Needs a workbench: stand at one", "make arrows");
      info = "You carry " + n + " arrows. With a bow, a hunt is likelier and nothing charges or bites: the shot is taken from a distance, one arrow a hunt.";
    } else if (item === "medicine") {
      add("Treat wounds", "treat", "uses 1 medicine: injury and illness together", none || (g.injury || g.illness ? "" : "You are not hurt or ill"));
      add("Make medicine", { act: "make", item: "medicine" }, "grind 2 herbs in a mortar", g.inv.herbs < 2 ? "Needs 2 herbs (you have " + g.inv.herbs + ")" : Sv.hasTool(g, "mortar") ? "" : "Needs a mortar (made at a workbench)", "make medicine");
      info = "You carry " + n + " medicine, ground from herbs in a mortar. One dose eases an injury and an illness together, better than a raw herb.";
    } else if (item === "rope") {
      add("Make raft parts", { act: "make", item: "raftpart" }, "2 planks, 1 rope and 2 wood at a workbench; 3 parts assemble a raft", n < 1 || g.inv.planks < 2 || g.inv.wood < 2 ? "Needs 2 planks, 1 rope and 2 wood" : Sv.benchHere(g) ? "" : "Needs a workbench: stand at one", "make raft parts");
      if (g.raft && g.raft.hull < 100) add("Mend the raft", "raft", "1 raft part and 1 rope at the raft", n < 1 || g.inv.raftpart < 1 ? "Needs 1 raft part and 1 rope" : "", "mend the raft");
      buildAdd("hut"); buildAdd("lookout"); buildAdd("garden");
      info = "You carry " + n + " rope, twisted from leaves. Rope lashes a building where leaves would bind (it pays the leaf share, spent first), and with planks and wood at a workbench it becomes raft parts.";
    } else if (item === "salt") {
      add("Salt raw food", "cure", "1 salt cures 3 portions; salted food keeps about twenty days", Sv.raw(g) < 1 ? "You have nothing raw to salt" : n >= Math.ceil(Sv.raw(g) / 3) ? "" : "Needs " + Math.ceil(Sv.raw(g) / 3) + " salt (you have " + n + ")", "salt the food");
      recipeAdd();
      info = "You carry " + n + " salt, boiled down from seawater in a clay pot at the shore. Rubbed into raw food it keeps it about twenty days, far longer than drying, with no rack or fire needed.";
    } else if (item === "torch") {
      add("Light a torch", "light", "carried flame for about 10 ticks: lights the dark, keeps predators mostly off, makes the cave safe", none || (Sv.torchLit(g) ? "A torch is already burning" : ""), "light a torch");
      add("Make a torch", { act: "make", item: "torch" }, "1 wood and 2 leaves", g.inv.wood < 1 || g.inv.leaves < 2 ? "Needs 1 wood and 2 leaves" : "", "make a torch");
      info = "You carry " + n + " torch" + (n > 1 ? "es" : "") + ". Lit, a torch is a small fire in the hand for about 10 ticks: work in the dark goes as by a fire, night predators keep mostly off, and the cave is safe to search. Rain, storm and sleep put it out." + (Sv.torchLit(g) ? " One burns now (" + (g.torchUntil - g.time) + " ticks left)." : "");
    } else if (item === "mirror") {
      add("Flash the mirror", "flash", "at a passing ship, clear daylight, from the rocks or a lookout; odds about " + Math.round(Sv.mirrorOdds(g) * 100) + "% in this sky",
        !Sv.mirrorSky(g) ? "Needs clear daylight (calm, clear or heat, not night)" : g.mirrorDay === Sv.dayNum(g.time) ? "Already flashed today" : g.signalDays.includes(Sv.dayNum(g.time)) ? "A ship already saw your signal today" : "", "flash the mirror");
      info = "You carry " + n + " signal mirror" + (n > 1 ? "s" : "") + ", a shell polished bright at a workbench. On a clear day when a ship passes, flash it from the rocks or a lookout: a seen flash counts like a seen signal fire, and three seen days bring rescue. " + Sv.shipHint(g).text;
    } else if (item === "raftpart") {
      add("Assemble the raft", "raft", Sv.RAFT_PARTS + " parts lashed together on the shore", g.raft ? "You already have a raft" : n < Sv.RAFT_PARTS ? "Needs " + Sv.RAFT_PARTS + " raft parts (you have " + n + ")" : "", "build a raft");
      if (g.raft) add("Launch the raft", "launch", "sail for rescue; odds about " + Math.round(Sv.raftOdds(g) * 100) + "% in this weather with what you carry", "", "launch the raft");
      info = "You carry " + n + " raft part" + (n > 1 ? "s" : "") + ", made at a workbench from planks, rope and wood. " + Sv.RAFT_PARTS + " parts assemble a raft on the shore; launching sails for rescue at the sea's mercy, where signal fires are the safe road.";
    } else info = "You carry " + n + " " + ITEM_NAMES[item].toLowerCase() + ".";
    const get = GATHER[item];
    if (get) add(get[0], get[1], get[2]);
    return { item, title: ITEM_NAMES[item], count: n, info, actions: acts };
  }

  // ---- Narration policy: the AI is called only when it adds story ----
  // Which story markers a state starts with: the terrain already seen and the last day whose nightfall was told.
  const startMarks = (g, world) => ({ seen: [Sv.tile(world, g.x, g.y)], nightDay: Sv.isNight(g.time) ? Sv.dayNum(g.time) : 0 });
  // Key moments since `before` (a copy of { injury, illness }): returns { list, seen, nightDay }.
  function moments(before, g, world, trail, marks) {
    const list = [], seen = [...marks.seen];
    let nightDay = marks.nightDay;
    for (const [x, y] of trail || []) {
      const code = Sv.tile(world, x, y);
      if (code && !seen.includes(code)) { seen.push(code); list.push("first time on " + Sv.TERRAIN[code].name); }
    }
    if (Sv.isNight(g.time) && nightDay !== Sv.dayNum(g.time)) { nightDay = Sv.dayNum(g.time); list.push("night falls"); }
    if (g.injury > before.injury) list.push("a new injury");
    if (before.dog && before.dog !== "tamed" && g.dog?.state === "tamed") list.push("the dog is tamed at last");
    if (before.dog && before.dog !== "dead" && g.dog?.state === "dead") list.push("the dog dies");
    if (g.illness > before.illness) list.push("falling ill");
    if (g.over) list.push(g.escaped ? "rescue at last" : "death");
    return { list, seen, nightDay };
  }
  // What the game says while a story or planning call is in flight, so it never looks stuck. Engine text, no extra AI call;
  // the animated dots are added by the UI. kind: "open" (first call), "plan" (free text sent to the AI) or "story" (flavour after a local act).
  const NEW_GROUND = { F: "Pushing into a new stretch of jungle", W: "Looking out over new water", S: "Checking out a new stretch of beach", R: "Picking a way over unfamiliar rocks", M: "Wading into the swamp", H: "Climbing into the hills", G: "Checking out the new view" };
  const IDLE = ["Taking in your surroundings", "Listening to the island", "Watching the light shift"];
  function thinkingLine(ctx, g, world) {
    const kind = ctx?.kind, list = ctx?.list || [];
    if (kind === "open") return "Coming to on the shore";
    if (kind === "plan") return "Thinking it through";
    const first = list.find(m => m.startsWith("first time on "));
    if (list.includes("death")) return "The island falls quiet";
    if (list.includes("rescue at last")) return "A sound carries over the water";
    if (list.includes("a new injury")) return "Checking the wound";
    if (list.includes("falling ill")) return "Feeling something turn in you";
    if (list.includes("night falls")) return "Night is closing in";
    if (first) { const code = Object.keys(Sv.TERRAIN).find(k => "first time on " + Sv.TERRAIN[k].name === first); return NEW_GROUND[code] || NEW_GROUND.G }
    if (g.warmth < 35) return "The cold is creeping in";
    if (Sv.isNight(g.time) && g.warmth < 55) return "The night is turning cold";
    if (Sv.overheating(g)) return "The heat is getting to you";
    if (g.thirst < 35) return "Your throat is dry";
    if (g.hunger < 35) return "Your stomach is growling";
    if (g.energy < 35) return "Your eyes are heavy";
    return IDLE[Math.abs(g.time | 0) % IDLE.length];
  }
  // The message for a story-only AI call: no plan wanted, just mood (and memory).
  const storyMessage = (g, world, list, summarize) => userMessage(g, world, "[STORY] " + (list.join(", ") || "carry on"), summarize);
  // Short flavour for routine events. It never states an outcome: the engine's own log lines do that.
  const FLAVOUR = {
    goto: ["The island watches you pass.", "Your footprints fill in behind you.", "Gulls wheel overhead as you walk."],
    forage: ["Leaves rustle under your hands.", "You comb through the undergrowth.", "Something small scurries away."],
    fish: ["The water laps quietly.", "You keep your eyes on the ripples.", "A breeze wrinkles the surface."],
    hunt: ["You move as softly as you can.", "A twig snaps somewhere ahead.", "You hold your breath and listen."],
    chop: ["The sound of work carries through the trees.", "Sap and salt hang in the air.", "Birds scatter at the noise."],
    gather: ["Stone knocks against stone.", "You test each one for an edge.", "Dust on your hands, weight in the pack."],
    drink: ["The water is cool on your lips.", "You kneel at the edge."],
    boil: ["Bubbles break the surface of the water.", "You wait for the water to roll."],
    fill: ["Water sloshes as it fills.", "You watch the level rise."],
    eat: ["You make the moment last.", "You sit and take stock."],
    cook: ["Smoke curls into the air.", "The smell of cooking drifts off."],
    fire: ["Dry twigs, patient hands.", "You shield the tinder from the wind."],
    stoke: ["Sparks climb as the new log catches.", "You nudge the embers back to life."],
    shelter: ["Branch by branch, a roof takes shape.", "You lash and lean and test."],
    sleep: ["The surf follows you into your dreams.", "You close your eyes to the sound of insects."],
    treat: ["You tend to yourself with care."],
    spear: ["You shave the point with a sharp stone."],
    signal: ["You look long at the empty horizon."],
    flash: ["Sunlight dances off the polished shell."],
    respects: ["The island is quiet at the cairn."],
    bed: ["You pile and flatten the leaves.", "Fern fronds make a soft layer."],
    rack: ["Poles and lashings, squared against the sky.", "The frame creaks, then holds."],
    dry: ["Strips sway in the breeze.", "Salt air and patience do the work."],
    collect: ["Dry, light, and keeping well.", "The rack gives up its store."],
    set: ["Cord, sticks and patience.", "The trap waits so he does not have to."],
    check: ["Quiet steps, held breath.", "He goes to see what the island left him."],
    search: ["Dust and old timber under your hands.", "You work through what is left, piece by piece."],
    make: ["You work the material with a sharp stone.", "Stitch by stitch it holds together."],
    repair: ["You bind and patch it back together.", "A little care buys it more life."],
    wear: ["You pull it on and shrug it into place."],
    strip: ["You peel it off and fold it away."],
    hut: ["Walls rise where a lean-to stood.", "A hide door, a thatched roof: home."],
    storage: ["Cool earth and a snug lid.", "The pit is dug and lined."],
    stash: ["Food put by for leaner days.", "The lid settles over the store."],
    retrieve: ["The pit gives up its store.", "Still good, down in the cool dark."],
    firepit: ["Stone on stone, a ring against the wind.", "A hearth that will hold a fire."],
    hearth: ["Clay and brick over the old ring.", "A fireplace that keeps the weather out."],
    lookout: ["Poles lashed against the sky.", "The island spreads out below."],
    climb: ["Wind in your face, the whole island below.", "You read the island from above."],
    garden: ["Turned soil and a stick fence.", "A little plot, waiting."],
    bench: ["A flat top, squared and steady.", "Room to work, at last."],
    dig: ["Wet earth under the nails.", "The clay comes up clean."],
    plant: ["Berries pressed into dark soil.", "Now rain and patience."],
    harvest: ["Ripe berries, warm from the sun.", "The plot pays back its planting."],
    salt: ["Steam, brine and patience.", "The pot boils down to white crystals."],
    cure: ["Salt worked into every cut.", "Food put by for leaner days."],
    light: ["Flame in hand against the dark.", "The torch spits and steadies."],
    raft: ["Lashing by lashing, a way off.", "Timbers bound against the sea."],
    launch: ["Surf, spray and open water.", "The island falls behind."],
    feed: ["A tail thumps the ground.", "Eager eyes watch your hand."],
    call: ["Paws patter somewhere close.", "A bark answers."],
    stay: ["He watches you, ears up.", "The camp keeps its guard."],
    wait: ["The tide creeps along the shore.", "Clouds drift by."]
  };
  function narrate(events, g, world, rng = Sv.seeded(world.seed + g.time)) {
    const done = (events || []).filter(e => FLAVOUR[e.act]);
    const act = (done.find(e => e.act !== "goto") || done[0])?.act;
    return act ? FLAVOUR[act][Math.floor(rng() * FLAVOUR[act].length)] : "";
  }

  // ---- Saves ----
  const cleanHistory = h => (Array.isArray(h) ? h : []).filter(m => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map(m => ({ role: m.role, content: m.content.slice(0, 2500) })).slice(-MAX_HIST);
  const cleanLog = l => (Array.isArray(l) ? l : []).filter(e => Array.isArray(e) && typeof e[0] === "string" && typeof e[1] === "string").map(e => [e[0].slice(0, 20), e[1].slice(0, 900)]).slice(-MAX_LOG);
  // ---- Permadeath and legacy ----
  // In a permadeath game a death is final: the save is locked (no commands, no reload to an earlier moment: only the one autosave exists).
  // A new castaway can then wash up on the same island days to months later and may find the old camp, its journal and its remains.
  const cleanLegacy = l => (Array.isArray(l) ? l : []).filter(r => r && typeof r === "object").slice(-MAX_LEGACY).map(r => ({
    name: str(r.name, 30), bg: Object.hasOwn(Ch.BACKGROUNDS, r.bg) ? r.bg : "castaway", age: Ch.clean({ age: r.age }).age,
    days: Number.isInteger(r.days) && r.days > 0 ? Math.min(r.days, 99999) : 1, cause: str(r.cause, 60) || "died", journal: (Array.isArray(r.journal) ? r.journal : []).map(t => str(t, 160)).filter(Boolean).slice(0, 6)
  }));
  const isLocked = save => !!save && save.mode === "permadeath" && !!save.g && save.g.over === true && save.g.escaped !== true;
  // What the next castaway can read in the dead one's journal: who they were, what they got good at, their last story lines. Built from the save, no AI.
  function journalOf(save) {
    const g = save.g, c = g.char, name = c.name || "a castaway";
    const head = ["I woke on the shore of this island. I am " + name + ", " + c.age + ", " + Ch.BACKGROUNDS[c.bg].name.toLowerCase() + "."];
    const best = Ch.SKILLS.map(k => [k, Ch.levelOf(g.xp?.[k])]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])[0];
    if (best) head.push("I have got good at " + best[0] + " (level " + best[1] + ").");
    const story = (save.log || []).filter(e => e[0] === "n").slice(-3).map(e => e[1].slice(0, 140));
    return [...head, ...story].slice(0, 5).concat("The last page is dated day " + Sv.dayNum(g.time) + ".");
  }
  const deathRecord = save => ({ name: save.g.char.name, bg: save.g.char.bg, age: save.g.char.age, days: Sv.dayNum(save.g.time), cause: save.g.cause || "died", journal: journalOf(save) });
  // How long the island waits: a few days, weeks or months. The exact number is rolled from the world, so the same death always gives the same gap.
  const GAPS = { days: [3, 9, "A few days later"], weeks: [14, 40, "Weeks later"], months: [60, 150, "Months later"] };
  function rollGap(kind, world, prev) {
    const [lo, hi] = GAPS[Object.hasOwn(GAPS, kind) ? kind : "weeks"];
    return lo + Math.floor(Sv.seeded((world.seed || 1) + (prev?.time || 0))() * (hi - lo + 1));
  }
  const gapText = days => days < 10 ? GAPS.days[2] : days < 60 ? GAPS.weeks[2] : GAPS.months[2];
  // A locked permadeath save + a new character -> the next save on the same island. Returns null if the save is not locked.
  function continueLegacy(save, char, gapDays) {
    if (!isLocked(save)) return null;
    const rec = deathRecord(save), g = Sv.legacyGame(save.world, char, save.g, gapDays, rec.journal);
    const days = Math.round((g.time - save.g.time) / Sv.DAY_LEN), who = rec.name || "A castaway";
    const past = who + " (" + Ch.BACKGROUNDS[rec.bg].name.toLowerCase() + ", age " + rec.age + ") lasted " + rec.days + " day" + (rec.days > 1 ? "s" : "") + " and " + rec.cause + "." + (save.mem?.summary ? " " + save.mem.summary : "");
    return {
      v: SAVE_V, name: "", mode: "permadeath", legacy: [...save.legacy, rec].slice(-MAX_LEGACY), world: save.world, g, ...startMarks(g, save.world),
      log: [...save.log, ["n", gapText(days) + ": day " + Sv.dayNum(g.time) + ". A new castaway washes ashore."]].slice(-MAX_LOG), h: [], mem: Mem.carry(save.mem, past), choices: []
    };
  }
  // The finds in a turn's events (camps found), and the facts they add to the story memory.
  const finds = events => (events || []).filter(e => e.act === "find" && (e.camp || e.site));
  const campFacts = list => list.filter(e => e.camp).map(e => ("Found the old camp of " + e.camp.who + ", who " + e.camp.cause + " on day " + e.camp.days + ".").slice(0, 120));
  // The lead a find leaves in the story memory: a camp's story, or what a site is good for.
  const findFacts = list => [...campFacts(list), ...list.filter(e => e.site && Sv.SITES[e.site]).map(e => Sv.SITES[e.site].lead.slice(0, 120))];

  // A fresh game from a seed: { v, world, g, log, h, mem, choices }.
  function fresh(seed, char, opts) {
    const world = Sv.genWorld(seed);
    const g = Sv.newGame(world, char);
    return { v: SAVE_V, name: "", mode: opts?.mode === "permadeath" ? "permadeath" : "normal", legacy: [], world, g, log: [], h: [], mem: Mem.emptyMem(), choices: [], ...startMarks(g, world) };
  }
  // Validate a stored save. Returns a safe save or null (then the caller starts a new game).
  function cleanSave(old) {
    const v = migrate(old);
    if (!v || typeof v !== "object" || v.v !== SAVE_V) return null;
    const world = Sv.cleanWorld(v.world);
    if (!world) return null;
    const g = Sv.cleanState(v.g, world), marks = startMarks(g, world);
    if (Array.isArray(v.seen)) marks.seen = [...new Set(v.seen.filter(c => Object.hasOwn(Sv.TERRAIN, c)))];
    if (Number.isInteger(v.nightDay)) marks.nightDay = v.nightDay;
    return { v: SAVE_V, name: str(v.name, MAX_NAME), mode: v.mode === "permadeath" ? "permadeath" : "normal", legacy: cleanLegacy(v.legacy), world, g, ...marks, log: cleanLog(v.log), h: cleanHistory(v.h), mem: Mem.cleanMemory(v.mem), choices: cleanChoices(v.choices) };
  }

  // ---- Named games and files ----
  // Stored slots: a list of saves, each with its own name. Anything unreadable is dropped.
  const cleanSlots = v => (Array.isArray(v) ? v : []).map(cleanSave).filter(s => s && s.name).slice(0, MAX_SLOTS);
  // Put a named game first, replacing one with the same name. Returns null when there is no room for a new one.
  function putSlot(slots, save) {
    const rest = slots.filter(s => s.name !== save.name);
    return !save.name || rest.length >= MAX_SLOTS ? null : [save, ...rest];
  }
  const exportSave = save => JSON.stringify({ app: "plcgame", save });
  // A file's text -> a safe save. Throws with a readable message.
  function importSave(text) {
    let v = null;
    if (typeof text === "string" && text.length <= MAX_FILE) try { v = JSON.parse(text); } catch { /* reported below */ }
    const save = v && v.app === "plcgame" ? cleanSave(v.save) : null;
    if (!save) throw new Error("That file is not a Castaway save.");
    return save;
  }

  const api = { stageAt: Steps.stageAt, ITEM_NAMES, itemMenu, MAX_SLOTS, MAX_NAME, cleanSlots, putSlot, exportSave, importSave, SAVE_V, MAX_LOG, MAX_HIST, mapRows, system, userMessage, parseReply, cleanChoices, cleanUpdate, readReply, logLines, timeline, PLAY_MAX_MS, PACE, STEP_MS, ease, instantPlayback, outcome, localPlan, localHistory, startMarks, moments, thinkingLine, storyMessage, narrate, endText, cleanHistory, cleanLog, fresh, cleanSave, cleanLegacy, isLocked, journalOf, deathRecord, GAPS, rollGap, gapText, continueLegacy, finds, campFacts, findFacts, MAX_LEGACY };
  if (node) module.exports = api; else globalThis.Turn = api;
})();
