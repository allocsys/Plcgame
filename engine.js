// Game rules engine: the code owns every number. The AI only describes intent.
// Loaded by index.html (global `Engine`) and by the tests (CommonJS).
(function () {
  "use strict";
  const STATS = ["STR", "DEX", "WIS", "CHA"];
  // Risk tier -> base DC and damage dice [count, sides].
  const TIERS = {
    trivial:  { dc: 8,  dmg: [1, 2] },
    easy:     { dc: 10, dmg: [1, 4] },
    moderate: { dc: 12, dmg: [1, 6] },
    hard:     { dc: 15, dmg: [2, 4] },
    deadly:   { dc: 18, dmg: [2, 6] }
  };
  const STAKES = ["harm", "loot", "heal", "none"];
  // DC modifier by terrain code (see map in game.js). Safer places are easier.
  const LOC = { V: -1, R: 0, F: 1, H: 1, M: 2, C: 2, W: 0, T: 3 };
  const LOOT = {
    V: ["Bread loaf", "Copper coin", "Herb bundle"], R: ["Traveler's coin", "Old map scrap", "Iron nail"],
    F: ["Wild herbs", "Mushroom", "Hunting knife"], H: ["Flint", "Eagle feather", "Goat cheese"],
    M: ["Silver coin", "Carved idol", "Rusty key"], C: ["Bone charm", "Glowing shard", "Old torch"],
    W: [], T: ["Ancient scroll", "Brass key", "Cracked lens"]
  };
  const MAX_INV = 8, LOOT_CHANCE = 0.7, MAX_HIT = 0.6; // one event never takes more than 60% of max HP

  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const roll = (sides, rng = Math.random) => 1 + Math.floor(rng() * sides);
  const rollDice = ([n, s], rng = Math.random) => { let t = 0; for (let i = 0; i < n; i++) t += roll(s, rng); return t; };

  // Clock: one tick per move, camp and rest. A day is 12 ticks and the last 4 are night, when checks are harder.
  const DAY_LEN = 12, NIGHT_FROM = 8, NIGHT_DC = 2, REST_TICKS = 4, CAMP_TICKS = 2, MAX_CAMPS = 3;
  const isNight = t => (t || 0) % DAY_LEN >= NIGHT_FROM;
  const dayNum = t => Math.floor((t || 0) / DAY_LEN) + 1;
  const dcFor = (tier, code, night = false) => clamp((TIERS[tier] || TIERS.moderate).dc + (LOC[code] || 0) + (night ? NIGHT_DC : 0), 5, 20);
  // Chance of success: natural 20 always succeeds, natural 1 always fails.
  const odds = (bonus, dc) => clamp(21 - (dc - bonus), 1, 19) / 20;
  const tierFromDc = dc => dc <= 9 ? "trivial" : dc <= 11 ? "easy" : dc <= 13 ? "moderate" : dc <= 16 ? "hard" : "deadly";

  // Items: engine-defined effects, looked up by lowercase name. Kinds: "heal" (eaten, restores HP), "light" (burns for
  // LIT_TICKS turns and removes the night penalty) and "gear" (equipped in a slot for a stat bonus). Anything else is flavour.
  const LIT_TICKS = 4, SLOTS = ["weapon", "charm"];
  const heal = hp => ({ kind: "heal", hp });
  const gear = (slot, stat, n) => ({ kind: "gear", slot, stat, n });
  const ITEMS = {
    "bread loaf": heal(3), "goat cheese": heal(3), "mushroom": heal(2), "herb bundle": heal(5), "wild herbs": heal(5),
    "torch": { kind: "light" }, "old torch": { kind: "light" },
    "rusty sword": gear("weapon", "STR", 1), "hunting knife": gear("weapon", "DEX", 1),
    "bone charm": gear("charm", "WIS", 1), "eagle feather": gear("charm", "DEX", 1), "silver locket": gear("charm", "CHA", 1)
  };
  const itemInfo = name => (typeof name === "string" && Object.hasOwn(ITEMS, name.toLowerCase())) ? ITEMS[name.toLowerCase()] : null;
  const itemTip = (name, equipped) => {
    const it = itemInfo(name);
    if (!it) return name;
    if (it.kind === "heal") return "Use: heal " + it.hp + " HP";
    if (it.kind === "light") return "Use: no night penalty for " + LIT_TICKS + " turns";
    return (equipped ? "Unequip" : "Equip") + " (" + it.slot + "): +" + it.n + " " + it.stat;
  };
  // Effective stat: base plus equipped gear.
  function statBonus(s, stat) {
    let n = s.st?.[stat] ?? 0;
    for (const slot of SLOTS) { const it = itemInfo(s.eq?.[slot]); if (it && it.kind === "gear" && it.stat === stat) n += it.n; }
    return n;
  }
  const lit = s => (s.lit || 0) > (s.time || 0);
  // Darkness: night without a burning torch. This is what makes checks and fights harder.
  const dark = s => isNight(s.time) && !lit(s);
  const drop = (s, name) => { const i = s.inv.indexOf(name); if (i >= 0) s.inv.splice(i, 1); };
  // Use or equip an item from the pack. Mutates state. Returns { ok, msg, hp? }. Not allowed during a fight.
  function useItem(s, name) {
    const it = itemInfo(name);
    if (s.over) return { ok: false, msg: "" };
    if (s.fight) return { ok: false, msg: "You cannot do that in a fight." };
    if (!it || !s.inv.includes(name)) return { ok: false, msg: "Nothing happens." };
    if (it.kind === "heal") {
      if (s.hp >= s.max) return { ok: false, msg: "You are already at full health." };
      const hp = Math.min(it.hp, s.max - s.hp);
      s.hp += hp; drop(s, name);
      return { ok: true, hp, msg: "You use " + name + ". +" + hp + " HP." };
    }
    if (it.kind === "light") {
      if (lit(s)) return { ok: false, msg: "A torch is already burning." };
      s.lit = (s.time || 0) + LIT_TICKS; drop(s, name);
      return { ok: true, msg: "You light the torch. It burns for " + LIT_TICKS + " turns." };
    }
    s.eq = s.eq || {};
    if (s.eq[it.slot] === name) { s.eq[it.slot] = null; return { ok: true, msg: "You unequip " + name + "." }; }
    s.eq[it.slot] = name;
    return { ok: true, msg: "You equip " + name + " (+" + it.n + " " + it.stat + ")." };
  }
  // Validate stored gear and torch (also used when loading a save). Old saves without gear start with the sword equipped.
  function cleanGear(s) {
    const inv = Array.isArray(s.inv) ? s.inv : [];
    const old = s.eq && typeof s.eq === "object" ? s.eq : { weapon: inv.includes("Rusty sword") ? "Rusty sword" : null };
    s.eq = {};
    for (const slot of SLOTS) {
      const n = old[slot], it = itemInfo(n);
      s.eq[slot] = it && it.kind === "gear" && it.slot === slot && inv.includes(n) ? n : null;
    }
    s.lit = Number.isInteger(s.lit) && s.lit > 0 ? Math.min(s.lit, (s.time || 0) + LIT_TICKS) : 0;
    return s;
  }

  const str = (v, n) => typeof v === "string" ? v.trim().slice(0, n) : "";
  const text = v => str(v && typeof v === "object" ? v.text : v, 300);
  const itemName = v => str(typeof v === "string" ? v.replace(/[^\p{L} '\-]/gu, "") : "", 24);

  // Story memory: scenario bible, NPCs, facts and a rolling summary. The AI proposes, the code merges with caps.
  const MAX_NPC = 8, MAX_FACT = 12;
  const emptyMem = () => ({ bible: "", npcs: [], facts: [], summary: "" });
  const clean = (v, n) => str(typeof v === "string" ? v : "", n);
  const cleanNpcs = v => (Array.isArray(v) ? v : []).map(n => ({ name: clean(n?.name, 24), note: clean(n?.note, 120) })).filter(n => n.name);
  const cleanFacts = v => (Array.isArray(v) ? v : []).map(f => clean(f, 120)).filter(Boolean);
  // Validate a stored memory object (also used when loading a save).
  function cleanMemory(m) {
    const o = m && typeof m === "object" ? m : {};
    return { bible: clean(o.bible, 600), npcs: cleanNpcs(o.npcs).slice(-MAX_NPC), facts: cleanFacts(o.facts).slice(-MAX_FACT), summary: clean(o.summary, 700) };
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
  const memoryText = m => [
    m.bible && "STORY BIBLE: " + m.bible,
    m.npcs.length && "NPCS: " + m.npcs.map(n => n.name + (n.note ? " (" + n.note + ")" : "")).join("; "),
    m.facts.length && "FACTS: " + m.facts.join("; "),
    m.summary && "EARLIER EVENTS: " + m.summary
  ].filter(Boolean).join("\n");

  // Reduce whatever the AI sent to a safe intent. Numbers (hp, dc, damage) and unrolled outcomes are dropped.
  function sanitize(raw) {
    const a = raw && typeof raw === "object" ? raw : {};
    const out = {
      narration: str(a.narration, 900),
      choices: (Array.isArray(a.choices) ? a.choices : []).map(c => str(c, 80)).filter(Boolean).slice(0, 4),
      check: null,
      encounter: null,
      standing: null,
      bible: clean(a.bible, 600),
      memory: { npcs: cleanNpcs(a.memory?.npcs), facts: cleanFacts(a.memory?.facts) },
      summary: clean(a.summary, 700)
    };
    const en = a.encounter;
    if (en && typeof en === "object") {
      const name = clean(en.name, 24);
      if (name) out.encounter = { name, tier: TIERS[en.tier] ? en.tier : "moderate" };
    }
    // Standing: the AI may only name a faction and a direction. Any size is reduced to one step; the engine decides if it counts.
    const sd = a.standing, fid = factionInfo(sd?.faction)?.id, sh = Math.sign(+sd?.shift);
    if (fid && sh) {
      out.standing = { faction: fid, shift: sh };
    }
    const c = a.check;
    if (c && typeof c === "object") {
      const stat = String(c.stat || "").toUpperCase();
      if (STATS.includes(stat)) {
        const dc = +c.dc;
        out.check = {
          stat,
          tier: TIERS[c.tier] ? c.tier : (Number.isFinite(dc) && c.dc != null ? tierFromDc(dc) : "moderate"),
          stakes: STAKES.includes(c.stakes) ? c.stakes : "harm",
          success: text(c.success), fail: text(c.fail), item: itemName(c.item)
        };
      }
    }
    return out;
  }

  function pickItem(suggested, code, rng) {
    if (suggested) return suggested;
    const t = LOOT[code] || [];
    return t.length ? t[Math.floor(rng() * t.length)] : null;
  }

  // Roll a check. Pure: returns the effects, mutates nothing (see apply).
  function resolve(check, state, ctx = {}, rng = Math.random) {
    const bonus = statBonus(state, check.stat) + (fenOn(state) ? FEN_HELP : 0), dc = clamp(dcFor(check.tier, ctx.code, ctx.night) + (Number.isInteger(ctx.rep) ? clamp(ctx.rep, -REP_DC, REP_DC) : 0), 5, 20);
    const d = roll(20, rng), total = d + bonus;
    const crit = d === 20 ? "success" : d === 1 ? "fail" : null;
    const ok = crit ? crit === "success" : total >= dc;
    let hp = 0, item = null;
    if (check.stakes === "harm" && !ok) {
      const dice = TIERS[check.tier].dmg, cap = Math.ceil(state.max * MAX_HIT);
      hp = -Math.min(cap, rollDice(dice, rng) + (crit === "fail" ? rollDice(dice, rng) : 0));
    } else if (check.stakes === "heal" && ok) {
      hp = rollDice([crit ? 2 : 1, 4], rng);
    } else if (check.stakes === "loot" && ok) {
      if (crit || rng() < LOOT_CHANCE) item = pickItem(check.item, ctx.code, rng);
    }
    return {
      stat: check.stat, tier: check.tier, stakes: check.stakes, fen: fenOn(state), d, bonus, total, dc, ok, crit, hp, item,
      odds: odds(bonus, dc), text: (ok ? check.success : check.fail) || (ok ? "You succeed." : "You fail.")
    };
  }

  // Companion Fen: a party member with his own HP. On his feet he adds FEN_HELP to every check and strikes in fights, and foes
  // may target him. At 0 HP he is down (out of action until you rest or visit a shrine); a critical hit that drops him kills him for good.
  const FEN_MAX = 12, FEN_HELP = 1, FEN_ATK = 2, FEN_AC = 11, FEN_TARGET = 1 / 3;
  const freshFen = () => ({ hp: FEN_MAX, max: FEN_MAX, gone: false });
  const fenOn = s => !!(s.fen && !s.fen.gone && s.fen.hp > 0);
  const fenHurt = s => !!(s.fen && !s.fen.gone && s.fen.hp < s.fen.max);
  const fenStatus = s => !s.fen ? "not travelling with the player" : s.fen.gone ? "lost (dead, never present again)"
    : s.fen.hp > 0 ? "with you, " + s.fen.hp + "/" + s.fen.max + " HP" : "down, wounded and unable to help until he rests";
  // Heal Fen by a share of his max HP (this also gets a downed Fen back on his feet). Returns the HP restored.
  function healFen(s, share) {
    if (!s.fen || s.fen.gone) return 0;
    const hp = Math.min(s.fen.max - s.fen.hp, Math.ceil(s.fen.max * share));
    s.fen.hp += hp;
    return hp;
  }
  // Validate a stored Fen (also used when loading a save). Old saves get a fresh Fen; a lost Fen stays lost.
  function cleanFen(s) {
    const f = s.fen && typeof s.fen === "object" ? s.fen : null;
    if (!f) { s.fen = freshFen(); return s; }
    s.fen = f.gone === true ? { hp: 0, max: FEN_MAX, gone: true }
      : { hp: Number.isInteger(f.hp) ? clamp(f.hp, 0, FEN_MAX) : FEN_MAX, max: FEN_MAX, gone: false };
    return s;
  }

  // Quest: reaching the Hollow Tower recovers the crown and ends the game. Returns true only the first time.
  function arrive(state, code) {
    if (code !== "T" || state.over) return false;
    state.won = state.over = true;
    return true;
  }

  // Resting: only in a village or at a camp you made. Heals a share of max HP and costs time (so night may fall).
  const here = s => s.x + "," + s.y;
  const restPlace = (s, code) => code === "V" ? "village" : (s.camps || []).includes(here(s)) ? "camp" : null;
  function rest(s, code) {
    const place = restPlace(s, code);
    if (s.over) return { ok: false, msg: "" };
    if (!place) return { ok: false, msg: "You can only rest in a village or at a camp. Make a camp first." };
    if (s.hp >= s.max && !fenHurt(s)) return { ok: false, msg: "You are already rested." };
    const share = place === "village" ? 0.5 : 0.25, hp = Math.min(s.max - s.hp, Math.ceil(s.max * share)), fen = healFen(s, share);
    s.hp += hp; s.time = (s.time || 0) + REST_TICKS;
    return { ok: true, hp, fen, place, msg: "You rest at the " + place + "." + (hp ? " +" + hp + " HP." : "") + (fen ? " Fen recovers " + fen + " HP." : "") };
  }
  function makeCamp(s, code) {
    s.camps = s.camps || [];
    if (s.over) return { ok: false, msg: "" };
    if (code === "V") return { ok: false, msg: "The village needs no camp." };
    if (s.camps.includes(here(s))) return { ok: false, msg: "You already have a camp here." };
    if (s.camps.length >= MAX_CAMPS) return { ok: false, msg: "You can keep at most " + MAX_CAMPS + " camps." };
    s.camps.push(here(s)); s.time = (s.time || 0) + CAMP_TICKS;
    return { ok: true, msg: "You make camp." };
  }

  // Apply a resolved check to the game state with clamps. Returns what actually changed.
  function apply(state, r) {
    const before = state.hp;
    state.hp = clamp(before + r.hp, 0, state.max);
    const fx = { hp: state.hp - before, added: null, blocked: null };
    if (r.item) {
      if (state.inv.includes(r.item)) fx.blocked = "You already carry " + r.item + ".";
      else if (state.inv.length >= MAX_INV) fx.blocked = "Your pack is full: " + r.item + " left behind.";
      else { state.inv.push(r.item); fx.added = r.item; }
    }
    return fx;
  }

  // Combat: the AI only names the enemy and its tier. The engine owns HP, attacks, defence and fleeing.
  // Enemy by tier: hp, attack bonus. Armour class is the tier DC; damage dice come from TIERS.
  const FOES = { trivial: { hp: 4, atk: 0 }, easy: { hp: 7, atk: 1 }, moderate: { hp: 11, atk: 2 }, hard: { hp: 16, atk: 3 }, deadly: { hp: 24, atk: 4 } };
  // Best healing item in the pack (most HP), or null. Healing in a fight needs one and missing health.
  const healItem = s => (s.inv || []).filter(n => itemInfo(n)?.kind === "heal").sort((a, b) => itemInfo(b).hp - itemInfo(a).hp)[0] || null;
  const canHeal = s => !!s.fight && !s.over && s.hp < s.max && !!healItem(s);
  const ACTIONS = ["attack", "defend", "flee"], GUARD = 4, FLEE_BASE = 10;
  const armour = s => 10 + statBonus(s, "DEX");
  function startFight(s, enc) {
    if (s.over || s.fight || !enc || !FOES[enc.tier]) return null;
    s.fight = { name: enc.name, tier: enc.tier, hp: FOES[enc.tier].hp, max: FOES[enc.tier].hp, round: 0 };
    return s.fight;
  }
  // Validate a stored fight (also used when loading a save).
  function cleanFight(f) {
    if (!f || typeof f !== "object" || !FOES[f.tier]) return null;
    const max = FOES[f.tier].hp, hp = Number.isInteger(f.hp) ? clamp(f.hp, 1, max) : max;
    const name = clean(f.name, 24);
    return name ? { name, tier: f.tier, hp, max, round: Number.isInteger(f.round) && f.round >= 0 ? f.round : 0 } : null;
  }
  // One combat round. Mutates state. Returns { lines, end, hp, item } where end is "won", "fled", "lost" or null.
  function fightRound(s, action, ctx = {}, rng = Math.random) {
    const f = s.fight;
    if (!f || s.over || !(ACTIONS.includes(action) || (action === "heal" && canHeal(s)))) return null;
    const foe = FOES[f.tier], night = !!ctx.night, lines = [];
    let end = null, item = null;
    const hurtFen = () => {
      const d = roll(20, rng), crit = d === 20;
      if (!(crit || (d !== 1 && d + foe.atk >= FEN_AC))) { lines.push(f.name + " lunges at Fen and misses."); return; }
      const dmg = rollDice(TIERS[f.tier].dmg, rng) + (crit ? rollDice(TIERS[f.tier].dmg, rng) : 0);
      s.fen.hp = Math.max(0, s.fen.hp - dmg);
      if (s.fen.hp > 0) lines.push(f.name + " wounds Fen for " + dmg + " (" + s.fen.hp + "/" + s.fen.max + " HP).");
      else if (crit) { s.fen.gone = true; lines.push(f.name + " strikes Fen down for good. Fen is dead."); }
      else lines.push(f.name + " knocks Fen down. He is out of the fight.");
    };
    // Fen strikes after your action. Returns true if his blow kills the enemy.
    const assist = () => {
      if (!fenOn(s)) return false;
      const d = roll(20, rng), ac = TIERS[f.tier].dc + (night ? NIGHT_DC : 0), crit = d === 20;
      if (!(crit || (d !== 1 && d + FEN_ATK >= ac))) { lines.push("Fen misses."); return false; }
      const dmg = roll(4, rng) + (crit ? roll(4, rng) : 0);
      f.hp = Math.max(0, f.hp - dmg);
      lines.push("Fen strikes " + f.name + " for " + dmg + ".");
      return f.hp <= 0;
    };
    const hurt = () => {
      if (fenOn(s) && rng() < FEN_TARGET) return hurtFen();
      const d = roll(20, rng), ac = armour(s) + (action === "defend" ? GUARD : 0);
      const crit = d === 20, ok = crit || (d !== 1 && d + foe.atk >= ac);
      if (!ok) { lines.push(f.name + " misses (d20 " + d + " + " + foe.atk + " vs AC " + ac + ")."); return; }
      const dmg = Math.min(Math.ceil(s.max * MAX_HIT), rollDice(TIERS[f.tier].dmg, rng) + (crit ? rollDice(TIERS[f.tier].dmg, rng) : 0));
      s.hp = clamp(s.hp - dmg, 0, s.max);
      lines.push(f.name + " hits you" + (crit ? " hard" : "") + " for " + dmg + " (d20 " + d + " + " + foe.atk + " vs AC " + ac + ").");
    };
    const before = s.hp;
    f.round++;
    if (action === "attack") {
      const d = roll(20, rng), bonus = statBonus(s, "STR"), ac = TIERS[f.tier].dc + (night ? NIGHT_DC : 0);
      const crit = d === 20, ok = crit || (d !== 1 && d + bonus >= ac);
      if (ok) {
        const dmg = roll(6, rng) + Math.floor(bonus / 2) + (crit ? roll(6, rng) : 0);
        f.hp = Math.max(0, f.hp - dmg);
        lines.push("You strike " + f.name + (crit ? " hard" : "") + " for " + dmg + " (d20 " + d + " + " + bonus + " vs " + ac + ").");
      } else lines.push("You miss (d20 " + d + " + " + bonus + " vs " + ac + ").");
      if (f.hp <= 0 || assist()) end = "won";
      else hurt();
    } else if (action === "heal") {
      // Herbs or food in a fight cost the round: you heal, Fen may strike, then the enemy answers without a guard.
      const name = healItem(s), hp = Math.min(itemInfo(name).hp, s.max - s.hp);
      s.hp += hp; drop(s, name);
      lines.push("You use " + name + " (+" + hp + " HP) and leave yourself open.");
      if (assist()) end = "won";
      else hurt();
    } else if (action === "defend") {
      lines.push("You raise your guard.");
      if (assist()) end = "won";
      else hurt();
    } else {
      const d = roll(20, rng), bonus = statBonus(s, "DEX"), dc = FLEE_BASE + FOES[f.tier].atk + (night ? NIGHT_DC : 0);
      if (d === 20 || (d !== 1 && d + bonus >= dc)) { end = "fled"; lines.push("You slip away (d20 " + d + " + " + bonus + " vs " + dc + ")."); }
      else { lines.push("You fail to escape (d20 " + d + " + " + bonus + " vs " + dc + ")."); if (assist()) end = "won"; else hurt(); }
    }
    if (!end && s.hp <= 0) end = "lost";
    if (end === "won") {
      lines.push(f.name + " falls.");
      if (rng() < LOOT_CHANCE) item = pickItem(null, ctx.code, rng);
    }
    if (end) s.fight = null;
    return { lines, end, hp: s.hp - before, item, round: f.round };
  }

  // Random events: each move may trigger one, by terrain. The engine picks it and applies the result; the AI only narrates it.
  // Ambush starts a fight with a foe from the terrain table, a shrine heals, a cache holds loot. Night makes ambushes likelier.
  const EVENT_CHANCE = 0.35, SHRINE_HEAL = 0.3;
  const EVENTS = {
    R: { foe: ["Highway bandit", "easy"], w: { ambush: 2, cache: 1 } },
    F: { foe: ["Feral wolf", "easy"], w: { ambush: 2, cache: 1, shrine: 1 } },
    H: { foe: ["Hill brigand", "moderate"], w: { ambush: 1, cache: 1, shrine: 1 } },
    M: { foe: ["Ruin ghoul", "moderate"], w: { ambush: 2, cache: 1, shrine: 1 } },
    C: { foe: ["Cave stalker", "hard"], w: { ambush: 3, cache: 1 } }
  };
  // Roll the event for arriving at terrain `code`. Returns { kind, name?, tier? } or null.
  function rollEvent(code, night = false, rng = Math.random) {
    const t = Object.hasOwn(EVENTS, code) ? EVENTS[code] : null;
    if (!t || rng() >= EVENT_CHANCE) return null;
    const w = { ...t.w };
    if (night) w.ambush = (w.ambush || 0) + 1;
    const kinds = Object.keys(w);
    let r = rng() * kinds.reduce((a, k) => a + w[k], 0);
    for (const kind of kinds) if ((r -= w[kind]) < 0) return kind === "ambush" ? { kind, name: t.foe[0], tier: t.foe[1] } : { kind };
    return null;
  }
  // Hint for the AI so it narrates the event (the engine applies the result itself).
  const eventHint = ev => ev.kind === "ambush" ? "a hostile " + ev.name + " ambushes the player"
    : ev.kind === "shrine" ? "the player finds a quiet wayside shrine" : "the player finds a hidden cache";
  // Apply an event. Mutates state. Returns { cls, text, note } for the log and the history, or null if nothing happened.
  function applyEvent(s, ev, ctx = {}, rng = Math.random) {
    if (!ev || s.over || s.fight) return null;
    if (ev.kind === "ambush") {
      const f = startFight(s, ev);
      return f ? { cls: "dice no", text: "\u2694 " + f.name + " (" + f.tier + ") ambushes you! " + f.hp + " HP", note: " [ENGINE: combat with " + f.name + " begins]" } : null;
    }
    if (ev.kind === "shrine") {
      const hp = Math.min(s.max - s.hp, Math.ceil(s.max * SHRINE_HEAL)), fen = healFen(s, SHRINE_HEAL);
      s.hp += hp;
      return hp || fen ? { cls: "dice ok", text: "The shrine restores you." + (hp ? " +" + hp + " HP" : "") + (fen ? " Fen recovers " + fen + " HP." : ""), note: " [ENGINE: shrine; HP change +" + hp + (fen ? "; Fen +" + fen : "") + "]" }
        : { cls: "dice", text: "The shrine is peaceful, but you need no healing.", note: " [ENGINE: shrine; no effect]" };
    }
    if (ev.kind === "cache") {
      const item = pickItem(null, ctx.code, rng);
      if (!item) return { cls: "dice", text: "The cache is empty.", note: " [ENGINE: cache; empty]" };
      const fx = apply(s, { hp: 0, item });
      return fx.added ? { cls: "dice ok", text: "+ " + fx.added, note: " [ENGINE: cache; gained " + fx.added + "]" } : { cls: "dice", text: fx.blocked, note: " [ENGINE: cache; nothing taken]" };
    }
    return null;
  }

  // Progression: successful checks and won fights give XP. Level L needs 5*L*(L-1) total XP (10, 30, 60, ...).
  // Each level-up grants 1 stat point to spend and +2 max HP (healed). Stats cap at +MAX_STAT.
  const XP_CHECK = { trivial: 1, easy: 2, moderate: 4, hard: 7, deadly: 12 };
  const XP_FIGHT = { trivial: 3, easy: 6, moderate: 10, hard: 17, deadly: 28 };
  const MAX_LVL = 10, MAX_STAT = 5, LVL_HP = 2;
  const xpAt = l => 5 * l * (l - 1);
  const levelFor = xp => { let l = 1; while (l < MAX_LVL && xp >= xpAt(l + 1)) l++; return l; };
  const checkXp = r => (r && r.ok && XP_CHECK[r.tier]) || 0;
  const fightXp = f => (f && XP_FIGHT[f.tier]) || 0;
  // Add XP. Mutates state. Returns { xp, levels } (levels gained).
  function gainXp(s, n) {
    n = Number.isInteger(n) && n > 0 ? n : 0;
    if (s.over || !n) return { xp: 0, levels: 0 };
    const from = s.lvl || 1;
    s.xp = (s.xp || 0) + n;
    const to = levelFor(s.xp), up = to - from;
    s.lvl = Math.max(from, to); s.pts = s.pts || 0;
    if (up > 0) { s.pts += up; s.max += up * LVL_HP; s.hp = Math.min(s.max, s.hp + up * LVL_HP); }
    return { xp: n, levels: Math.max(0, up) };
  }
  // Spend one stat point. Returns true if it was spent.
  function spend(s, stat) {
    if (s.over || !(s.pts > 0) || !STATS.includes(stat) || !s.st || !Number.isInteger(s.st[stat]) || s.st[stat] >= MAX_STAT) return false;
    s.st[stat]++; s.pts--;
    return true;
  }
  // Validate stored progress (also used when loading a save): level follows XP, points never exceed what levels allow.
  function cleanProgress(s) {
    const xp = Number.isInteger(s.xp) && s.xp > 0 ? Math.min(s.xp, xpAt(MAX_LVL) * 2) : 0, lvl = levelFor(xp);
    s.xp = xp; s.lvl = lvl;
    s.pts = Number.isInteger(s.pts) ? clamp(s.pts, 0, lvl - 1) : 0;
    return s;
  }

  // Quest log: a read-only view of the goal and the story memory for the quest panel. It changes no state and costs no LLM call.
  const GOAL = "Cross the land, reach the Hollow Tower and recover the lost crown.";
  function questLog(s) {
    const m = cleanMemory(s && s.mem);
    return { hero: heroText(s && typeof s === "object" ? s : {}), goal: GOAL, done: !!(s && s.won), failed: !!(s && s.over && !s.won), bible: m.bible, npcs: m.npcs, facts: m.facts, summary: m.summary, standing: standingList(s) };
  }

  // Character creation: a class sets starting HP, stats (4 points, none above 3), kit and equipped gear. The player names the hero.
  // Classes only change the start: the rules, map and goal stay the same. Unknown ids fall back to the first class.
  const CLASSES = [
    { id: "warrior", name: "Warrior", blurb: "Strong and sturdy. A rusty sword and the most HP.", hp: 22, st: { STR: 3, DEX: 1, WIS: 0, CHA: 0 }, inv: ["Rusty sword", "Torch"], eq: { weapon: "Rusty sword", charm: null } },
    { id: "scout", name: "Scout", blurb: "Quick and watchful. A hunting knife, good at slipping away.", hp: 20, st: { STR: 1, DEX: 2, WIS: 1, CHA: 0 }, inv: ["Hunting knife", "Torch"], eq: { weapon: "Hunting knife", charm: null } },
    { id: "sage", name: "Sage", blurb: "Wise and frail. A bone charm and a herb bundle.", hp: 18, st: { STR: 1, DEX: 0, WIS: 3, CHA: 0 }, inv: ["Bone charm", "Torch", "Herb bundle"], eq: { weapon: null, charm: "Bone charm" } },
    { id: "bard", name: "Bard", blurb: "Charming and lucky. A silver locket and a loaf of bread.", hp: 18, st: { STR: 1, DEX: 1, WIS: 0, CHA: 2 }, inv: ["Silver locket", "Torch", "Bread loaf"], eq: { weapon: null, charm: "Silver locket" } }
  ];
  const DEFAULT_CLS = "warrior", DEFAULT_NAME = "Wanderer";
  const heroClass = id => CLASSES.find(c => c.id === id) || CLASSES[0];
  // Player-typed name: letters, spaces, apostrophes and hyphens only, max 20 characters. Empty or junk becomes the default name.
  const heroName = v => (typeof v === "string" ? v.replace(/[^\p{L} '\-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 20).trim() : "") || DEFAULT_NAME;
  // Starting values for a new hero (fresh copies, safe to mutate).
  function makeHero(id, name) {
    const c = heroClass(id);
    return { cls: c.id, name: heroName(name), hp: c.hp, max: c.hp, st: { ...c.st }, inv: [...c.inv], eq: { ...c.eq } };
  }
  // Validate a stored class and name (also used when loading a save). Old saves get the default class and name.
  function cleanHero(s) { s.cls = heroClass(s.cls).id; s.name = heroName(s.name); return s; }
  const heroText = s => heroName(s.name) + " the " + heroClass(s.cls).name;

  // Scenarios: a flavour seed for the AI (tone and hook). The goal, map and rules never change; the AI still writes the bible once.
  const SCENARIOS = [
    { id: "crown", name: "The Lost Crown", blurb: "Classic dark fantasy. A realm without a ruler, a road full of dangers.",
      tone: "classic dark fantasy, grounded and atmospheric", hook: "the realm has no ruler since the crown vanished into the Hollow Tower" },
    { id: "blight", name: "Ashen Blight", blurb: "A grey blight creeps out from the tower. Hushed villages, desperate people.",
      tone: "grim and desperate, hushed villages, hard choices", hook: "a grey blight spreads from the Hollow Tower and only the crown can end it" },
    { id: "heist", name: "The Thief's Errand", blurb: "You were hired to steal the crown back. Everyone has an angle.",
      tone: "wry and tense, intrigue, double-crosses and dry humour", hook: "a hired thief must retrieve the crown before a rival guild does" },
    { id: "haunt", name: "Moonless Reign", blurb: "The old king's ghost walks the land. Gothic, sad, strange.",
      tone: "gothic and melancholic, haunted places, uncanny quiet", hook: "the dead king's ghost walks and the crown is the only way to lay him to rest" }
  ];
  const DEFAULT_SCN = "crown";
  // Look up a scenario by id. Anything unknown falls back to the default.
  const scenario = id => SCENARIOS.find(x => x.id === id) || SCENARIOS[0];
  // Validate a stored scenario id (also used when loading a save). Old saves get the default.
  function cleanScenario(s) { s.scn = scenario(s.scn).id; return s; }
  const scenarioText = id => { const c = scenario(id); return "SCENARIO: " + c.name + ". TONE: " + c.tone + ". HOOK: " + c.hook + "."; };

  // Factions: three groups, each with a standing from -3 to +3 (0 is neutral). The AI may propose a shift of one step per turn;
  // the engine validates it, limits how often a faction can change (REP_COOL ticks) and applies it. Standing of REP_AT or more in
  // the faction that holds the land you stand in makes checks there REP_DC easier, -REP_AT or less makes them REP_DC harder.
  const FACTIONS = [
    { id: "folk", name: "Oakhollow Folk", blurb: "Villagers and travellers of the Old Road.", land: ["V", "R"] },
    { id: "wardens", name: "Crown Wardens", blurb: "Sworn watchers of the wild places.", land: ["F", "H"] },
    { id: "court", name: "Hollow Court", blurb: "Whispering servants of the tower.", land: ["M", "C", "T"] }
  ];
  const REP_MAX = 3, REP_COOL = 2, REP_DC = 1, REP_AT = 2;
  const REP_LABELS = ["Hated", "Hostile", "Wary", "Neutral", "Friendly", "Trusted", "Revered"];
  const factionInfo = id => FACTIONS.find(f => f.id === id) || null;
  const freshRep = () => Object.fromEntries(FACTIONS.map(f => [f.id, 0]));
  const repLabel = n => REP_LABELS[clamp(Number.isInteger(n) ? n : 0, -REP_MAX, REP_MAX) + REP_MAX];
  const repOf = (s, id) => { const n = s && s.rep && typeof s.rep === "object" ? s.rep[id] : 0; return Number.isInteger(n) ? clamp(n, -REP_MAX, REP_MAX) : 0; };
  const repText = s => "standing: " + FACTIONS.map(f => f.name + " " + repLabel(repOf(s, f.id))).join(", ");
  const standingList = s => FACTIONS.map(f => { const n = repOf(s, f.id); return { id: f.id, name: f.name, blurb: f.blurb, n, label: repLabel(n) }; });
  // DC modifier from the faction that holds this terrain: -REP_DC when trusted, +REP_DC when hostile, otherwise 0.
  function repMod(s, code) {
    const f = FACTIONS.find(x => x.land.includes(code));
    if (!f) return 0;
    const n = repOf(s, f.id);
    return n >= REP_AT ? -REP_DC : n <= -REP_AT ? REP_DC : 0;
  }
  // Apply an AI-proposed standing shift ({ faction, shift }). Mutates state. Returns { id, name, from, to, label, up } or null
  // when it was invalid, the game is over, the faction changed too recently or the standing is already at the limit.
  function shiftRep(s, st) {
    const f = st && factionInfo(st.faction), sh = Math.sign(st && st.shift);
    if (!f || !sh || !s || s.over) return null;
    const t = s.time || 0, last = s.repAt && typeof s.repAt === "object" ? s.repAt[f.id] : null;
    if (Number.isInteger(last) && t - last < REP_COOL) return null;
    const from = repOf(s, f.id), to = clamp(from + sh, -REP_MAX, REP_MAX);
    if (to === from) return null;
    if (!s.rep || typeof s.rep !== "object") s.rep = freshRep();
    if (!s.repAt || typeof s.repAt !== "object") s.repAt = {};
    s.rep[f.id] = to; s.repAt[f.id] = t;
    return { id: f.id, name: f.name, from, to, label: repLabel(to), up: sh > 0 };
  }
  // Validate stored standing (also used when loading a save). Old saves start neutral with no cooldown.
  function cleanRep(s) {
    const o = s.rep && typeof s.rep === "object" ? s.rep : {}, at = s.repAt && typeof s.repAt === "object" ? s.repAt : {};
    s.rep = {}; s.repAt = {};
    for (const f of FACTIONS) {
      s.rep[f.id] = Number.isInteger(o[f.id]) ? clamp(o[f.id], -REP_MAX, REP_MAX) : 0;
      if (Number.isInteger(at[f.id]) && at[f.id] >= 0) s.repAt[f.id] = at[f.id];
    }
    return s;
  }

  const api = { healItem, canHeal, FACTIONS, REP_MAX, REP_COOL, REP_DC, REP_AT, factionInfo, freshRep, repLabel, repOf, repText, repMod, shiftRep, cleanRep, standingList, CLASSES, DEFAULT_CLS, DEFAULT_NAME, heroClass, heroName, makeHero, cleanHero, heroText, SCENARIOS, DEFAULT_SCN, scenario, cleanScenario, scenarioText, questLog, FEN_MAX, FEN_HELP, freshFen, fenOn, fenStatus, healFen, cleanFen, EVENT_CHANCE, EVENTS, rollEvent, eventHint, applyEvent, LIT_TICKS, SLOTS, ITEMS, itemInfo, itemTip, statBonus, lit, dark, useItem, cleanGear, XP_CHECK, XP_FIGHT, MAX_LVL, MAX_STAT, LVL_HP, xpAt, levelFor, checkXp, fightXp, gainXp, spend, cleanProgress, FOES, ACTIONS, startFight, cleanFight, fightRound, STATS, TIERS, STAKES, LOC, LOOT, MAX_INV, LOOT_CHANCE, MAX_HIT, roll, rollDice, dcFor, odds, tierFromDc, sanitize, resolve, apply, arrive, isNight, dayNum, restPlace, rest, makeCamp, DAY_LEN, NIGHT_DC, REST_TICKS, CAMP_TICKS, MAX_CAMPS, emptyMem, cleanMemory, mergeMemory, memoryText, MAX_NPC, MAX_FACT };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.Engine = api;
})();
