// Planner: looks past the current step. Two data tables drive it, so a new item or need is one entry, not new control flow.
//  MATERIALS (with each action's `bill`): what the rest of a plan will consume, gathered before setting out (not discovered at the far end).
//  NEEDS: what interrupts work (hunger, thirst, cold, exhaustion) and the step that deals with it.
// Pure logic, no DOM. survival.js hands in the few engine queries it uses (`q`).
(function () {
  "use strict";
  // Items gathered ahead (items.js `ahead`): the act that yields each and the kind of place it needs.
  const Items = typeof module !== "undefined" && module.exports ? require("./items.js") : globalThis.Items;
  const Mood = typeof module !== "undefined" && module.exports ? require("./mood.js") : globalThis.Mood;
  const MATERIALS = Object.fromEntries(Object.entries(Items).filter(([, it]) => it.ahead).map(([k, it]) => [k, { act: it.from, kind: it.ahead, risky: it.risky }]));
  // Materials to collect before carrying out `todo`: [{ item, total, redundant: [steps the trip makes unnecessary] }].
  // Only worth doing ahead when the step that needs it is reached after travelling, or several steps draw on it.
  function shortfalls(s, todo, q) {
    const out = [];
    for (const item of Object.keys(MATERIALS)) {
      if (MATERIALS[item].risky && !q.fit(s)) continue; // no hunting ahead for someone hurt or worn out; the step itself can still try
      let total = 0, away = false, users = 0, far = false;
      const tooled = new Set();
      const redundant = [];
      for (const st of todo) {
        if (st.act === MATERIALS[item].act && (!away || st.want)) break; // the plan already gathers it from here
        if (st.act === MATERIALS[item].act) { redundant.push(st); continue; }
        if (st.act === "goto" || q.travels(s, st.act, st)) away = true;
        let n = q.acts[st.act]?.bill?.(s, st, away, q)[item] || 0;
        if (item === "wood" && q.acts[st.act]?.tool === "spear" && !tooled.has("spear") && q.wantsSpear?.(s)) { n += q.WOOD.spear; tooled.add("spear"); } // one spear serves every hunt
        // A broken or nearly broken tool is remade or mended before its job, so its materials are gathered ahead too, once per tool.
        for (const { tool, cost } of q.toolWork?.(s, st.act) || []) if (!tooled.has(tool)) { tooled.add(tool); n += cost[item] || 0; }
        if (n) { total += n; users++; far = far || away; }
      }
      if (total > s.inv[item] && (far || users > 1) && q.hasNear(s, MATERIALS[item].kind)) out.push({ item, total, redundant });
    }
    return out;
  }
  // How hard is it to deal with a need right now? "ready" (in the pack or right here), "raw" (needs cooking), "find" (has to be looked for
  // or walked to) or "hard" (looked for at night, or with night coming, in cold or in a storm). The harder, the sooner he acts (`below`).
  const Ch = typeof module !== "undefined" && module.exports ? require("./character.js") : globalThis.Character;
  // Who he is moves those levels (points of the need; more = acts sooner). Temperament and background set the tone, a clever mind sees
  // night coming further off, days survived and lessons learned the hard way make him careful, and skill lets him cut it finer.
  const BACKGROUND_CAUTION = { survivalist: 5, office: -5 };
  const MAX_SEASONED = 5, LESSON = 8, PER_LEVEL = 1.5;
  const FLOOR = 22, CEILING = 80; // never so reckless that he waits for the penalties (under 20), never so careful that he does nothing
  const SKILL_FOR = { hunger: ["fishing", "hunting", "foraging"], warmth: ["firemaking"] }; // skills that make the need easier to meet
  const foresight = s => DUSK_AHEAD + ((s.char?.int ?? 3) - 3) + Math.max(0, (s.char?.intuition ?? 3) - 3); // hours ahead he thinks about the dark
  function caution(s, key, level) {
    const m = Ch.mods(s.char), seasoned = Math.min(MAX_SEASONED, Math.floor(s.time / (24 * 3)));
    const lesson = (s.lessons?.[key] || 0) >= Ch.lessonsNeeded(s.char) ? LESSON : 0;
    // Skill only matters when the thing still has to be found.
    const skill = level === "ready" || level === "raw" ? 0 : Math.max(0, ...(SKILL_FOR[key] || []).map(k => Ch.levelOf(s.xp?.[k])));
    return m.caution + (BACKGROUND_CAUTION[s.char?.bg] || 0) + seasoned + lesson - Math.round(skill * PER_LEVEL);
  }
  const limit = (s, need, level) => Math.max(FLOOR, Math.min(CEILING, need.below[level] + caution(s, need.key, level)));
  const temper = s => s.char?.traits?.includes("cautious") ? "Better safe than sorry. " : s.char?.traits?.includes("reckless") ? "I've pushed this as far as I dare. " : "";
  const harsh = (s, q) => q.isNight(s.time) || q.isNight(s.time + foresight(s)) || ["cold", "storm", "thunder", "heat"].includes(q.weather(s));
  const DUSK_AHEAD = 4; // hours: food is sorted out before dark, not after
  const away = (s, q) => harsh(s, q) ? "hard" : "find";
  const stocked = s => Object.keys(Items).some(k => Items[k].eat && s.inv[k] > 0);
  // Carried water (survival.js owns the state; the planner only reads it): capacity from the containers in the pack.
  const waterCap = s => Object.entries(Items).reduce((n, [k, it]) => n + (it.holds ? (s.inv?.[k] || 0) * it.holds : 0), 0);
  const carriedWater = s => (s.water?.clean > 0 ? s.water.clean : 0) + (s.water?.dirty > 0 ? s.water.dirty : 0);
  // Checked before each attempt at a piece of work.
  //  supply  how hard the need is to meet now          below  the level he reacts at, for each answer
  //  step    how to deal with it                       enough stop dealing with it
  //  takes   the act whose full time must still fit    fail   said when the work stops because of this need
  //  busy    goals that already deal with it           feeds  true if an act brings in what is missing
  const NEEDS = [
    { key: "thirst", below: { ready: 35, find: 50, hard: 60 }, enough: 50, supply: (s, q) => carriedWater(s) > 0 || q.within(s, "drink", 4) ? "ready" : away(s, q),
      busy: ["drink", "boil", "fill"], step: { act: "drink" }, say: "I'm getting thirsty, so I stop for a drink first.", fail: "I'm too thirsty to keep this up and there's no water I can get to." },
    { key: "hunger", below: { ready: 35, raw: 40, find: 50, hard: 65 }, enough: 50,
      supply: (s, q) => Object.keys(Items).some(k => Items[k].eat && !Items[k].eat.cooksTo && s.inv[k] > 0) ? "ready" : stocked(s) ? "raw" : away(s, q),
      busy: ["eat", "cook"], feeds: (s, act) => !stocked(s) && Object.values(Items).some(it => it.eat && it.from === act),
      step: { act: "eat" }, say: "I'm getting hungry, so I sort out some food first.", fail: "I'm too hungry to keep this up and I can't find anything to eat." },
    { key: "warmth", below: { ready: 25 }, enough: 26, step: { act: "fire" }, say: "I'm getting cold, so I warm up first.", skip: (s, q) => q.fireNear(s) },
    { key: "energy", below: { ready: 25, find: 30, hard: 40 }, enough: 40, supply: (s, q) => q.within(s, "shelter", 3) || q.within(s, "bed", 3) ? "ready" : away(s, q),
      takes: "sleep", step: { act: "sleep" }, say: "I'm worn out, so I rest before going on.", fail: "I'm too worn out to keep this up. I need to sleep." }
  ];
  // Work that can't wait is only interrupted at the normal limit: what gets him food or water, a fire or shelter against the cold, and the
  // wood for them.
  function essential(s, act, goal, q) {
    if (["eat", "cook", "drink", "boil", "fill"].includes(goal)) return true;
    if (goal === "sleep" && ["shelter", "bed", "chop", "forage", "fire"].includes(act)) return true; // the camp for the night cannot wait
    if (goal === "shelter" && harsh(s, q)) return true;
    if (goal === "fire" && (harsh(s, q) || s.warmth < 50)) return true;
    return act === "chop" && harsh(s, q) && !q.fireNear(s) && s.inv.wood < q.WOOD.fire + q.WOOD.shelter;
  }
  // Acts marked `labour` are hard enough that a need comes first. Eating, drinking, sleeping and the like are never interrupted.
  // Returns [{ need, below, giveUp, say }]: giveUp = the level under which the job is left if the need could not be met.
  function pressing(s, act, goal, q) {
    if (!q.acts[act]?.labour) return [];
    const out = [];
    for (const need of NEEDS) {
      if (need.busy?.includes(goal) || need.feeds?.(s, act) || need.skip?.(s, q)) continue;
      const level = essential(s, act, goal, q) ? "ready" : need.supply?.(s, q) || "ready", below = limit(s, need, level);
      // With help far off, he drops the job sooner than the usual "about to suffer".
      if (s[need.key] < below) out.push({ need, below, giveUp: level === "hard" ? limit(s, need, "find") : q.LOW, say: temper(s) + need.say });
    }
    return out;
  }

  // A camp before dark. A character who knows how (`q.builder`) puts up a shelter, lays a bed in it and lights a fire when night is coming and
  // he has none nearby, once a day, before carrying on with hard work. Returns { say, steps } or null. The steps are plain acts: whatever each needs
  // first (wood, leaves) is fetched by the act itself, and tiredness or hunger only make them slower and rougher, they do not stop it.
  const CAMP_SKIP = ["shelter", "bed", "sleep", "fire", "stoke", "eat", "cook", "drink", "boil", "fill", "treat", "wait", "goto"];
  function campDue(s, act, goal, q) {
    if (!q.acts[act]?.labour || CAMP_SKIP.includes(goal) || !q.builder(s) || s.campTry === q.dayNum(s.time) || q.home(s)) return null;
    if (q.isNight(s.time) || !q.isNight(s.time + foresight(s))) return null; // only as dusk draws in
    if (s.inv.wood < q.WOOD.shelter && !q.hasNear(s, "forest")) return null;
    const steps = [{ act: "shelter" }];
    if (q.knows(s, "bed") && (s.inv.leaves >= q.BED.leaves || q.hasNear(s, "forage"))) steps.push({ act: "bed" });
    steps.push({ act: "fire" });
    return { say: temper(s) + "Night is coming, so I put up a camp before it is dark.", steps };
  }

  // Dressing for cold and wet. What he owns goes on when it beats what he wears; in foul weather or once chilled he also makes a garment,
  // once a day, if the materials are in the pack or (leaves) near. Returns { say, steps, made } or null.
  const FOUL = ["drizzle", "rain", "storm", "thunder", "cold", "fog"], CHILLED = 40, DRESS_SKIP = ["make", "wear", "strip", "sleep"];
  const DRESS_ACTS = ["wear", "make", "strip"], URGENT = ["drink", "boil", "fill", "eat", "cook", "fire", "shelter"];
  function dressDue(s, act, goal, q) {
    if (!q.acts[act]?.labour || DRESS_SKIP.includes(goal)) return null;
    const chilled = s.warmth < CHILLED, foul = (FOUL.includes(q.weather(s)) || q.season?.(s) === "winter") && !q.sheltered(s); // winter itself is foul enough to dress for
    if (!chilled && !foul && !q.isNight(s.time) && !q.isNight(s.time + foresight(s))) return null;
    const G = q.GARMENTS, worth = k => G[k] ? (G[k].warm + G[k].rain) * (q.wearFactor?.(s, k) ?? 1) : 0, gain = k => worth(k) - worth(s.worn?.[G[k].slot]); // worn-thin clothes are worth half
    const best = list => list.filter(k => gain(k) > 1e-9).sort((a, b) => gain(b) - gain(a))[0];
    const own = best(s.gear || []);
    if (own) return { say: temper(s) + "I put on the " + G[own].name + " against the chill.", steps: [{ act: "wear", item: own }] };
    if ((!chilled && !foul) || s.dressTry === q.dayNum(s.time) || URGENT.includes(goal)) return null; // sewing waits while he is after water, food or cover
    const ready = k => Object.entries(G[k].make).every(([m, n]) => s.inv[m] >= n);
    const near = k => Object.entries(G[k].make).every(([m, n]) => s.inv[m] >= n || (m === "leaves" && q.hasNear(s, "forage")));
    const item = best(Object.keys(G).filter(k => G[k].make && !(s.gear || []).includes(k) && near(k) && (ready(k) || !G[k].make.hides)));
    return item ? { say: temper(s) + "I need better cover, so I make a " + G[item].name + ".", steps: [{ act: "make", item }], made: true } : null;
  }

  // Too hot in heavy clothes at a clear midday: take off the cap if that is enough, else change into something light or take the coat off.
  function coolDue(s, act, goal, q) {
    if (!q.acts[act]?.labour || DRESS_SKIP.includes(goal) || q.isNight(s.time) || !["clear", "calm", "heat"].includes(q.weather(s)) || s.warmth < 60 || !q.overheating(s)) return null;
    const G = q.GARMENTS, { body, head } = s.worn || {}, say = temper(s) + "It is too hot for this, so I dress lighter.";
    if (head && (G[body]?.warm || 0) < q.HEAVY) return { say, steps: [{ act: "strip", item: "head" }] };
    const light = (s.gear || []).filter(k => G[k].slot === "body" && G[k].warm + (G[head]?.warm || 0) < q.HEAVY).sort((a, b) => G[b].rain - G[a].rain)[0];
    return { say, steps: [light ? { act: "wear", item: light } : { act: "strip", item: "body" }] };
  }

  // Soaked through: dry off under a shelter he has close by, else (out of the rain) by a fire. In rain an open fire does not dry him,
  // so with no shelter in reach he builds one only when the wood is already in the pack. Returns { say, home, steps } or null.
  const SOAKED = 60, DRY = 25;
  function dryDue(s, act, goal, q) {
    if (!q.acts[act]?.labour || URGENT.includes(goal) || DRESS_SKIP.includes(goal) || s.wet < SOAKED) return null;
    const rain = ["drizzle", "rain", "storm", "thunder"].includes(q.weather(s)), covered = q.sheltered(s), say = temper(s) + "I'm soaked, so I dry off before going on.";
    const fire = !q.fireNear(s) && (s.inv.wood >= q.WOOD.fire || (!rain && q.hasNear(s, "forest"))) ? [{ act: "fire" }] : [];
    if (covered || q.home(s)) return { say, home: !covered, steps: s.inv.wood >= q.WOOD.fire ? fire : [] }; // he does not leave cover to fetch wood
    if (rain) return s.inv.wood >= q.WOOD.shelter ? { say, steps: [{ act: "shelter" }] } : null;
    return q.fireNear(s) || fire.length ? { say, steps: fire } : null;
  }

  // Wounds and sickness. Herbs in the pack are used before hard work. Without them, someone who knows herbs help looks for some when they grow
  // near (a few tries, once a day). He who knows about herbs also knows when a case is severe: one he cannot treat makes him leave the job, once a day (insisting goes on).
  const TRIES = 3, SEVERE = 2, HEALTH_SKIP = ["treat", "sleep", "eat", "cook", "drink", "boil", "fill"];
  function healthDue(s, act, goal, q) {
    if (!q.acts[act]?.labour || HEALTH_SKIP.includes(goal) || !(s.injury || s.illness)) return null;
    const what = s.injury >= s.illness ? "injury" : "illness", severe = Math.max(s.injury, s.illness) >= SEVERE;
    if (s.inv.herbs || s.inv.medicine) return { say: temper(s) + "I treat my " + what + " before going on.", tries: 0 };
    if (s.healTry === q.dayNum(s.time)) return null;
    const knows = q.knows(s, "treat"), tries = knows && q.hasNear(s, "forage") ? TRIES : 0;
    if (!knows || (!tries && !severe)) return null;
    return { say: tries ? temper(s) + "My " + what + " needs seeing to, so I look for herbs." : null, tries, fail: severe ? "My " + what + " is too bad to keep this up. I need herbs and rest." : null };
  }

  // A fire left behind on a long job. A burning fire a short walk away that is running low is fed before hard work, when it will be wanted
  // (cold, or night on the way) and he carries wood. Once a command. True or false.
  const FEED_RANGE = 6;
  function fireDue(s, act, goal, q) {
    if (!q.acts[act]?.labour || !q.acts[act].at || URGENT.includes(goal) || DRESS_SKIP.includes(goal) || s.inv.wood < q.WOOD.stoke) return false;
    if (s.warmth >= 60 && !["cold", "storm", "thunder"].includes(q.weather(s)) && !q.isNight(s.time) && !q.isNight(s.time + foresight(s))) return false;
    const gap = f => Math.abs(f.x - s.x) + Math.abs(f.y - s.y), live = (s.fires || []).filter(f => f.until > s.time);
    return !live.some(f => gap(f) <= 1) && live.some(f => gap(f) <= FEED_RANGE && f.until - s.time <= q.FIRE_LOW + gap(f));
  }

  // A fire before dark against night predators. From day 3 the engine rolls an encounter each night tick away from a fire
  // (survival.js predatorRisk: forest and swamp worst, shelter a quarter, raw food draws them); at dusk, or already dark,
  // with that risk at 1% a tick or more he lights a fire before carrying on with hard work, gathering the wood first.
  // Urgent goals go first, a storm in the open makes it futile, and sleep has its own prep for this. Once a command
  // (survival.js keeps the flag), so a fire that will not catch is not retried all evening.
  const PRED_SKIP = ["fire", "stoke", "sleep", "shelter", "bed", "eat", "cook", "drink", "boil", "fill", "treat", "wait", "goto", "light", "raft", "launch", "flash", "respects"];
  function predatorDue(s, act, goal, q) {
    if (!q.acts[act]?.labour || PRED_SKIP.includes(goal)) return null;
    if (!q.isNight(s.time) && !q.isNight(s.time + foresight(s))) return null; // only as dusk draws in, or after dark
    if ((q.predatorRisk?.(s) ?? 0) < 0.01) return null; // a fire already, the first two days, or sheltered open ground
    if (["storm", "thunder"].includes(q.weather(s)) && !q.sheltered(s)) return null; // no fire lights in a storm in the open
    const known = s.predators?.sign > 0 || s.predators?.met === true;
    if (s.inv.wood < q.WOOD.fire && !q.hasNear(s, "forest")) {
      // No wood for a campfire: a torch in the pack is a small fire in the hand (a quarter of the risk).
      return s.inv.torch > 0 && !(s.torchUntil > s.time)
        ? { say: temper(s) + "Something hunts after dark and I have no wood for a fire, so I light a torch.", steps: [{ act: "light" }] } : null;
    }
    return { say: temper(s) + (known ? "Something hunts after dark, so I light a fire before night." : "Night is coming, so I light a fire before it is dark."), steps: [{ act: "fire" }] };
  }

  // A surplus of raw food near a rack. Three or more raw portions, a rack a short walk away and no pressing hunger: he hangs the lot
  // to dry before it turns, rather than carrying it until it rots. Once a command (survival.js keeps the flag).
  const HANG_SKIP = ["dry", "collect", "rack", "eat", "cook", "sleep", "goto", "fill", "drink", "boil", "cure", "salt"], HANG_AT = 3, HANG_RANGE = 6;
  function hangDue(s, act, goal, q) {
    if (!q.acts[act]?.labour || HANG_SKIP.includes(goal) || s.hunger < 40) return null;
    const raw = Object.keys(Items).filter(k => Items[k].eat?.cooksTo).reduce((n, k) => n + (s.inv[k] || 0), 0);
    if (raw < HANG_AT) return null;
    // Salt in hand cures the surplus where he stands, and salted keeps far longer than dried: that comes first.
    if (s.inv.salt >= Math.ceil(raw / 3)) return { say: temper(s) + "I have more raw food than I need and salt to cure it, so I salt it before it turns.", steps: [{ act: "cure" }] };
    if (!q.within(s, "rack", HANG_RANGE)) return null;
    return { say: temper(s) + "I have more raw food than I need, so I hang it on the rack to dry.", steps: [{ act: "dry" }] };
  }

  // Carried water, kept topped up. Before a trip longer than TRIP steps he fills up while a source is still near (within
  // FILL_RANGE); passing a source before hard work, he refills in passing. Once a command either way (survival.js keeps the flag),
  // and only with room in the containers, so a full flask never detours and an empty-handed man never tries.
  const TRIP = 8, FILL_RANGE = 12, PASSING = 2, FILL_SKIP = ["fill", "drink", "boil", "goto", "sleep", "wait"];
  const room = s => waterCap(s) > carriedWater(s);
  function fillDue(s, st, q) {
    if (!st || ["fill", "drink", "boil", "sleep", "wait"].includes(st.act) || st.to === "water" || !room(s)) return null;
    if ((q.trip?.(s, st) || 0) <= TRIP) return null;
    if (!q.atWater?.(s) && !q.within(s, "drink", FILL_RANGE)) return null;
    return { say: temper(s) + "It is a long way, so I fill my containers before setting out.", steps: [{ act: "fill" }] };
  }
  function refillDue(s, act, goal, q) {
    if (!q.acts[act]?.labour || FILL_SKIP.includes(goal) || !room(s)) return null;
    if (!q.atWater?.(s) && !q.within(s, "drink", PASSING)) return null;
    return { say: temper(s) + "Water is right here, so I top up my containers.", steps: [{ act: "fill" }] };
  }

  // Tools kept in repair. Before a job that uses a known tool which is broken or nearly worn out, he gathers what it needs
  // and remakes or mends it first (the step's own prep does the gathering). Not when the job in hand is the making itself,
  // and not for a tool he has never had: that is ordered, or learned for the spear (wantsSpear in survival.js).
  const TOOL_SKIP = ["make", "repair", "spear", "gather", "bench"]; // building the bench itself never waits on a hammer mended at it
  function toolDue(s, act, goal, q) {
    if (!q.acts[act]?.labour || TOOL_SKIP.includes(goal) || TOOL_SKIP.includes(act)) return null;
    const work = q.toolWork?.(s, act) || [];
    if (!work.length) return null;
    const names = work.map(({ name, step }) => step.act === "repair" ? "mend my " + name : "make a new " + name);
    return { say: temper(s) + "Before that, I " + names.join(" and ") + ".", steps: work.map(w => w.step) };
  }

  // Tomorrow's sky, as he reads it (q.forecast is his guess, right only as often as his intuition allows). Before hard work, from
  // mid-morning on: fill containers before a heatwave, gather wood before a cold snap or a storm, and get a roof up before a
  // thunderstorm if he has none near. Once a command (survival.js keeps the flag); each prep stops once it is done, so no loop.
  const SKY_SKIP = ["fill", "drink", "boil", "chop", "shelter", "sleep", "eat", "cook", "treat", "wait", "goto", "fire"];
  function weatherDue(s, act, goal, q) {
    if (!q.acts[act]?.labour || SKY_SKIP.includes(goal) || s.time % 24 < 8 || !q.forecast) return null;
    const tomorrow = q.forecast(s);
    if (tomorrow === "heat" && room(s) && (q.atWater?.(s) || q.within(s, "drink", FILL_RANGE)))
      return { say: temper(s) + "The sky says heat tomorrow, so I fill my containers first.", steps: [{ act: "fill" }] };
    if (tomorrow === "thunder" && !q.sheltered(s) && !q.home?.(s) && (s.inv.wood >= q.WOOD.shelter || q.hasNear(s, "forest")))
      return { say: temper(s) + "Thunder is coming tomorrow, so I get a roof up first.", steps: [{ act: "shelter" }] };
    if (["cold", "storm", "thunder"].includes(tomorrow) && s.inv.wood < q.WOOD.shelter + q.WOOD.fire && q.hasNear(s, "forest"))
      return { say: temper(s) + "Bad weather tomorrow, so I gather wood while I can.", steps: [{ act: "chop", want: { item: "wood", n: q.WOOD.shelter + q.WOOD.fire, total: true } }] };
    return null;
  }

  // A trap left set while he goes hungry. A trap a short walk away (TRAP_RANGE) that has sat long enough to be worth checking
  // (TRAP_DUE ticks; the catch chance stops growing at a day) is checked before food is looked for some other way, when he is
  // hungry and has nothing ready to eat. Once a command (survival.js keeps the flag).
  const TRAP_SKIP = ["check", "set", "eat", "cook", "sleep", "goto", "drink", "boil", "fill"], TRAP_RANGE = 6, TRAP_DUE = 12, TRAP_HUNGRY = 50;
  function trapDue(s, act, goal, q) {
    if (!q.acts[act]?.labour || TRAP_SKIP.includes(goal) || s.hunger >= TRAP_HUNGRY) return null;
    if (Object.keys(Items).some(k => Items[k].eat && !Items[k].eat.cooksTo && s.inv[k] > 0)) return null; // ready food in the pack comes first
    if (q.dueTrapWithin ? !q.dueTrapWithin(s, TRAP_RANGE, TRAP_DUE) : !(s.traps || []).some(t => s.time - t.set >= TRAP_DUE) || !q.within(s, "trap", TRAP_RANGE)) return null;
    return { say: temper(s) + "I'm hungry, and a trap has been set a while, so I check it first.", steps: [{ act: "check" }] };
  }

  // Low mood, every need met: a comfort before hard work, once a command (survival.js keeps the flag), so
  // it can never loop or eat the day. A cooked meal first (variety well-feds him, mood.js), else a rest by
  // a fire already burning, else a fire lit for the purpose when the wood is in hand. Pressing needs,
  // urgent goals and a mood already comforted all skip it; the signal fire is left to the player (10 wood
  // is too dear to spend unasked).
  const COMFORT_SKIP = ["eat", "cook", "fire", "stoke", "wait", "sleep", "signal", "treat", "drink", "boil", "fill", "goto", "shelter", "bed", "raft", "launch", "flash", "respects"];
  function comfortDue(s, act, goal, q) {
    if (!q.acts[act]?.labour || COMFORT_SKIP.includes(goal) || Mood.moodOf(s) >= 40) return null;
    if (["hunger", "thirst", "warmth", "energy"].some(k => s[k] < 35)) return null; // a pressing need comes first
    const raw = Object.keys(Items).filter(k => Items[k].eat?.cooksTo).reduce((n, k) => n + (s.inv[k] || 0), 0);
    const ready = Object.keys(Items).filter(k => Items[k].eat && !Items[k].eat.cooksTo && s.inv[k] > 0);
    if (!Mood.has(s, "wellFed") && s.hunger < 85 && raw > 0 && (q.fireNear?.(s) || s.inv.wood >= q.WOOD.fire))
      return { say: temper(s) + "My spirits are low, so I cook a proper meal first.", steps: [{ act: "cook" }, { act: "eat" }] };
    if (!Mood.has(s, "wellFed") && s.hunger < 85 && ready.length >= 2)
      return { say: temper(s) + "My spirits are low, so I eat properly first.", steps: [{ act: "eat" }] };
    if (!Mood.has(s, "warmed") && q.fireNear?.(s))
      return { say: temper(s) + "My spirits are low, so I rest by the fire a while first.", steps: [{ act: "wait" }] };
    if (!Mood.has(s, "warmed") && s.inv.wood >= q.WOOD.fire && !["storm", "thunder"].includes(q.weather(s)))
      return { say: temper(s) + "My spirits are low, so I light a fire and rest by it first.", steps: [{ act: "fire" }, { act: "wait" }] };
    return null;
  }

  // Buildings kept in use, once a command (survival.js keeps the flag), each a short walk away at most:
  // hungry with nothing ready to eat, he fetches stored food or harvests a ripe plot before looking
  // elsewhere; with a surplus in the pack and a pit near, he stashes it to age slowly; an empty plot
  // and berries to spare, he plants. Building one unasked is never done: that is ordered.
  const BUILD_SKIP = ["stash", "retrieve", "plant", "harvest", "hut", "storage", "firepit", "hearth", "lookout", "garden", "bench", "dig", "climb", "eat", "cook", "sleep", "goto", "drink", "boil", "fill", "raft", "launch", "flash", "respects", "light", "salt", "cure"];
  const BUILD_RANGE = 6;
  function buildingDue(s, act, goal, q) {
    if (!q.acts[act]?.labour || BUILD_SKIP.includes(goal)) return null;
    const ready = Object.keys(Items).some(k => Items[k].eat && !Items[k].eat.cooksTo && s.inv[k] > 0);
    const stored = (s.stores || []).reduce((n, t) => n + Object.values(t.food || {}).reduce((m, list) => m + list.reduce((a, b) => a + b[0], 0), 0), 0);
    const ripe = (s.gardens || []).some(t => t.planted != null && s.time >= t.done);
    if (s.hunger < 50 && !ready && stored > 0 && q.within(s, "storage", BUILD_RANGE))
      return { say: temper(s) + "I'm hungry, and there is food in the storage pit, so I fetch it first.", steps: [{ act: "retrieve" }] };
    if (ripe && (s.hunger < 65 || (s.gardens || []).some(t => t.planted != null && s.time >= t.done + 72)) && q.within(s, "garden", BUILD_RANGE))
      return { say: temper(s) + "The berries in the garden are ripe, so I harvest them first.", steps: [{ act: "harvest" }] };
    const carried = Object.keys(Items).filter(k => Items[k].eat).reduce((n, k) => n + (s.inv[k] || 0), 0);
    const room = (s.stores || []).some(t => Object.values(t.food || {}).reduce((m, list) => m + list.reduce((a, b) => a + b[0], 0), 0) < 12);
    if (s.hunger >= 55 && carried >= 6 && room && q.within(s, "storage", BUILD_RANGE))
      return { say: temper(s) + "I have more food than I need, so I stash it in the pit where it keeps longer.", steps: [{ act: "stash" }] };
    if (s.hunger >= 50 && s.inv.berries >= 4 && (s.gardens || []).some(t => t.planted == null) && q.within(s, "garden", BUILD_RANGE))
      return { say: temper(s) + "The garden plot is empty and I have berries to spare, so I plant some first.", steps: [{ act: "plant" }] };
    return null;
  }

  // Putting food by before winter. In autumn a smaller surplus than hangDue/buildingDue wait for is salted,
  // hung or stashed before hard work: raw food from 2 portions (salt in hand first, else a rack in reach),
  // carried food from 4 into a storage pit with room. Once a command (survival.js keeps the flag), and only
  // in autumn, so the rest of the year the usual thresholds rule.
  const STOCK_SKIP = ["dry", "collect", "rack", "eat", "cook", "sleep", "goto", "fill", "drink", "boil", "cure", "salt", "stash", "retrieve"];
  function seasonDue(s, act, goal, q) {
    if (!q.acts[act]?.labour || STOCK_SKIP.includes(goal) || q.season?.(s) !== "autumn" || s.hunger < 40) return null;
    const raw = Object.keys(Items).filter(k => Items[k].eat?.cooksTo).reduce((n, k) => n + (s.inv[k] || 0), 0);
    if (raw >= 2 && s.inv.salt >= Math.ceil(raw / 3))
      return { say: temper(s) + "Winter is coming, so I salt this surplus while I can.", steps: [{ act: "cure" }] };
    if (raw >= 2 && q.within?.(s, "rack", HANG_RANGE))
      return { say: temper(s) + "Winter is coming, so I hang this surplus on the rack to dry.", steps: [{ act: "dry" }] };
    const carried = Object.keys(Items).filter(k => Items[k].eat).reduce((n, k) => n + (s.inv[k] || 0), 0);
    const room = (s.stores || []).some(t => Object.values(t.food || {}).reduce((m, list) => m + list.reduce((a, b) => a + b[0], 0), 0) < 12);
    if (carried >= 4 && room && q.within?.(s, "storage", BUILD_RANGE))
      return { say: temper(s) + "Winter is coming, so I stash this food in the pit where it keeps longer.", steps: [{ act: "stash" }] };
    return null;
  }

  // The dog, kept fed from the surplus and treated when badly hurt. He is fed only when the pack
  // holds at least four portions and the castaway himself is not hungry, so the planner never
  // starves the man for the dog; a wild dog is never fed unasked (taming is the player's choice).
  // Once a command (survival.js keeps the flag).
  const DOG_SKIP = ["feed", "eat", "cook", "sleep", "goto", "call", "stay", "treat", "drink", "boil", "fill"];
  function dogDue(s, act, goal, q) {
    if (!q.acts[act]?.labour || DOG_SKIP.includes(goal)) return null;
    const d = s.dog;
    if (!d || !["taming", "tamed"].includes(d.state) || !(d.hp > 0)) return null;
    const near = d.following || (q.within ? q.within(s, "dog", 6) : false);
    if (!near) return null;
    if (d.injury >= 2 && !s.injury && !s.illness && (s.inv.medicine > 0 || s.inv.herbs > 0))
      return { say: temper(s) + (d.name || "The dog") + " is badly hurt, so I treat him first.", steps: [{ act: "treat", item: "dog" }] };
    const portions = Object.keys(Items).filter(k => Items[k].eat).reduce((n, k) => n + (s.inv[k] || 0), 0);
    if (d.hunger < 35 && portions >= 4 && s.hunger >= 40)
      return { say: temper(s) + (d.name || "The dog") + " is hungry and I have food to spare, so I feed him.", steps: [{ act: "feed" }] };
    return null;
  }

  // A combined-ingredient recipe, once a command (survival.js keeps the flag), in two cases only,
  // so it can never eat the day or the last of the food: (1) he is ill and broth or herb tea can be
  // made from what is in the pack (remedy care; tea first when he is not hungry, soup when he is),
  // and no care is already on him; (2) spirits are low or hunger is coming on, the pack holds a
  // surplus (four or more portions, so the recipe never takes his last meal), a recipe's ingredients
  // are in hand, and a fire burns or wood for one is carried (trail mix needs neither). The meal is
  // cooked and eaten before hard work; pressing needs still interrupt everything else as usual.
  const RECIPE_SKIP = ["cook", "eat", "treat", "sleep", "goto", "drink", "boil", "fill", "wait", "raft", "launch", "flash", "respects"];
  // Ingredient sets mirrored from survival.js RECIPES (the planner cannot require survival.js: it requires the planner).
  const RECIPE_NEEDS = { stew: [{ meat: 1, berries: 1 }], soup: [{ fish: 1, herbs: 1 }, { crab: 1, herbs: 1 }],
    trailmix: [{ dried: 1, berries: 1 }], tea: [{ herbs: 1 }] };
  const recipeInHand = (s, k) => RECIPE_NEEDS[k].some(set => Object.entries(set).every(([m, n]) => (s.inv[m] || 0) >= n));
  function recipeDue(s, act, goal, q) {
    if (!q.acts[act]?.labour || RECIPE_SKIP.includes(goal)) return null;
    const fireReady = q.fireNear?.(s) || s.inv.wood >= q.WOOD.fire;
    const vessel = (s.inv.pot || 0) + (s.inv.flask || 0) > 0;
    const water = (s.water?.clean || 0) + (s.water?.dirty || 0) > 0 || q.atWater?.(s);
    if (s.illness > 0 && !(s.sick?.careUntil > s.time) && fireReady && vessel && water) {
      const remedy = s.hunger < 70 && recipeInHand(s, "soup") ? "soup" : recipeInHand(s, "tea") ? "tea" : recipeInHand(s, "soup") ? "soup" : null;
      if (remedy) return { say: temper(s) + "I'm ill, so I make " + (remedy === "tea" ? "herb tea" : "broth") + " first; it will do me good.",
        steps: [{ act: "cook", item: remedy }, { act: "eat", item: remedy }] };
    }
    if (Mood.has(s, "wellFed") || s.hunger >= 80) return null;
    if (!(Mood.moodOf(s) < 40 || s.hunger < 55)) return null;
    const portions = Object.keys(Items).filter(k => Items[k].eat).reduce((n, k) => n + (s.inv[k] || 0), 0);
    if (portions < 4) return null; // a surplus only: never his last meal, never the dog's share either
    const meal = fireReady && recipeInHand(s, "stew") ? "stew"
      : fireReady && vessel && water && recipeInHand(s, "soup") ? "soup"
      : recipeInHand(s, "trailmix") ? "trailmix" : null;
    if (!meal) return null;
    return { say: temper(s) + (Mood.moodOf(s) < 40 ? "My spirits are low and I have food to spare, so I cook a proper meal first."
      : "I'm getting hungry and I have food to spare, so I cook a proper meal first."),
      steps: [{ act: "cook", item: meal }, { act: "eat", item: meal }] };
  }

  const api = { recipeDue, dogDue, seasonDue, buildingDue, comfortDue, weatherDue, trapDue, predatorDue, fireDue, healthDue, DRY, coolDue, dryDue, hangDue, fillDue, refillDue, toolDue, MATERIALS, NEEDS, DRESS_ACTS, caution, limit, shortfalls, pressing, campDue, dressDue };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.Planner = api;
})();
