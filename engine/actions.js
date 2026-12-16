// Every action is one entry here: what it costs, what it needs, what it trains and what it does.
//  ticks, base, needs, info  time, base chance (null = always works) and the text the AI is shown
//  skill, trains             the skill that helps it, and the skills practising it raises
//  worky                     strain, dark and weather slow it      labour  a pressing need interrupts it
//  at                        the kind of place it happens (the engine walks there)
//                            (items and what gathers them: items.js)   bill    materials it will use up (planner.js looks ahead)
//  prep(c, E)                the next { act, why } to do first, or null (prepAs: borrow another act's)
//  run(c, E)                 do it: returns c.r(ok, message, notes) (runAs: borrow another act's)
// c is the situation, E the engine (survival.js). To add an action, add an entry; survival.js needs no change.
(function () {
  "use strict";
  function create({ WOOD, BED, GARMENTS, TOOLS, TRAPS, BUILDINGS, repairCost, FIRE_TICKS, FIRE_TICKS_PIT, KINDS, Items }) {
    // The next step to gather what a recipe lacks, or null when it is all in the pack (or nowhere to get it).
    // `what` names the thing being made or mended, for the line the player reads.
    const gatherFor = (c, E, recipe, what, build = false) => {
      const { s, w, inv, wood } = c, { atKind, findWhere, nearKind, tile } = E;
      const lack = Object.entries(recipe || {}).find(([m, n]) => (build ? E.buildHave(inv, m) : inv[m]) < n);
      if (!lack) return null;
      const [m, n] = lack, need = "You need " + n + " " + m + " for " + what + ", so you ";
      if (m === "wood") return wood(n, what);
      if (m === "stones") return nearKind(s, w, "stones") ? { act: "gather", why: need + "gather stones first." } : null;
      if (m === "hides") return nearKind(s, w, "game") ? { act: "hunt", why: need + "go hunting." } : null;
      if (m === "clay") return nearKind(s, w, "clay") ? { act: "dig", want: { item: "clay", n, total: true }, why: need + "dig clay first." } : null;
      if (m === "planks") return !E.hasTool(s, "saw") ? { act: "make", item: "saw", why: need + "make a saw first, so chopping saws planks." }
        : nearKind(s, w, "forest") ? { act: "chop", want: { item: "planks", n, total: true }, why: need + "saw planks first." } : null;
      if (m === "arrows" || m === "medicine" || m === "bricks" || m === "rope" || m === "torch" || m === "raftpart") return { act: "make", item: m, why: need + "make some first." };
      if (m === "salt") return { act: "salt", why: need + "boil seawater for salt first." };
      if (m === "meat") return nearKind(s, w, "game") ? { act: "hunt", why: need + "go hunting first." } : null;
      if (m === "fish") return nearKind(s, w, "fishing") ? { act: "fish", why: need + "catch a fish first." } : null;
      if (m === "crab") return nearKind(s, w, "crabs") ? { act: "forage", want: { item: "crab", n }, why: need + "gather crabs on the shore first." } : null;
      if (m === "dried") return (s.drying || []).some(d => s.time >= d.done) ? { act: "collect", why: need + "collect what has dried first." }
        : E.raw(s) > 0 && (s.racks || []).length ? { act: "dry", why: need + "hang raw food to dry first." } : null;
      if (m === "feathers") return nearKind(s, w, "nest") ? { act: "forage", want: { item: "feathers", n }, why: need + "look for feathers where birds nest." } : nearKind(s, w, "game") ? { act: "hunt", why: need + "hunt a bird." } : null;
      if (m === "bamboo") {
        if (tile(w, s.x, s.y) === "F") return { act: "forage", why: need + "forage in the forest first." };
        const grove = findWhere(w, s, (x, y) => tile(w, x, y) === "F" && atKind(s, w, "forage", x, y));
        return grove ? { act: "goto", x: grove[0], y: grove[1], why: "Bamboo grows in the forest, so you go looking there first.", arrive: "You arrive in the forest." } : null;
      }
      return nearKind(s, w, "forage") ? { act: "forage", why: need + "gather some first." } : null;
    };
    const costText = recipe => Object.entries(recipe).map(([m, n]) => n + " " + m).join(" and ");
    // Standing at a workbench, for bench work: walk to one he has, or gather for and build one where he stands
    // (walking to ground that will take it first). null when he is already at a bench.
    const benchStep = (c, E, what) => {
      const { s, w } = c;
      if (E.benchHere(s)) return null;
      const at = E.findWhere(w, s, (x, y) => E.atKind(s, w, "bench", x, y));
      if (at) return { act: "goto", x: at[0], y: at[1], why: what + " needs a workbench, so you go to yours first.", arrive: "You arrive at your workbench." };
      if ((s.benches || []).length >= BUILDINGS.bench.max) return null; // cannot build another; the act itself will say so
      const gather = gatherFor(c, E, BUILDINGS.bench.make, "a workbench", true);
      if (gather) return gather;
      if (!BUILDINGS.bench.ground.includes(E.tile(w, s.x, s.y))) {
        const ground = E.findWhere(w, s, (x, y) => BUILDINGS.bench.ground.includes(E.tile(w, x, y)));
        if (ground) return { act: "goto", x: ground[0], y: ground[1], why: "You need a workbench for " + what.toLowerCase() + ", so you find ground for one first.", arrive: "You arrive on good ground." };
        return null;
      }
      return { act: "bench", why: what + " needs a workbench, so you build one first." };
    };
    // What a repair order mends: the named tool or garment, a slot's garment, or (unnamed) the most worn thing he owns.
    const repairTarget = (s, item) => {
      if (TOOLS[item] || GARMENTS[item]) return item;
      if (item === "body" || item === "head") return s.worn?.[item] || null;
      const worn = [...Object.keys(TOOLS).map(k => [k, s.tools?.[k] > 0 ? s.tools[k] / TOOLS[k].uses : 1]),
        ...[...new Set([...Object.values(s.worn || {}), ...(s.gear || [])])].filter(k => GARMENTS[k]).map(k => [k, Number.isInteger(s.wear?.[k]) ? s.wear[k] / GARMENTS[k].life : 1])]
        .filter(([k]) => repairCost(s, k)).sort((a, b) => a[1] - b[1]);
      return worn[0]?.[0] || null;
    };
    // A building (expansion E): one entry per kind, driven by BUILDINGS in survival.js. prep gathers the
    // recipe first (wood, leaves, stones, hides, each gathered where it grows); run checks the tile, the
    // cap and the pack, pays, spends the ticks and puts the building on this tile. The hut is the odd one:
    // it upgrades a shelter, so its prep and checks are its own (opts).
    const building = (kind, ticks, opts = {}) => {
      const d = BUILDINGS[kind];
      return {
        ticks, base: null, needs: costText(d.make) + (kind === "hut" ? ", on a shelter" : ", built on this tile") + " (at most " + d.max + ")",
        info: (kind === "hut" ? "upgrade your shelter to a hut" : "build a " + d.name) + ": " + d.info,
        skill: "building", trains: ["building"], worky: true, labour: true,
        bill: () => ({ ...d.make }),
        prep(c, E) {
          if (opts.prep) return opts.prep(c, E);
          if (opts.here(E, c.s) || opts.count(c.s) >= d.max) return null; // refused in place, not after gathering
          return gatherFor(c, E, d.make, "a " + d.name, true);
        },
        run(c, E) {
          const { s, code, r, inv, spend } = c;
          const bad = opts.check ? opts.check(c, E) : opts.here(E, s) ? "You already have a " + d.name + " here."
            : opts.count(s) >= d.max ? "You cannot keep up more than " + d.max + " " + d.name + "s."
            : d.ground && !d.ground.includes(code) ? (code === "M" ? "The swamp is too wet to build on." : code === "W" ? "You cannot build on water." : "The ground here will not take a " + d.name + ".") : null;
          if (bad) return r(false, bad);
          if (!E.canPayBuild(inv, d.make)) return r(false, "You need " + costText(d.make) + " for a " + d.name + " (planks pay for wood, bricks for stones).");
          E.payBuild(inv, d.make);
          const notes = spend();
          opts.put(s, E);
          for (const k of kind === "storage" || kind === "garden" ? ["hammer", "shovel"] : ["hammer"]) { const note = E.useTool(s, k); if (note) notes.push(note); }
          return r(true, opts.done, notes);
        }
      };
    };
    return {
      goto: {
        ticks: 0, base: null, needs: "\"to\": " + KINDS.join("|") + " (nearest one, no coordinates needed), or x and y of a land tile", info: "walk to the nearest place of a kind, or to a tile"
      },
      forage: {
        ticks: 2, base: 0.6,  needs: "grass, forest, swamp, hills, or a shore with crabs", info: "gather berries (most in autumn, fewest in winter), sometimes herbs (most in swamps); in the forest, bamboo for a flask until you have one; where birds nest, eggs (most in spring) and feathers; where crabs scuttle, crabs",
        skill: "foraging",
        trains: ["foraging"],
        worky: true, labour: true,
        at: "forage",
        run(c, E) {
          const { s, world, rng, code, r, forest, inv, roll, spend, fate, f, bonus } = c;
          const { animalAt, atKind, haul, skill, stock } = E;
          if (!atKind(s, world, "forage", s.x, s.y)) return r(false, "Nothing to forage here.");
          const animal = animalAt(world, s.x, s.y), ok = roll(), notes = spend();
          if (!ok) return r(false, (animal === "crab" ? "The crabs scuttle out of reach." : "You find nothing edible.") + fate(false), notes);
          if (animal === "crab") { // the shore's easy small food; it turns fast, so cook or dry it soon
            const n = haul(1, f) + bonus();
            stock(s, "crab", n);
            return r(true, "You gather " + n + " crab" + (n > 1 ? "s" : "") + " from the shore." + fate(true), notes);
          }
          const n = haul(1 + Math.floor(rng() * 3) + (skill(s, "foraging") >= 4 ? 1 : 0), f) + bonus(), herb = rng() < (code === "M" ? 0.4 : forest ? 0.2 : 0);
          const leaves = code === "F" ? 2 : code === "M" ? 0 : 1; // no dice: foraging among trees turns up more leaves
          const bamboo = forest && !inv.flask && !inv.bamboo && rng() < 0.45; // a flask's worth, until he has one: more would only pile up
          // A nest overhead: eggs for the pot and a feather or two for a cloak, on top of the usual haul.
          // Birds lay in spring and barely at all in winter (SEASONS eggs).
          const eggs = animal === "bird" && rng() < E.SEASONS[E.seasonOf(s)].eggs ? 1 + (rng() < 0.25 ? 1 : 0) : 0;
          const feathers = animal === "bird" && rng() < 0.4 ? 1 : 0;
          stock(s, "berries", n); if (herb) stock(s, "herbs", 1); stock(s, "leaves", leaves); if (bamboo) stock(s, "bamboo", 1);
          if (eggs) stock(s, "eggs", eggs); if (feathers) stock(s, "feathers", feathers);
          return r(true, "You gather " + n + " berries" + (herb ? " and a herb" : "") + (leaves ? ", plus " + leaves + " leaves" : "") + (bamboo ? " and a length of bamboo" : "")
            + (eggs ? " and " + eggs + " egg" + (eggs > 1 ? "s" : "") + " from a nest" : "") + (feathers ? " and a feather" : "") + "." + fate(true), notes);
        }
      },
      fish: {
        ticks: 3, base: 0.5,  needs: "water next to you", info: "catch a fish (a fishing rod beats a line)",
        skill: "fishing",
        trains: ["fishing"],
        worky: true, labour: true,
        at: "fishing",
        tool: "spear", // carved first by someone who knows it helps (planner.js gathers its wood ahead)
        prep(c, E) {
          const { s, wood } = c;
          const { WOOD, wantsSpear } = E;
          return wantsSpear(s) ? wood(WOOD.spear, "a spear") || (s.inv.wood >= WOOD.spear ? { act: "spear", why: "You know a spear helps, so you carve one first." } : null) : null;
        },
        run(c, E) {
          const { s, r, water, roll, spend, fate, f, bonus } = c;
          const { haul, stock, useTool } = E;
          if (!water) return r(false, "There is no water next to you.");
          const ok = roll(), notes = spend();
          for (const k of ["spear", E.hasTool(s, "rod") ? "rod" : "line"]) { const note = useTool(s, k); if (note) notes.push(note); } // a use is spent win or lose; a rod is used instead of a line
          const n = haul(1, f) + bonus();
          if (ok) stock(s, "fish", n);
          return r(ok, (ok ? (n > 1 ? "You catch " + n + " fish." : "You catch a fish.") : "Nothing bites.") + fate(ok), notes);
        }
      },
      hunt: {
        ticks: 4, base: 0.35, needs: "forest or an animal", info: "hunt; deer, boar, goats and turtles give more meat (boar charge, snakes may bite, turtles leave a shell, birds leave feathers; a bow with arrows hunts from a distance, so nothing charges or bites). Optional fields: sneak (+10% shot, and a snake is less likely to bite), fight or flee (what to do if a boar charges)",
        skill: "hunting",
        trains: ["hunting", "sneaking"],
        worky: true, labour: true,
        at: "game",
        tool: "spear", // carved first by someone who knows it helps (planner.js gathers its wood ahead)
        prep(c, E) {
          const { s, wood } = c;
          const { WOOD, wantsSpear } = E;
          if (wantsSpear(s)) return wood(WOOD.spear, "a spear") || (s.inv.wood >= WOOD.spear ? { act: "spear", why: "You know a spear helps, so you carve one first." } : null);
          // A bow with no arrows, at a bench with the makings in hand: fletch a few before setting out.
          return E.hasTool(s, "bow") && !s.inv.arrows && E.benchHere(s) && s.inv.wood >= 1 && s.inv.feathers >= 1
            ? { act: "make", item: "arrows", why: "Your bow needs arrows, so you make some at the workbench first." } : null;
        },
        run(c, E) {
          const { s, world, rng, opts, r, forest, inv, roll, spend, fate, f, bonus } = c;
          const { ANIMALS, MAX_LEVEL, boarOdds, gameAt, hasTool, haul, level, mods, stock, useTool } = E;
          const prey = gameAt(world, s.x, s.y), d = prey ? ANIMALS[prey] : null;
          if (!forest && !prey) return r(false, "There is nothing to hunt here.");
          const knife = hasTool(s, "knife"), bowShot = hasTool(s, "bow") && inv.arrows > 0, ok = roll(), notes = spend();
          if (bowShot) inv.arrows--; // one arrow a shot, win or lose, and the bow wears instead of the spear
          for (const k of [bowShot ? "bow" : "spear", "knife"]) { const note = useTool(s, k); if (note) notes.push(note); }
          // A stone knife butchers cleanly: one more meat from any kill, and a second hide from a deer, boar or goat.
          const butcher = meat => {
            stock(s, "meat", meat + (knife ? 1 : 0));
            if (d?.hide) inv.hides = Math.min(99, inv.hides + 1 + (knife ? 1 : 0));
            if (d?.shell) stock(s, "shell", 1);
            if (d?.feathers) stock(s, "feathers", d.feathers);
          };
          const kept = d?.hide ? " and keep the hide" + (knife ? "s" : "") : d?.shell ? " and keep the shell" : d?.feathers ? " and keep the feathers" : "";
          // A snake's bite, win or lose: likelier when the hunt fails, halved by sneaking, eased by sharp senses.
          // It wounds, and the venom may sicken him too. Injury and illness only, never direct damage.
          const bite = p => {
            if (bowShot || !d?.bite || rng() >= Math.max(0.02, p * (opts?.sneak ? 0.5 : 1) - mods(s).sense)) return ""; // shot from a distance, it never gets its teeth in
            if (s.injury < MAX_LEVEL) s.injury = level(s.injury + 1 + mods(s).hurt);
            const venom = rng() < 0.5 && s.illness < MAX_LEVEL;
            if (venom) E.sicken(s, "venom");
            return " It bites you" + (venom ? ", and the venom makes you ill" : "") + ".";
          };
          if (ok) {
            butcher(haul(d ? d.meat : 1, f) + bonus());
            let retrieved = "";
            if (E.dogWith(s) && rng() < E.DOG.retrieve) { stock(s, "meat", 1); retrieved = " " + E.dogOf(s).name + " retrieves a rabbit from the brush (+1 meat)."; }
            return r(true, "You bring down " + (prey ? "a " + prey + kept : "small game") + (bowShot ? " with an arrow" : "") + "." + retrieved + (prey === "snake" ? bite(d.bite.win) : "") + fate(true), notes);
          }
          if (prey === "boar") {
            if (bowShot) return r(false, "Your arrow misses and the boar crashes off through the trees, too far to charge you.", notes);
            if (rng() >= 0.6) return r(false, "The boar catches your scent and trots off.", notes);
            // It charges: fight if that is the better bet, otherwise run.
            const odds = boarOdds(s), enc = opts?.fight ? "fight" : opts?.flee ? "flee" : odds.fight > odds.flee ? "fight" : "flee", won = rng() < odds[enc], out = r(false, "", notes);
            Object.assign(out, { enc, won });
            if (won && enc === "fight") { butcher(haul(3, f)); out.ok = true; out.msg = "The boar charges. You stand your ground, drive it off and butcher it, keeping the hide" + (knife ? "s" : "") + "."; notes.push(...E.dogHurt(s, rng, 0.15, "in the fight with the boar")); return out; }
            if (won) { out.msg = "The boar charges. You slip away through the trees."; notes.push(...E.dogHurt(s, rng, 0.1, "in the fight with the boar")); return out; }
            if (s.injury < MAX_LEVEL) s.injury = level(s.injury + 1 + mods(s).hurt);
            out.msg = enc === "fight" ? "The boar charges. You lose the fight and are hurt." : "The boar charges. You cannot outrun it and are hurt.";
            notes.push(...E.dogHurt(s, rng, 0.45, "in the fight with the boar"));
            return out;
          }
          if (prey === "snake") { const b = bite(d.bite.lose); return r(false, (b ? "The snake strikes before you can finish it." + b : "The snake slides away into the reeds.") + fate(false), notes); }
          if (!bowShot && rng() < 0.2 - mods(s).sense && s.injury < MAX_LEVEL) { s.injury = level(s.injury + 1 + mods(s).hurt); return r(false, "The hunt goes wrong and you are hurt.", notes); }
          return r(false, "The game escapes." + fate(false), notes);
        }
      },
      chop: {
        ticks: 3, base: 0.9,  needs: "forest", info: "gather wood (a saw also saws planks, which pay the wood share of a building)",
        skill: "building",
        trains: ["building"],
        worky: true, labour: true,
        at: "forest",
        run(c, E) {
          const { s, r, forest, inv, roll, spend, fate, f, bonus } = c;
          const { hasTool, haul, skill, useTool } = E;
          if (!forest) return r(false, "You need a forest to gather wood.");
          const axe = hasTool(s, "axe"), saw = hasTool(s, "saw"), ok = roll(), notes = spend();
          for (const k of ["axe", "saw"]) { const note = useTool(s, k); if (note) notes.push(note); }
          const n = haul(2 + (skill(s, "building") >= 4 ? 1 : 0), f) + bonus() + (axe ? 1 : 0) + (saw ? 1 : 0); // a stone axe, and a saw, each bring in one more log
          if (ok) { inv.wood = Math.min(99, inv.wood + n); if (saw) inv.planks = Math.min(99, inv.planks + 2); }
          return r(ok, (ok ? "You gather " + n + " wood" + (saw ? " and saw 2 planks" : "") + "." : "You find no usable wood.") + fate(ok), notes);
        }
      },
      gather: {
        ticks: 2, base: 0.85, needs: "rocks, hills or the cave", info: "gather stones (for a stone axe, a stone knife and a clay pot; the cave floor is littered with them)",
        skill: "foraging",
        trains: ["foraging"],
        worky: true, labour: true,
        at: "stones",
        run(c, E) {
          const { s, world, rng, code, r, inv, roll, spend, fate, f, bonus } = c;
          const { caveHere, haul } = E;
          if (code !== "R" && code !== "H" && !caveHere(s, world)) return r(false, "There are no loose stones here. Try the rocks, the hills or the cave.");
          const ok = roll(), notes = spend();
          const n = haul(2 + Math.floor(rng() * 2), f) + bonus();
          if (ok) inv.stones = Math.min(99, inv.stones + n);
          return r(ok, (ok ? "You gather " + n + " stones." : "You find no stones worth carrying.") + fate(ok), notes);
        }
      },
      dig: {
        ticks: 2, base: 0.85, needs: "a swamp, or sand beside water", info: "dig clay (twice as fast and twice as much with a shovel; 2 clay make 2 bricks, which pay the stone share of a building)",
        skill: "foraging",
        trains: ["foraging"],
        worky: true, labour: true,
        at: "clay",
        run(c, E) {
          const { s, world, r, inv, roll, spend, fate, f, bonus } = c;
          const { atKind, hasTool, haul, useTool } = E;
          if (!atKind(s, world, "clay", s.x, s.y)) return r(false, "There is no clay to dig here. Try a swamp, or wet sand beside water.");
          const shovel = hasTool(s, "shovel"), ok = roll(), notes = spend(), note = useTool(s, "shovel");
          if (note) notes.push(note);
          const n = haul(shovel ? 2 : 1, f) + bonus();
          if (ok) inv.clay = Math.min(99, inv.clay + n);
          return r(ok, (ok ? "You dig " + n + " clay" + (shovel ? " with your shovel" : " with your hands") + "." : "You find no clay worth carrying.") + fate(ok), notes);
        }
      },
      drink: {
        ticks: 1, base: null, needs: "carried water, water next to you, rain, or a swamp underfoot", info: "drink: carried clean water first, then a source, then carried dirty water (lake and swamp water can make you ill unless boiled; rainwater is cleaner); {\"act\":\"drink\",\"boil\":true} is the same as boil",
        at: "drink",
        bill: (s, st, away, q) => !st.boil || (s.water?.clean > 0 && !s.water?.dirty) || (!away && q.hasNear(s, "fire")) ? {} : { wood: WOOD.fire },
        prep(c, E) {
          const { s, w, step, inv, wood } = c;
          const { HOME_RANGE, LOW, WOOD, atKind, carried, findWhere, fireNear, homeGo, recalls, raining, stormy, waterAt } = E;
          const insist = step.boil === true, wtr = carried(s);
          if (waterAt(s, w, s.x, s.y)?.kind === "spring" && !wtr.dirty) return null; // spring water is already clean, kettle or no
          if (!insist && wtr.clean) return null; // clean water in hand needs no fire
          if (fireNear(s)) return null;
          if (insist && wtr.clean && !wtr.dirty && !waterAt(s, w, s.x, s.y)) return null; // already boiled, and no source to boil instead
          // Boiling is asked for (boil: true: always) or done by habit when the character knows better, unless he is desperate for a drink or it is raining.
          if (!insist && (s.thirst < LOW - 5 || !recalls(s, "boil") || raining(s))) return null; // rainwater is clean enough: no kettle by habit
          // A fire that already burns within reach is used rather than lighting another: beside water for a source drink, anywhere
          // when the water to boil is already carried.
          const lit = findWhere(w, s, (x, y) => atKind(s, w, "fire", x, y) && (wtr.dirty > 0 || !!waterAt(s, w, x, y)), HOME_RANGE);
          if (lit) return { act: "goto", x: lit[0], y: lit[1], why: "A fire is already burning nearby, so you boil the water there." };
          if (stormy(s, w)) return !insist ? null : homeGo(s, w, "No fire will light in this storm, so you go back to your shelter first.") || wood(WOOD.shelter + WOOD.fire, "a shelter and a fire") || (inv.wood >= WOOD.shelter ? { act: "shelter", why: "No fire will light in this storm, so you build a shelter first." } : null);
          return wood(WOOD.fire, "a fire to boil water") || (inv.wood >= WOOD.fire ? { act: "fire", why: insist ? "You boil the water first, so you light a fire." : "You know lake water can make you ill, so you light a fire to boil it." } : null);
        },
        runAs: "boil"
      },
      boil: {
        ticks: 2, base: null, needs: "carried dirty water and a fire, or water as for drink with a fire lit first", info: "boil the dirty water you carry at any fire (needs a pot or bamboo flask) and drink, or boil at a source: always safe",
        skill: "cooking",
        trains: ["cooking"],
        worky: true,
        at: "drink",
        run(c, E) {
          const { s, world, rng, opts, r, inv, spend, act } = c;
          const { DRINK, MAX_LEVEL, MAX_NEED, canBoil, carried, fireNear, learn, setWater, sickRisk, waterAt, waterRisk } = E;
          // One drink, in order: carried clean, then a source, then carried dirty. A boil order (the boil act, or a drink with
          // boil: true) is never swapped for a raw drink: it boils the carried dirty water first, else the source, and with no
          // fire it does not drink at all (clean water in hand is already boiled, so that one needs no fire). A plain drink
          // beside a fire boils what it drinks, as it always has at a source.
          const src = waterAt(s, world, s.x, s.y), boil = act === "boil" || opts?.boil === true, fire = fireNear(s), w = carried(s);
          const vessel = [inv.pot && "clay pot", inv.flask && "bamboo flask", inv.shell && "turtle shell"].filter(Boolean).length > 1 ? "containers" : inv.pot ? "clay pot" : inv.flask ? "bamboo flask" : "turtle shell";
          const drink = (what, risk) => {
            const notes = spend();
            s.thirst = Math.min(MAX_NEED, s.thirst + DRINK);
            const sick = risk > 0 && rng() < risk && s.illness < MAX_LEVEL;
            if (sick) { E.sicken(s, "dirty water"); const l = learn(s, "boil"); if (l) notes.push(l); }
            return r(true, what + (sick ? " It makes you ill." : ""), notes);
          };
          const boilCarried = () => {
            if (!canBoil(s)) return r(false, "You need a pot or a bamboo flask to boil carried water.");
            const n = w.dirty, notes = spend();
            // Boiling the lot, then drinking one if he is thirsty: boiling a supply for the road should not waste a drink on a full belly.
            if (s.thirst < MAX_NEED - 5) { setWater(s, w.clean + n - 1, 0, 0); s.thirst = Math.min(MAX_NEED, s.thirst + DRINK); return r(true, "You boil " + n + " drink" + (n > 1 ? "s" : "") + " of carried water in your " + vessel + " and drink.", notes); }
            setWater(s, w.clean + n, 0, 0);
            return r(true, "You boil " + n + " drink" + (n > 1 ? "s" : "") + " of carried water in your " + vessel + ". It is clean now.", notes);
          };
          if (w.dirty && fire && (boil || !w.clean && !src)) return boilCarried();
          if (!boil && w.clean) { setWater(s, w.clean - 1, w.dirty, w.risk); return drink("You drink clean water from your " + vessel + ".", 0); }
          if (src) {
            if (boil && !fire && src.kind !== "spring") return r(false, "You need a fire next to you to boil water."); // the spring needs no boiling
            return drink(fire && src.kind !== "spring" ? "You drink boiled " + (src.kind === "lake" ? "water" : src.name) + "." : src.kind === "lake" ? "You drink." : "You drink " + src.name + ".", waterRisk(s, src, fire));
          }
          if (w.clean) { setWater(s, w.clean - 1, w.dirty, w.risk); return drink("You drink clean water from your " + vessel + ".", 0); }
          if (w.dirty) {
            if (boil) return r(false, "You need a fire next to you to boil water.");
            setWater(s, 0, w.dirty - 1, w.dirty > 1 ? w.risk : 0);
            return drink("You drink the dirty water you carry.", sickRisk(s, w.risk));
          }
          return r(false, "There is no water next to you.");
        }
      },
      fill: {
        ticks: 1, base: null, needs: "a flask, pot or turtle shell with room, at the shore, the spring, in a swamp, or in rain", info: "fill your containers: spring water and rain count clean, lake and swamp water stays dirty until boiled",
        at: "drink",
        run(c, E) {
          const { s, world, r, spend } = c;
          const { carried, setWater, waterAt, waterCap } = E;
          const cap = waterCap(s), w = carried(s), src = waterAt(s, world, s.x, s.y);
          if (!cap) return r(false, "You need a flask, a pot or a turtle shell to carry water in. Make one first.");
          if (!src) return r(false, "There is no water here to fill from.");
          const add = cap - w.clean - w.dirty;
          if (add <= 0) return r(false, "Your containers are already full.");
          const notes = spend();
          // Spring water and rain caught in a container are clean; the rest is dirty at the worst pollution collected, until boiled.
          if (src.kind === "rain" || src.kind === "spring") setWater(s, w.clean + add, w.dirty, w.risk);
          else setWater(s, w.clean, w.dirty + add, Math.max(w.risk, src.pollution));
          const now = carried(s);
          return r(true, (src.kind === "rain" ? "You catch rainwater" : "You fill up with " + src.name) + ": " + now.clean + " clean, " + now.dirty + " dirty of " + cap + " drinks carried.", notes);
        }
      },
      eat: {
        ticks: 1, base: null, needs: "food in the pack", info: "eat the best food you carry",
        prep(c, E) {
          const { s, w, step, inv, wood, food } = c;
          const { LOW, MAX_NEED, RAW, WOOD, bestFood, recalls, nearKind, stormy } = E;
          const f = bestFood(s);
          if (step.item || s.hunger >= MAX_NEED - 5) return null;
          if (!f && E.storedFood(s) > 0) return { act: "retrieve", why: "You have food in the storage pit, so you fetch it first." };
          if (!f) return food(false);
          // A cook by habit: raw food gets cooked first when the character knows better, unless he is starving.
          if (RAW.includes(f) && s.hunger >= LOW - 5 && recalls(s, "cook")) {
            const lead = "You know raw " + f + " can make you ill, so you ";
            if (nearKind(s, w, "fire")) return { act: "cook", why: lead + "cook it first." };
            if (stormy(s, w)) return null;
            return wood(WOOD.fire, "a fire") || (inv.wood >= WOOD.fire ? { act: "fire", why: lead + "light a fire to cook it." } : null);
          }
          return null;
        },
        run(c, E) {
          const { s, rng, opts, r, inv, spend } = c;
          const { EAT, FOOD, LOW, MAX_LEVEL, MAX_NEED, RAW, bestFood, foodRisk, knows, learn, moodAte, recalls, spoiled, unstock } = E;
          const want = FOOD.includes(opts?.item) ? opts.item : null, f = want || bestFood(s);
          if (!f) return r(false, "You have nothing to eat.");
          if (inv[f] < 1) return r(false, "You have no " + E.foodName(f) + ".");
          // Herb tea is drunk for thirst and remedy, not hunger, so a full belly does not refuse it.
          if (s.hunger >= MAX_NEED - 5 && f !== "tea") return r(false, "You are not hungry.");
          const risk = foodRisk(s, f), old = spoiled(s, f), notes = spend(), gain = EAT[f].gain;
          // He would normally cook it first: starvation or a foggy head is why he does not.
          if (RAW.includes(f) && !opts?.item && knows(s, "cook")) {
            if (s.hunger < LOW - 5) notes.push("You are too hungry to wait for a fire, so you eat it raw.");
            else if (!recalls(s, "cook")) notes.push("Your head is too foggy to think of cooking it first.");
          }
          if (!unstock(s, f, 1)) return r(false, "It has rotted before you could eat it.", notes); // the oldest portion went while you sat down
          s.hunger = Math.min(MAX_NEED, s.hunger + gain);
          const meal = E.Items[f].eat; // a proper meal also drinks, warms, and (soup, tea) cares for the ill
          if (meal.thirst) s.thirst = Math.min(MAX_NEED, s.thirst + meal.thirst);
          if (meal.warmth) s.warmth = Math.min(MAX_NEED, s.warmth + meal.warmth);
          if (meal.care && s.illness > 0) {
            s.sick = { ...E.cleanSick(s.sick, s.time, s.illness), careUntil: Math.max(s.sick?.careUntil || 0, s.time + meal.care) };
            notes.push("The " + E.foodName(f) + " settles you: remedy care while it lasts, and rest will do more good.");
          }
          notes.push(...moodAte(s, f)); // the meal is remembered: variety (or a recipe) well-feds him, raw monotony makes him homesick (mood.js)
          const sick = rng() < risk && s.illness < MAX_LEVEL;
          if (sick) { E.sicken(s, old ? "spoiled food" : "raw food"); const l = learn(s, "cook"); if (l) notes.push(l); }
          const extra = (meal.thirst ? ", +" + meal.thirst + " thirst" : "") + (meal.warmth ? ", +" + meal.warmth + " warmth" : "");
          return r(true, "You " + (f === "tea" ? "drink" : "eat") + " " + (RAW.includes(f) ? (old ? "old raw " : "raw ") + f : (old ? "old " : "") + E.foodName(f)) + " (+" + gain + " hunger" + extra + ")." + (sick ? (old ? " It had turned and makes you ill." : " The raw food makes you ill.") : ""), notes);
        }
      },
      cook: {
        ticks: 2, base: null, needs: "a fire next to you and raw food, or a named recipe (stew, soup, jam, trailmix, tea) and its ingredients", info: "cook all raw food; {\"act\":\"cook\",\"item\":\"stew\"} cooks a combined-ingredient recipe instead (stew: meat+berries; soup: fish or crab+herbs+water in a pot or flask; jam: 2 berries+salt; trailmix: dried+berries, no fire; tea: herbs+water in a pot or flask, a remedy)",
        skill: "cooking",
        trains: ["cooking"],
        worky: true,
        bill: (s, st, away, q) => st?.item === "trailmix" || !away && q.hasNear(s, "fire") ? {} : { wood: WOOD.fire },
        prep(c, E) {
          const { s, w, step, inv, wood, food } = c;
          const { WOOD, homeGo, nearKind, raw, sheltered, stormy } = E;
          const recipe = E.RECIPES[step?.item] ? step.item : null;
          if (recipe) {
            const d = E.RECIPES[recipe], missing = E.recipeMissing(s, recipe);
            if (missing.length) {
              if ((s.stores || []).some(t => missing.some(m => Object.keys(t.food || {}).includes(m.item))))
                return { act: "retrieve", why: "Some of what the " + d.name + " needs is in the storage pit, so you fetch it first." };
              const gather = gatherFor(c, E, Object.fromEntries(missing.map(m => [m.item, (inv[m.item] || 0) + m.n])), "the " + d.name);
              if (gather) return gather;
              return null; // nowhere to get it: the act itself refuses, naming what is missing
            }
            if (d.vessel && !E.canBoil(s)) return { act: "make", item: "pot", why: "The " + d.name + " needs a pot or bamboo flask to boil in, so you make a pot first." };
            if (d.water && !E.carried(s).clean && !E.carried(s).dirty && !E.waterAt(s, w, s.x, s.y)) {
              const at = E.findWhere(w, s, (x, y) => E.atKind(s, w, "drink", x, y));
              if (at) return { act: "goto", x: at[0], y: at[1], why: "The " + d.name + " needs water, so you go to the water first.", arrive: "You arrive at the water." };
            }
            if (!d.fire || nearKind(s, w, "fire")) return null;
          } else {
            if (!raw(s) && (s.stores || []).some(t => Object.keys(t.food || {}).some(k => E.Items[k]?.eat?.cooksTo))) return { act: "retrieve", why: "Your raw food is in the storage pit, so you fetch it first." };
            if (!raw(s)) return inv.cooked ? null : food(true);
            if (nearKind(s, w, "fire")) return null;
          }
          if (stormy(s, w)) return homeGo(s, w, "No fire will light in this storm, so you go back to your shelter first.") || wood(WOOD.shelter + WOOD.fire, "a shelter and a fire") || (inv.wood >= WOOD.shelter ? { act: "shelter", why: "No fire will light in this storm, so you build a shelter first." } : null);
          return wood(WOOD.fire, "a fire") || (inv.wood >= WOOD.fire ? { act: "fire", why: "You need a fire to cook on." } : null);
        },
        run(c, E) {
          const { s, world, opts, r, inv, spend } = c;
          const { Items, RAW, fireNear, raw, stock, unstock } = E;
          const recipe = E.RECIPES[opts?.item] ? opts.item : null;
          if (recipe) {
            const d = E.RECIPES[recipe], needs = E.recipeNeeds(s, recipe), missing = E.recipeMissing(s, recipe);
            if (d.fire && !fireNear(s)) return r(false, "You need a fire next to you to cook " + d.name + ".");
            if (missing.length) return r(false, "You need " + missing.map(m => m.n + " more " + m.item).join(" and ") + " for " + d.name + ".");
            if (d.vessel && !E.canBoil(s)) return r(false, "You need a pot or a bamboo flask to boil " + d.name + " in.");
            const wtr = E.carried(s), src = E.waterAt(s, world, s.x, s.y);
            if (d.water && !wtr.clean && !wtr.dirty && !src) return r(false, "You need water for " + d.name + ": carry some, or cook beside a source.");
            const notes = spend();
            if (E.recipeMissing(s, recipe).length) return r(false, "Some of it has rotted before it could cook.", notes); // the oldest went over the fire
            // Ingredients oldest-batch-first (unstock), so a recipe uses up what would turn first.
            for (const [m, n] of Object.entries(needs)) { if (Items[m].life) unstock(s, m, n); else inv[m] -= n; }
            if (d.water) { // carried dirty water boils safe in the recipe, so it is spent before clean
              const w2 = E.carried(s);
              if (w2.dirty) E.setWater(s, w2.clean, w2.dirty - 1, w2.dirty > 1 ? w2.risk : 0);
              else if (w2.clean) E.setWater(s, w2.clean - 1, 0, 0);
            }
            stock(s, recipe, 1);
            return r(true, "You cook " + d.name + " (" + Object.entries(needs).map(([m, n]) => n + " " + m).join(" and ") + (d.water ? " and water" : "") + "). It is in your pack.", notes);
          }
          if (!fireNear(s)) return r(false, "You need a fire next to you.");
          if (!raw(s)) return r(false, "You have nothing raw to cook.");
          const notes = spend(), n = raw(s); // counted after the ticks: some may have rotted over the fire
          if (!n) return r(false, "The raw food has rotted before it could cook.", notes);
          for (const k of RAW) stock(s, Items[k].eat.cooksTo, unstock(s, k, inv[k]));
          return r(true, "You cook " + n + " portion" + (n > 1 ? "s" : "") + ".", notes);
        }
      },
      fire: {
        ticks: 3, base: 0.8,  needs: WOOD.fire + " wood", info: "light a campfire (burns " + FIRE_TICKS + " ticks, keeps night predators away; wet wood and a poor hand may fail)",
        skill: "firemaking",
        trains: ["firemaking"],
        worky: true,
        bill: (s, st, away, q) => !away && q.fireNear(s) ? {} : { wood: WOOD.fire },
        prep(c, E) {
          const { s, wood } = c;
          const { WOOD, fireNear } = E;
          return fireNear(s) ? null : wood(WOOD.fire, "a fire");
        },
        run(c, E) {
          const { s, world, code, r, inv, roll, spend, fate } = c;
          const { FIRE_LEVELS, fireLevelAt, WOOD, dry, fireNear, learn, sheltered, stormy, weatherOf } = E;
          const pit = fireLevelAt(s, s.x, s.y);
          if (code === "W") return r(false, "You cannot light a fire on water.");
          if (fireNear(s)) return r(false, "A fire is already burning here.");
          if (stormy(s, world) && !pit) return r(false, weatherOf(s) === "thunder" ? "The thunderstorm snuffs out your tinder. Build a shelter first." : "The storm snuffs out your tinder. Build a shelter first.", [learn(s, "storm")].filter(Boolean));
          if (inv.wood < WOOD.fire) return r(false, "You need " + WOOD.fire + " wood.");
          inv.wood -= WOOD.fire;
          const ok = roll(), notes = spend();
          if (!ok) { inv.wood += 1; return r(false, (dry(s, world) || pit ? "The tinder will not catch. Some wood is wasted." : "The wet wood will not catch. Some wood is wasted.") + fate(false), notes); }
          s.fires = [...(s.fires || []), { x: s.x, y: s.y, until: s.time + FIRE_LEVELS[pit].ticks }].slice(-6);
          return r(true, pit ? "You light a fire in the " + FIRE_LEVELS[pit].name + "." + fate(true) : "You light a campfire." + fate(true), notes);
        }
      },
      shelter: {
        ticks: 6, base: null, needs: WOOD.shelter + " wood", info: "build a shelter on this tile",
        skill: "building",
        trains: ["building"],
        worky: true, labour: true,
        bill: (s, st, away, q) => !away && q.sheltered(s) ? {} : { wood: WOOD.shelter },
        prep(c, E) {
          const { s, w, wood } = c;
          const { WOOD, sheltered } = E;
          return sheltered(s, w) ? null : wood(WOOD.shelter, "a shelter");
        },
        run(c, E) {
          const { s, world, code, r, inv, spend } = c;
          const { WOOD, caveHere, here, sheltered } = E;
          if (caveHere(s, world)) return r(false, "The cave already shelters you here.");
          if (E.hutHere(s)) return r(false, "You already have a hut here.");
          if (sheltered(s)) return r(false, "You already have a shelter here.");
          if (code === "R") return r(false, "The rocks are too hard to build on.");
          if (code === "M") return r(false, "The swamp is too wet to build on.");
          if (!E.canPayBuild(inv, { wood: WOOD.shelter })) return r(false, "You need " + WOOD.shelter + " wood.");
          E.payBuild(inv, { wood: WOOD.shelter });
          const notes = spend(), note = E.useTool(s, "hammer"); if (note) notes.push(note);
          s.shelters = [...(s.shelters || []), here(s)].slice(-6);
          return r(true, "You build a shelter.", notes);
        }
      },
      sleep: {
        ticks: 8, base: null, needs: "nothing (a shelter and fire make it safe)", info: "sleep 8 ticks",
        // Someone who knows to keep off the bare ground sleeps under cover: for a sleep after a journey the wood (or, with no forest near, the leaves) is gathered before setting out.
        bill: (s, st, away, q) => !away || !q.knows(s, "bed") ? {} : q.hasNear(s, "forest") ? { wood: WOOD.shelter } : q.hasNear(s, "forage") ? { leaves: BED.leaves } : {},
        prep(c, E) {
          const { s, w, inv, wood } = c;
          const { ACTS, BED, WOOD, bedHere, builder, fireNear, homeGo, isNight, nearKind, predatorRisk, predatorsKnown, recalls, sheltered, stormy, tile, weatherOf } = E;
          // Anyone sleeps in the shelter (or on the bed) he already has when it is close, instead of lying down rough or building a second one.
          const home = homeGo(s, w, "You have a shelter close by, so you go back to it to sleep.", "You have a bed close by, so you go back to it to sleep.");
          if (home) return home;
          // Nobody sleeps in the open under lightning: cover first, whoever he is.
          if (weatherOf(s) === "thunder" && !sheltered(s, w))
            return wood(WOOD.shelter, "a shelter") || (inv.wood >= WOOD.shelter ? { act: "shelter", why: "Lightning is cracking overhead, so you build a shelter before sleeping." } : null);
          // A fire before sleeping: against the cold under cover, or against night predators wherever he lies (a sleeper
          // cannot stoke, so a fire that will not last the sleep is fed first). predatorOnly is for someone who has seen
          // the sign but knows nothing of beds: the lesson he has learned still gets him a fire.
          const fireStep = predatorOnly => {
            const cold = isNight(s.time) || weatherOf(s) !== "clear";
            // Hunted only if the sleep reaches the night, and as if the fire were out: it may not last the sleep.
            const hunted = predatorRisk({ ...s, fires: [], torchUntil: 0 }, w) >= 0.01 && Array.from({ length: ACTS.sleep.ticks }, (_, i) => isNight(s.time + i + 1)).some(Boolean);
            if ((hunted || cold && !predatorOnly) && inv.wood >= WOOD.stoke && (s.fires || []).some(f => f.until > s.time && Math.abs(f.x - s.x) + Math.abs(f.y - s.y) <= 1 && f.until - s.time <= ACTS.sleep.ticks))
              return { act: "stoke", why: "The fire will not last the night, so you feed it before sleeping." };
            if (!fireNear(s) && !stormy(s, w) && inv.wood >= WOOD.fire && (hunted || !predatorOnly && sheltered(s, w) && cold))
              return { act: "fire", why: hunted ? "Something hunts after dark, so you light a fire before sleeping." : "It is cold out, so you light a fire before sleeping." };
            return null;
          };
          if (!recalls(s, "bed")) return predatorsKnown(s) ? fireStep(true) : null;
          const code = tile(w, s.x, s.y), rough = code !== "R" && code !== "M" && code !== "W" || E.caveHere(s, w); // the cave floor takes a bed like a shelter floor
          // A camp for the night: a shelter, and a bed of leaves inside it when the leaves are already in the pack (the dusk camp and the planner gather them in daylight, not now); with no wood, a bed alone.
          if (rough && !sheltered(s, w) && !bedHere(s)) {
            const roof = wood(WOOD.shelter, "a shelter");
            if (roof) return roof;
            if (inv.wood >= WOOD.shelter) return { act: "shelter", why: "You know bare ground makes for poor rest, so you build a shelter first." };
            if (inv.leaves >= BED.leaves) return { act: "bed", why: "You know bare ground makes for poor rest, so you make a bed of leaves first." };
            if (nearKind(s, w, "forage")) return { act: "forage", why: "There is no wood about, so you gather leaves for a bed." };
          } else if (rough && sheltered(s, w) && !bedHere(s) && builder(s)) {
            if (inv.leaves >= BED.leaves) return { act: "bed", why: "You lay a bed of leaves in the shelter before lying down." };
          }
          return fireStep(false);
        },
        run(c, E) {
          const { s, world, rng, a, r } = c;
          const { STIFF_TICKS, advance, bedHere, caveHere, sheltered } = E;
          const bare = !sheltered(s, world) && !bedHere(s), notes = advance(s, a.ticks, "sleep", rng, world);
          if (bare && !s.over) { s.stiff = s.time + STIFF_TICKS; notes.push("You wake stiff and sore from the bare ground."); }
          return r(true, caveHere(s, world) ? (bedHere(s) ? "You sleep on a bed of leaves in the cave." : "You sleep in the cave, out of the weather.") : E.hutHere(s) && bedHere(s) ? "You sleep on a bed of leaves in your hut." : E.hutHere(s) ? "You sleep in your hut, warm and dry." : sheltered(s) && bedHere(s) ? "You sleep on a bed of leaves under your shelter." : sheltered(s) ? "You sleep under your shelter." : bedHere(s) ? "You sleep on your bed of leaves." : "You sleep rough.", notes);
        }
      },
      treat: {
        ticks: 2, base: null, needs: "medicine or herbs, and an injury or illness", info: "treat an injury or illness (medicine, ground from herbs in a mortar, treats both together; a herb treats the worse one); {\"act\":\"treat\",\"item\":\"dog\"} treats the dog instead",
        skill: "medicine",
        trains: ["medicine"],
        worky: true,
        bill: (s, st) => s.injury || s.illness || st?.item === "dog" ? (s.inv?.medicine > 0 ? {} : { herbs: 1 }) : {},
        prep(c, E) {
          const { s, w, inv, step } = c;
          const { recalls, nearKind } = E;
          const dogHurt = E.dogPresent(s) && E.dogOf(s).injury > 0;
          return !inv.herbs && !inv.medicine && (s.injury || s.illness || step?.item === "dog" && dogHurt) && recalls(s, "treat") && nearKind(s, w, "forage") ? { act: "forage", why: "You know the right herbs help, so you look for some first." } : null;
        },
        run(c, E) {
          const { s, r, inv, spend, opts } = c;
          const dog = E.dogOf(s), forDog = opts?.item === "dog" || (!s.injury && !s.illness && E.dogPresent(s) && dog.injury > 0);
          if (forDog) {
            if (!E.dogPresent(s)) return r(false, "There is no dog here to treat.");
            if (!dog.injury) return r(false, dog.name + " needs no treatment.");
            if (!inv.medicine && !inv.herbs) return r(false, "You have no herbs or medicine for " + dog.name + ".");
            if (inv.medicine > 0) inv.medicine--; else inv.herbs--;
            const notes = spend();
            s.dog = { ...dog, injury: dog.injury - 1, hp: Math.min(E.DOG.hp, dog.hp + 2), trust: Math.min(100, dog.trust + 5) };
            return r(true, "You clean and bind " + dog.name + "'s wound. He licks your hand and settles.", notes);
          }
          if (!s.injury && !s.illness) return r(false, "You need no treatment.");
          const care = ticks => { // remedy care: rest does more good while it lasts (tick, survival.js)
            if (s.illness > 0) s.sick = { ...E.cleanSick(s.sick, s.time, s.illness), careUntil: Math.max(s.sick?.careUntil || 0, s.time + ticks), changed: s.time };
            else s.sick = E.emptySick();
          };
          if (inv.medicine > 0) { // ground medicine does both jobs at once, and a little good besides
            inv.medicine--;
            const notes = spend(), both = s.injury > 0 && s.illness > 0;
            if (s.injury > 0) s.injury--;
            if (s.illness > 0) s.illness--;
            if (s.hp < s.max) s.hp++;
            care(36);
            return r(true, both ? "You take your medicine. It eases your injury and your illness together." : "You take your medicine and feel it work.", notes);
          }
          if (!inv.herbs) return r(false, "You have no herbs or medicine.");
          inv.herbs--;
          const notes = spend(), what = s.injury >= s.illness ? "injury" : "illness";
          s[what]--;
          care(24);
          return r(true, "You treat your " + what + (what === "illness" && s.illness > 0 ? "; you are " + E.illnessLabel(s) + " now, and rest will do more good" : "") + ".", notes);
        }
      },
      stoke: {
        ticks: 1, base: null, needs: "a fire next to you and " + WOOD.stoke + " wood", info: "add wood to a burning fire so it lasts longer (the engine already does this by itself when a fire next to you runs low)",
        at: "fire",
        prep(c, E) {
          const { wood } = c;
          const { WOOD } = E;
          return wood(WOOD.stoke, "the fire");
        },
        run(c, E) {
          const { s, r, inv, spend } = c;
          const { WOOD, fireNear, stokeFire } = E;
          if (!fireNear(s)) return r(false, "There is no fire next to you.");
          if (inv.wood < WOOD.stoke) return r(false, "You need " + WOOD.stoke + " wood.");
          if (!stokeFire(s)) return r(false, "The fire is already burning well.");
          return r(true, "You feed the fire.", spend());
        }
      },
      spear: {
        ticks: 2, base: null, needs: WOOD.spear + " wood", info: "carve a spear (better fishing and hunting; it wears out after " + TOOLS.spear.uses + " uses)",
        skill: "crafting",
        trains: ["crafting"],
        worky: true, labour: true,
        bill: (s) => s.tools?.spear > 0 ? {} : { wood: WOOD.spear },
        prep(c, E) {
          const { s, wood } = c;
          const { WOOD, hasTool } = E;
          return hasTool(s, "spear") ? null : wood(WOOD.spear, "a spear");
        },
        run(c, E) {
          const { s, r, inv, spend } = c;
          const { TOOLS, WOOD, hasTool } = E;
          if (hasTool(s, "spear")) return r(false, "You already have a spear.");
          if (inv.wood < WOOD.spear) return r(false, "You need " + WOOD.spear + " wood.");
          inv.wood -= WOOD.spear;
          const notes = spend();
          s.tools = { ...s.tools, spear: TOOLS.spear.uses };
          delete s.spear;
          return r(true, "You carve a wooden spear.", notes);
        }
      },
      signal: {
        ticks: 4, base: null, needs: "rocks, " + WOOD.signal + " wood, a new day each time", info: "light a signal fire for rescue: only counts on a day a ship passes, and cannot be lit in rain, storm or thunderstorm (a signal mirror flashed in clear daylight is the other way to be seen)",
        skill: "firemaking",
        trains: ["firemaking"],
        worky: true, labour: true,
        bill: (s, st, away, q) => ({ wood: WOOD.signal }),
        prep(c, E) {
          const { s, wood } = c;
          const { WOOD, dayNum } = E;
          return s.signalDays.includes(dayNum(s.time)) || E.raining(s) ? null : wood(WOOD.signal, "a signal fire");
        },
        run(c, E) {
          const { s, code, r, inv, spend } = c;
          const { ESCAPE_SIGNALS, SIGNAL_TICKS, WOOD, dayNum, moodGrant } = E;
          // Rain and an already-lit signal refuse wherever he stands (prep does not walk him to the rocks then), so they come before the tile.
          if (E.raining(s)) return r(false, "The rain drowns the signal before it can smoke.");
          if (s.signalDays.includes(dayNum(s.time))) return r(false, "You already lit a signal today.");
          if (code !== "R") return r(false, "A signal fire needs high ground: go to the rocks.");
          if (inv.wood < WOOD.signal) return r(false, "You need " + WOOD.signal + " wood.");
          inv.wood -= WOOD.signal;
          const seen = E.shipToday(s), day = dayNum(s.time), notes = spend();
          s.fires = [...(s.fires || []), { x: s.x, y: s.y, until: s.time + SIGNAL_TICKS, signal: true }].slice(-6); // signal: additive, so the painter can raise its tall smoke column; an old save's fires are plain campfires
          notes.push(...moodGrant(s, "hopeful")); // lighting a signal is hope, seen or not; a seen one also lifts the mood target (mood.js)
          if (!seen) return r(true, "Your signal fire burns, but no ship passes to see it.", notes);
          s.signalDays = [...s.signalDays, day].slice(-ESCAPE_SIGNALS);
          if (s.signalDays.length >= ESCAPE_SIGNALS) { s.escaped = s.over = true; s.cause = "rescued"; return r(true, "The third ship to see your smoke turns for shore. You are rescued!", notes); }
          return r(true, "A ship dips its flag at your smoke (" + s.signalDays.length + "/" + ESCAPE_SIGNALS + ").", notes);
        }
      },
      respects: {
        ticks: 2, base: null, needs: "a found predecessor's grave (goto remains), once a day at each grave", info: "pay respects at a predecessor's grave: remembered and inspired for two days, and a small lesson in the skill they were best at. Once a day at each grave",
        at: "remains",
        run(c, E) {
          const { s, r, spend } = c;
          const camp = E.foundCamps(s).find(k => k.x === s.x && k.y === s.y);
          if (!camp) return r(false, "There is no grave here. Find an old camp first; its cairn is the grave.");
          const day = E.dayNum(s.time);
          if (camp.respectsDay === day) return r(false, "You have already paid your respects at " + camp.who + "'s grave today. The lesson keeps until tomorrow.");
          camp.respectsDay = day;
          const notes = spend(), skill = camp.skill || "foraging";
          s.xp = { ...s.xp, [skill]: Math.min(1000, (s.xp?.[skill] || 0) + 5) }; // a small lesson, bounded by the day and the grave
          notes.push(...E.moodGrant(s, "remembered"), ...E.moodGrant(s, "inspired"));
          return r(true, "You kneel at " + camp.who + "'s cairn and read the carving: \"" + camp.who + " — " + camp.days + " day" + (camp.days > 1 ? "s" : "") + ", " + camp.cause + ".\" Their " + skill + " lesson settles in (+5 " + skill + " xp).", notes);
        }
      },
      flash: {
        ticks: 2, base: null, needs: "a signal mirror, high ground (rocks or a lookout), clear daytime, once a day", info: "flash a signal mirror at a passing ship: only counts on a ship day in clear daylight, with its own odds (a lookout helps); a seen flash counts like a seen signal fire. Never done unasked",
        skill: "crafting", trains: ["crafting"], at: "rocks",
        run(c, E) {
          const { s, code, r, inv, rng, spend } = c;
          const { ESCAPE_SIGNALS, dayNum, moodGrant } = E;
          if (!inv.mirror) return r(false, "You have no signal mirror. Polish a shell with stones at a workbench.");
          if (s.signalDays.includes(dayNum(s.time))) return r(false, "A ship has already seen your signal today.");
          if (s.mirrorDay === dayNum(s.time)) return r(false, "You have already flashed the mirror today; the sun will not wait for a second try.");
          if (!E.mirrorSky(s)) return r(false, "No sun to flash: the mirror needs clear daylight (calm, clear or heat, and not night).");
          if (code !== "R" && !E.lookoutHere(s)) return r(false, "A mirror flash needs high ground: go to the rocks, or climb a lookout.");
          s.mirrorDay = dayNum(s.time);
          const notes = spend();
          notes.push(...moodGrant(s, "hopeful")); // flashing at the horizon is hope, seen or not
          if (!E.shipToday(s)) return r(true, "You flash the mirror at an empty horizon. No ship passes to see it. (" + E.shipHint(s).text + ")", notes);
          if (rng() >= E.mirrorOdds(s)) return r(true, "You flash the mirror at the passing sail, again and again. It does not turn. Perhaps tomorrow, or smoke would carry further.", notes);
          s.signalDays = [...s.signalDays, dayNum(s.time)].slice(-ESCAPE_SIGNALS);
          if (s.signalDays.length >= ESCAPE_SIGNALS) { s.escaped = s.over = true; s.cause = "rescued"; return r(true, "The third ship to catch your flash turns for shore. You are rescued!", notes); }
          return r(true, "Far out, the sail dips in answer to your flash (" + s.signalDays.length + "/" + ESCAPE_SIGNALS + ").", notes);
        }
      },
      bed: {
        ticks: 4, base: null, needs: BED.leaves + " leaves, dry ground to build on", info: "make a bed of leaves on this tile; inside a shelter it is the best rest, on open ground it is better than bare earth and spares you the stiffness",
        skill: "building",
        trains: ["building"],
        worky: true, labour: true,
        bill: (s, st, away, q) => ({ leaves: BED.leaves }),
        prep(c, E) {
          const { s, w, inv } = c;
          const { BED, nearKind } = E;
          return inv.leaves < BED.leaves && nearKind(s, w, "forage") ? { act: "forage", why: "You need " + BED.leaves + " leaves for a bed, so you gather some first." } : null;
        },
        run(c, E) {
          const { s, world, code, r, inv, spend } = c;
          const { BED, bedHere, caveHere, here, sheltered } = E;
          if (bedHere(s)) return r(false, "You already have a bed here.");
          if (code === "R" && !caveHere(s, world)) return r(false, "The rocks are too hard to make a bed on.");
          if (code === "M") return r(false, "The swamp is too wet for a bed.");
          if (code === "W") return r(false, "You cannot make a bed on water.");
          if (inv.leaves < BED.leaves) return r(false, "You need " + BED.leaves + " leaves.");
          inv.leaves -= BED.leaves;
          const notes = spend();
          s.beds = [...(s.beds || []), here(s)].slice(-6);
          return r(true, caveHere(s, world) ? "You lay a bed of leaves in the cave." : sheltered(s) ? "You lay a bed of leaves inside your shelter." : "You make a bed of leaves.", notes);
        }
      },
      rack: {
        ticks: 4, base: null, needs: WOOD.rack + " wood, dry ground to build on", info: "build a drying rack on this tile (at most 3): raw food hung on it keeps far longer dried; sun on sand dries faster, a fire beside it smokes",
        skill: "building",
        trains: ["building"],
        worky: true, labour: true,
        bill: (s, st, away, q) => ({ wood: WOOD.rack }),
        prep(c, E) {
          const { s, wood } = c;
          const { MAX_RACKS, WOOD, rackAt } = E;
          return rackAt(s, s.x, s.y) || (s.racks || []).length >= MAX_RACKS ? null : wood(WOOD.rack, "a drying rack");
        },
        run(c, E) {
          const { s, code, r, inv, spend } = c;
          const { MAX_RACKS, WOOD, rackAt } = E;
          if (rackAt(s, s.x, s.y)) return r(false, "You already have a drying rack here.");
          if ((s.racks || []).length >= MAX_RACKS) return r(false, "You cannot keep up more than " + MAX_RACKS + " racks.");
          if (code === "R") return r(false, "The rocks are too hard to build on.");
          if (code === "M") return r(false, "The swamp is too wet to build on.");
          if (code === "W") return r(false, "You cannot build a rack on water.");
          if (!E.canPayBuild(inv, { wood: WOOD.rack })) return r(false, "You need " + WOOD.rack + " wood.");
          E.payBuild(inv, { wood: WOOD.rack });
          const notes = spend(), note = E.useTool(s, "hammer"); if (note) notes.push(note);
          s.racks = [...(s.racks || []), [s.x, s.y]].slice(-MAX_RACKS);
          return r(true, "You build a drying rack.", notes);
        }
      },
      dry: {
        ticks: 2, base: null, needs: "a drying rack and raw food", info: "hang all your raw food on the nearest rack to dry (about a day of dry weather; rain pauses it, heat, a calm spell and sun on sand are faster, fog and cold slow it, a fire beside the rack smokes it in about 8 ticks)",
        skill: "cooking",
        trains: ["cooking"],
        worky: true,
        at: "rack",
        // Smoking keeps a fire going, so a plan that dries beside a burning fire gathers a log for it first.
        bill: (s, st, away, q) => q.smoking(s) ? { wood: WOOD.stoke } : {},
        prep(c, E) {
          const { s, w, inv, wood } = c;
          const { WOOD, nearKind, raw } = E;
          if (!raw(s) || nearKind(s, w, "rack")) return null;
          return wood(WOOD.rack, "a drying rack") || (inv.wood >= WOOD.rack ? { act: "rack", why: "You need a rack to dry food on, so you build one first." } : null);
        },
        run(c, E) {
          const { s, r, inv, spend } = c;
          const { DRY_TICKS, RAW, rackAt, raw, unstock } = E;
          if (!rackAt(s, s.x, s.y)) return r(false, "There is no drying rack here.");
          if (!raw(s)) return r(false, "You have nothing raw to dry.");
          if ((s.drying || []).filter(d => d.x === s.x && d.y === s.y).length >= 4) return r(false, "The rack is full.");
          const notes = spend(), hung = [];
          for (const k of RAW) { const n = unstock(s, k, inv[k]); if (n) { s.drying = [...(s.drying || []), { x: s.x, y: s.y, kind: k, n, done: s.time + DRY_TICKS }]; hung.push(n + " " + k); } }
          if (!hung.length) return r(false, "The raw food has rotted before you could hang it.", notes);
          return r(true, "You hang " + hung.join(" and ") + " on the rack to dry.", notes);
        }
      },
      collect: {
        ticks: 1, base: null, needs: "dried food ready on a rack", info: "take the dried food off the rack (dried food keeps for about ten days)",
        worky: true,
        at: "rack",
        prep(c, E) {
          const { s } = c;
          const ready = (s.drying || []).find(d => s.time >= d.done && !(d.x === s.x && d.y === s.y));
          return ready ? { act: "goto", x: ready.x, y: ready.y, why: "The dried food is ready, so you go to collect it." } : null;
        },
        run(c, E) {
          const { s, r, spend } = c;
          const { rackAt, stock } = E;
          if (!rackAt(s, s.x, s.y)) return r(false, "There is no drying rack here.");
          const here = (s.drying || []).filter(d => d.x === s.x && d.y === s.y), ready = here.filter(d => s.time >= d.done);
          if (!here.length) return r(false, "There is nothing on the rack.");
          if (!ready.length) return r(false, "Nothing on the rack is ready yet.");
          const notes = spend();
          s.drying = s.drying.filter(d => !ready.includes(d));
          let n = 0;
          for (const d of ready) { stock(s, "dried", d.n); n += d.n; }
          return r(true, "You collect " + n + " portion" + (n > 1 ? "s" : "") + " of dried food.", notes);
        }
      },
      set: {
        ticks: 3, base: null, needs: "materials and a place: snare = 2 wood, 2 leaves in forest or grass; fishtrap = 3 wood, 3 leaves beside water (at most 4 traps, one to a tile)",
        info: "set a trap that catches food while you are away, checked later with check: {\"act\":\"set\",\"item\":\"snare\"} or {\"act\":\"set\",\"item\":\"fishtrap\"}; unnamed, whichever this place suits. The longer it sits (up to a day) the likelier a catch; left too long, the catch is robbed. A trap stands 6 checks, then breaks",
        skill: "crafting",
        trains: ["crafting", "hunting"],
        worky: true, labour: true,
        bill: (s, st) => TRAPS[st.item]?.make || { wood: 3, leaves: 3 }, // unnamed: gather for the dearer one
        prep(c, E) {
          const { s, w, step } = c;
          const { MAX_TRAPS, TRAPS, atKind } = E;
          if ((s.traps || []).length >= MAX_TRAPS) return null; // the act itself says why not, in place
          // Unnamed, gather for whichever trap this tile suits (a snare, if he will walk to one).
          const kind = TRAPS[step.item] ? step.item : atKind(s, w, "fishtrap", s.x, s.y) && !atKind(s, w, "snare", s.x, s.y) ? "fishtrap" : "snare";
          return gatherFor(c, E, TRAPS[kind].make, "a " + TRAPS[kind].name);
        },
        run(c, E) {
          const { s, opts, r, code, water, inv, spend } = c;
          const { MAX_TRAPS, TRAPS, spent, trapAt } = E;
          const kind = TRAPS[opts?.item] ? opts.item : water && code !== "F" && code !== "G" ? "fishtrap" : "snare", d = TRAPS[kind];
          if ((s.traps || []).length >= MAX_TRAPS) return r(false, "You cannot keep up more than " + MAX_TRAPS + " traps.");
          if (trapAt(s, s.x, s.y)) return r(false, "You already have a trap here.");
          if (kind === "snare" && code !== "F" && code !== "G") return r(false, "A snare needs forest or grass.");
          if (kind === "fishtrap" && !water) return r(false, "A fish trap needs water next to it.");
          if (spent(s, d.stock, s.x, s.y)) return r(false, kind === "snare" ? "The game has moved off from here; a snare would catch nothing." : "This stretch is fished out; a fish trap would catch nothing.");
          if (Object.entries(d.make).some(([m, n]) => inv[m] < n)) return r(false, "You need " + costText(d.make) + " for a " + d.name + ".");
          for (const [m, n] of Object.entries(d.make)) inv[m] -= n;
          const notes = spend();
          s.traps = [...(s.traps || []), { x: s.x, y: s.y, kind, set: s.time, checked: s.time, uses: d.uses }];
          const out = r(true, "You set a " + d.name + ". Check it in a few hours; a day is best, longer risks the catch being robbed.", notes);
          out.item = kind; // playback draws the right trap
          return out;
        }
      },
      check: {
        ticks: 2, base: null, needs: "a trap you have set", info: "check the nearest trap (or the one here): take any catch and reset it; a catch left too long may have been robbed, and a trap breaks after 6 checks",
        skill: "hunting",
        trains: ["hunting"],
        worky: true,
        at: "trap",
        prep(c, E) {
          const { s } = c;
          // The trap that has sat longest is the one worth the walk, as with dried food ready on a rack.
          const due = [...(s.traps || [])].sort((a, b) => a.set - b.set)[0], here = E.trapAt(s, s.x, s.y);
          if (here && s.time - here.set >= 12) return null; // a due trap underfoot is checked, not an older one across the island
          return due && !(due.x === s.x && due.y === s.y) && s.time - due.set >= 12 ? { act: "goto", x: due.x, y: due.y, why: "Your " + E.TRAPS[due.kind].name + " has been set a while, so you go to check it." } : null;
        },
        run(c, E) {
          const { s, world, r, spend } = c;
          const { TRAPS, stock, take, trapAt, trapOutcome } = E, trap = trapAt(s, s.x, s.y);
          if (!trap) return r(false, "There is no trap here.");
          const d = TRAPS[trap.kind], at = s.time;
          if (at - trap.set < 2) return r(false, "You only just set the " + d.name + ". Give it a few hours.");
          const out = trapOutcome(s, world, trap, at), notes = spend();
          trap.checked = at; trap.uses--;
          let ok = false, msg;
          if (out.kind === "caught") {
            take(s, out.stock, trap.x, trap.y); // the catch comes out of the tile, like a hunt or a catch by hand
            stock(s, out.food, 1, out.catchAt); // stamped when it was caught, so it has aged in the trap
            for (const [k, n] of Object.entries(out.extra || {})) stock(s, k, n);
            ok = true;
            msg = "Your " + d.name + " has caught " + (out.food === "fish" ? "a fish" : out.food === "crab" ? "a crab" : out.prey === "bird" ? "a bird, and you keep the feathers" : out.prey === "snake" ? "a snake, safely dead in the loop" : "small game") + "." + (at - out.catchAt >= 24 ? " It has been there a while and smells it." : "");
          } else if (out.kind === "robbed") {
            take(s, out.stock, trap.x, trap.y);
            msg = "Something got to your " + d.name + " first: " + (out.food === "fish" || out.food === "crab" ? "scales and a torn net" : "fur, blood and a sprung loop") + ", and the catch is gone.";
          } else msg = "Your " + d.name + " is empty.";
          if (trap.uses <= 0) { s.traps = s.traps.filter(t => t !== trap); notes.push("The " + d.name + " breaks apart as you handle it."); }
          else { trap.set = s.time; msg += " You reset it."; }
          return r(ok, msg, notes);
        }
      },
      search: {
        ticks: 3, base: null, needs: "a place you have found: the wreck, the cave or the spring", info: "search a found place: {\"act\":\"search\",\"item\":\"wreck\"} loots the wreck once (wood, a container, a knife, a garment; broken timbers can hurt you, worse in a storm), searching the cave turns up loose stones but risks a fall in the dark without a fire, and the spring is clean water that never runs dry. Unnamed, the nearest found place",
        skill: "foraging",
        trains: ["foraging"],
        worky: true, labour: true,
        at: "site",
        run(c, E) {
          const { s, world, rng, opts, r, inv, spend } = c;
          const { GARMENTS, MAX_LEVEL, SITES, TOOLS, fireNear, siteAt, siteState, spent, stock, take, toolUses, weatherOf } = E;
          const site = siteAt(world, s.x, s.y), want = SITES[opts?.item] ? opts.item : null;
          if (!site) return r(false, "There is nothing here worth searching. Find the wreck, the cave or the spring first.");
          if (want && site.kind !== want) return r(false, "You are at " + SITES[site.kind].title + ", not " + SITES[want].title + ".");
          const kind = site.kind, state = siteState(s, kind);
          s.sites = { ...s.sites, [kind]: { ...state, seen: true } }; // standing in it, he has found it
          const hurt = (risk, what) => risk > 0 && rng() < risk && s.injury < MAX_LEVEL ? (s.injury++, " " + what) : "";
          if (kind === "spring") return r(true, "You search around the spring. The water bubbles up clear and cold, and the pool never seems to drop: drink or fill here whenever you like.", spend());
          if (kind === "cave") {
            if (spent(s, "gather", s.x, s.y)) return r(false, "The loose stones in the cave are picked clean for now.");
            const notes = spend(), n = 2 + Math.floor(rng() * 2);
            inv.stones = Math.min(99, inv.stones + n); take(s, "gather");
            // In the dark he feels his way and can fall; a fire beside him, or a lit torch in hand, makes it safe.
            return r(true, "You search the cave and gather " + n + " loose stones from the floor." + hurt(fireNear(s) || E.torchLit(s) ? 0 : SITES.cave.hurt, "In the dark you slip on the wet rock and hurt yourself. A fire or a torch would have shown the way."), notes);
          }
          if (state.looted) return r(false, "The wreck is picked clean. Nothing is left but ribs and weed.");
          s.sites[kind] = { seen: true, looted: true };
          const notes = spend(), got = [];
          stock(s, "wood", 6); got.push("6 wood");
          stock(s, "pot", 1); got.push("a clay pot");
          if ((toolUses(s, "knife") || 0) < TOOLS.knife.uses) { s.tools = { ...s.tools, knife: TOOLS.knife.uses }; got.push("a stone knife"); }
          if (!(s.gear || []).includes("jacket") && s.worn?.body !== "jacket") {
            s.gear = [...(s.gear || []), "jacket"].slice(-8); s.wear = { ...s.wear, jacket: GARMENTS.jacket.life }; got.push("a jacket");
          }
          const list = got.length < 2 ? got.join("") : got.slice(0, -1).join(", ") + " and " + got[got.length - 1];
          // Broken timbers and shifting wreckage: a storm makes the whole hulk move.
          return r(true, "You search the wreck and haul out " + list + "." + hurt(["storm", "thunder"].includes(weatherOf(s)) ? SITES.wreck.hurtStorm : SITES.wreck.hurt, "A broken timber shifts and cuts you as you climb out."), notes);
        }
      },
      make: {
        ticks: 3, base: null, needs: "materials: " + [...Object.entries(GARMENTS).filter(([, g]) => g.make), ...Object.entries(Items).filter(([, it]) => it.make), ...Object.entries(TOOLS)].map(([k, g]) => k + " = " + Object.entries(g.make).map(([m, n]) => n + " " + m).join(", ") + (g.bench ? " (at a workbench)" : "") + (g.mortar ? " (needs a mortar)" : "")).join("; "),
        info: "sew a garment (leafcloak, feathercloak, hidecoat, hidecap; a sewing kit halves the cost) and put it on, make a water container (flask holds 2 drinks, pot holds 4; both can boil), worked goods (arrows, raft parts and a signal mirror at a workbench, medicine ground in a mortar, clay bricks, rope twisted from leaves, a torch), or make a tool (axe, knife and line by hand anywhere; hammer, saw, shovel, fishing rod, bow and mortar are bench work and need a workbench to stand at; tools wear out and can be repaired, or made again when broken): {\"act\":\"make\",\"item\":\"axe\"}",
        skill: "crafting",
        trains: ["crafting"],
        worky: true, labour: true,
        bill: (s, st) => GARMENTS[st.item]?.make || Items[st.item]?.make || TOOLS[st.item]?.make || {},
        prep(c, E) {
          const { s, step, inv } = c;
          const { GARMENTS, Items, TOOLS, hasTool } = E;
          const recipe = E.garmentMake(s, step.item) || Items[step.item]?.make || TOOLS[step.item]?.make;
          if (!recipe || (Items[step.item]?.holds && inv[step.item] > 0) || (TOOLS[step.item] && hasTool(s, step.item))) return null; // one of each is what he can carry
          if (GARMENTS[step.item] && (s.worn?.[GARMENTS[step.item].slot] === step.item || (s.gear || []).includes(step.item))) return null;
          const name = GARMENTS[step.item]?.name || TOOLS[step.item]?.name || Items[step.item].name.toLowerCase();
          // Medicine needs a mortar first: gather for it, get to (or build) a bench, make it, then grind.
          if (Items[step.item]?.mortar && !hasTool(s, "mortar"))
            return gatherFor(c, E, TOOLS.mortar.make, "a mortar") || benchStep(c, E, "A mortar") || { act: "make", item: "mortar", why: "You need a mortar to grind medicine, so you make one first." };
          // Materials first, then the bench: gathering may walk him away from it, and prep is asked again after.
          return gatherFor(c, E, recipe, "a " + name) || (TOOLS[step.item]?.bench || Items[step.item]?.bench ? benchStep(c, E, "A " + name) : null);
        },
        run(c, E) {
          const { s, opts, r, inv, spend } = c;
          const { GARMENTS, Items, TOOLS, hasTool, stock, useTool, wearIt } = E;
          const tool = TOOLS[opts?.item];
          if (tool) {
            if (hasTool(s, opts.item)) return r(false, "You already have a " + tool.name + ".");
            if (tool.bench && !E.benchHere(s)) return r(false, "A " + tool.name + " needs a workbench: stand at one to make it.");
            if (Object.entries(tool.make).some(([m, n]) => inv[m] < n)) return r(false, "You need " + costText(tool.make) + " for a " + tool.name + ".");
            for (const [m, n] of Object.entries(tool.make)) inv[m] -= n;
            const notes = spend();
            s.tools = { ...s.tools, [opts.item]: tool.uses };
            delete s.spear;
            return r(true, "You make a " + tool.name + " (" + tool.info + "; " + tool.uses + " uses).", notes);
          }
          const it = Items[opts?.item];
          if (it?.make) {
            if (it.holds && inv[opts.item] > 0) return r(false, "You already have a " + it.name.toLowerCase() + ".");
            if (it.bench && !E.benchHere(s)) return r(false, it.name + " need a workbench: stand at one to make them.");
            if (it.mortar && !hasTool(s, "mortar")) return r(false, "You need a mortar to grind " + it.name.toLowerCase() + ".");
            if (Object.entries(it.make).some(([m, n]) => inv[m] < n)) return r(false, "You need " + costText(it.make) + " for " + it.name.toLowerCase() + ".");
            for (const [m, n] of Object.entries(it.make)) inv[m] -= n;
            const notes = spend(), n = it.yields || 1;
            if (it.mortar) { const note = useTool(s, "mortar"); if (note) notes.push(note); }
            stock(s, opts.item, n);
            return r(true, it.holds ? "You make a " + it.name.toLowerCase() + ". It holds " + it.holds + " drinks and can boil water over a fire."
              : "You make " + n + " " + it.name.toLowerCase() + ".", notes);
          }
          const g = GARMENTS[opts?.item];
          if (!g || !g.make) return r(false, "You do not know what to make.");
          const recipe = E.garmentMake(s, opts.item); // a sewing kit in hand halves the cloth
          if (Object.entries(recipe).some(([m, n]) => inv[m] < n)) return r(false, "You need " + costText(recipe) + " for a " + g.name + ".");
          if (s.worn?.[g.slot] === opts.item || (s.gear || []).includes(opts.item)) return r(false, "You already have a " + g.name + ".");
          for (const [m, n] of Object.entries(recipe)) inv[m] -= n;
          const notes = spend(), note = useTool(s, "needle"); if (note) notes.push(note);
          s.gear = [...(s.gear || []), opts.item];
          s.wear = { ...s.wear, [opts.item]: g.life };
          const worse = GARMENTS[s.worn?.[g.slot]], put = !worse || g.warm + g.rain > worse.warm + worse.rain;
          if (put) { wearIt(s, opts.item); return r(true, "You make a " + g.name + " and put it on.", notes); }
          return r(true, "You make a " + g.name + " and keep it in your pack.", notes);
        }
      },
      repair: {
        ticks: 2, base: null, needs: "a worn tool or garment and about half its recipe (bench tools are mended at a workbench)", info: "mend a tool or garment back to full, for about half what making it costs (a broken tool cannot be mended; make it again; a sewing kit halves garment mending): {\"act\":\"repair\",\"item\":\"axe\"}",
        skill: "crafting",
        trains: ["crafting"],
        worky: true, labour: true,
        bill: (s, st) => repairCost(s, repairTarget(s, st.item)) || {},
        prep(c, E) {
          const { s, step } = c;
          const { GARMENTS, TOOLS, repairCost } = E, item = repairTarget(s, step.item), cost = item && repairCost(s, item);
          if (!cost) return null;
          return gatherFor(c, E, cost, "mending your " + (TOOLS[item]?.name || GARMENTS[item].name))
            || (TOOLS[item]?.bench ? benchStep(c, E, "Mending your " + TOOLS[item].name) : null);
        },
        run(c, E) {
          const { s, opts, r, inv, spend } = c;
          const { GARMENTS, TOOLS, repairCost, toolUses, useTool } = E, item = repairTarget(s, opts?.item);
          if (!item) return r(false, "You have nothing that needs mending.");
          if (TOOLS[item] && toolUses(s, item) === 0) return r(false, "Your " + TOOLS[item].name + " is broken beyond mending. Make a new one.");
          if (TOOLS[item]?.bench && !E.benchHere(s)) return r(false, "Mending your " + TOOLS[item].name + " needs a workbench: stand at one to mend it.");
          const cost = repairCost(s, item), name = TOOLS[item]?.name || GARMENTS[item].name;
          if (!cost) return r(false, "Your " + name + " needs no mending.");
          if (Object.entries(cost).some(([m, n]) => inv[m] < n)) return r(false, "You need " + costText(cost) + " to mend your " + name + ".");
          for (const [m, n] of Object.entries(cost)) inv[m] -= n;
          const notes = spend();
          if (TOOLS[item]) s.tools = { ...s.tools, [item]: TOOLS[item].uses };
          else { s.wear = { ...s.wear, [item]: GARMENTS[item].life }; const note = useTool(s, "needle"); if (note) notes.push(note); }
          return r(true, "You mend your " + name + ". It is as good as new.", notes);
        }
      },
      wear: {
        ticks: 1, base: null, needs: "a garment you own", info: "put on a garment you carry: {\"act\":\"wear\",\"item\":\"jacket\"}",
        run(c, E) {
          const { s, opts, r, spend } = c;
          const { GARMENTS, wearIt } = E;
          const g = GARMENTS[opts?.item];
          if (!g) return r(false, "You do not know what to wear.");
          if (s.worn?.[g.slot] === opts.item) return r(false, "You are already wearing the " + g.name + ".");
          if (!(s.gear || []).includes(opts.item)) return r(false, "You do not have a " + g.name + ".");
          const notes = spend();
          wearIt(s, opts.item);
          return r(true, "You put on the " + g.name + ".", notes);
        }
      },
      strip: {
        ticks: 1, base: null, needs: "something worn", info: "take off a garment or a slot (body, head): {\"act\":\"strip\",\"item\":\"body\"}; clothes you take off stay in the pack",
        run(c, E) {
          const { s, opts, r, spend } = c;
          const { GARMENTS, SLOTS } = E;
          const key = opts?.item, slot = SLOTS.includes(key) ? key : GARMENTS[key]?.slot || "body", name = s.worn?.[slot];
          if (!name || (GARMENTS[key] && name !== key)) return r(false, "You are not wearing that.");
          const notes = spend();
          s.gear = [...new Set([...(s.gear || []), name])].slice(-8); s.worn = { ...s.worn, [slot]: null };
          return r(true, "You take off the " + GARMENTS[name].name + ".", notes);
        }
      },
      hut: building("hut", 8, {
        here: (E, s) => E.hutHere(s), count: s => (s.huts || []).length,
        done: "You upgrade your shelter to a hut: solid walls, a hide door and a proper roof.",
        prep(c, E) {
          const { s, inv, wood } = c, d = BUILDINGS.hut;
          if (E.hutHere(s) || (s.huts || []).length >= d.max) return null;
          const upgradable = (s.shelters || []).some(p => !(s.huts || []).includes(p));
          if (!upgradable) { // no shelter to upgrade: gather for both, put the shelter up, then upgrade it
            const total = E.WOOD.shelter + d.make.wood;
            return wood(total - (inv.planks || 0), "a shelter and a hut") || (E.buildHave(inv, "wood") >= total ? { act: "shelter", why: "A hut starts as a shelter, so you build one first." } : null);
          }
          return gatherFor(c, E, d.make, "a hut", true);
        },
        check(c, E) {
          const { s } = c;
          if (E.hutHere(s)) return "You already have a hut here.";
          if (!(s.shelters || []).includes(E.here(s))) return "A hut upgrades a shelter: build a shelter here first.";
          if ((s.huts || []).length >= BUILDINGS.hut.max) return "You cannot keep up more than " + BUILDINGS.hut.max + " huts.";
          return null;
        },
        put(s, E) { s.huts = [...(s.huts || []), E.here(s)].slice(-BUILDINGS.hut.max); }
      }),
      storage: building("storage", 6, {
        here: (E, s) => !!E.storeAt(s, s.x, s.y), count: s => (s.stores || []).length,
        done: "You dig a storage pit and line it with wood and stones.",
        put(s) { s.stores = [...(s.stores || []), { x: s.x, y: s.y, food: {} }]; }
      }),
      stash: {
        ticks: 1, base: null, needs: "a storage pit and food in the pack", info: "put the food you carry into the storage pit (up to 12 portions; it ages at half rate there, batches and their ages kept)",
        worky: true, at: "storage",
        prep(c, E) {
          const { s, inv } = c;
          if ((s.stores || []).length || !E.FOOD.some(k => inv[k] > 0)) return null;
          return gatherFor(c, E, BUILDINGS.storage.make, "a storage pit") || { act: "storage", why: "You need a storage pit first, so you dig one." };
        },
        run(c, E) {
          const { s, r, inv, spend } = c, { FOOD, STORE_CAP, storeAt } = E, pit = storeAt(s, s.x, s.y);
          if (!pit) return r(false, "There is no storage pit here.");
          const notes = spend();
          let room = STORE_CAP - E.storedCount(pit);
          if (room <= 0) return r(false, "The storage pit is full.", notes);
          // Oldest batches first, across kinds, so what would turn soonest is what gets the pit's slow ageing.
          const batches = FOOD.flatMap(k => {
            const list = (s.batches?.[k] || []).map(b => ({ k, b })), batched = list.reduce((n, e) => n + e.b[0], 0);
            if (inv[k] > batched) list.push({ k, b: [inv[k] - batched, s.time], loose: true }); // unbached food counts as fresh
            return list;
          }).sort((a, b) => a.b[1] - b.b[1]);
          const moved = [];
          for (const { k, b } of batches) {
            if (room <= 0) break;
            const n = Math.min(room, b[0], inv[k]);
            if (n <= 0) continue;
            b[0] -= n; inv[k] -= n; room -= n;
            const list = pit.food[k] = pit.food[k] || [], same = list.find(x => x[1] === b[1] && x[2] === s.time);
            if (same) same[0] += n; else list.push([n, b[1], s.time]);
            list.sort((a, b2) => a[1] - b2[1]);
            moved.push(n + " " + k);
          }
          for (const k of FOOD) if (s.batches?.[k]) s.batches[k] = s.batches[k].filter(b => b[0] > 0);
          if (!moved.length) return r(false, "You have no food to store.", notes);
          return r(true, "You stash " + moved.join(" and ") + " in the storage pit (" + E.storedCount(pit) + "/" + STORE_CAP + ").", notes);
        }
      },
      retrieve: {
        ticks: 1, base: null, needs: "food in a storage pit", info: "take the food out of the storage pit, oldest first; the time it spent ageing slowly there is credited back to its age",
        worky: true, at: "storage",
        run(c, E) {
          const { s, r, inv, spend } = c, { STORE_RATE, stock, storeAt } = E, pit = storeAt(s, s.x, s.y);
          if (!pit) return r(false, "There is no storage pit here.");
          if (!E.storedCount(pit)) return r(false, "The storage pit is empty.");
          const notes = spend(), got = [];
          for (const k of Object.keys(pit.food)) {
            const list = pit.food[k].sort((a, b) => a[1] - b[1]);
            while (list.length && inv[k] < 99) {
              const [n, stamp, at] = list[0], take = Math.min(n, 99 - inv[k]);
              // Half the pit time never counted against the food: credit it to the batch's stamp.
              stock(s, k, take, Math.min(s.time, stamp + Math.floor((s.time - at) * (1 - STORE_RATE))));
              list[0][0] -= take; if (!list[0][0]) list.shift();
              got.push(take + " " + k);
            }
            if (!list.length) delete pit.food[k];
          }
          if (!got.length) return r(false, "Your pack is full.", notes);
          return r(true, "You take " + got.join(" and ") + " from the storage pit.", notes);
        }
      },
      firepit: building("firepit", 4, {
        here: (E, s) => E.firepitAt(s, s.x, s.y), count: s => (s.firepits || []).length,
        done: "You ring a stone firepit, deep and sheltered from the wind.",
        put(s) { s.firepits = [...(s.firepits || []), [s.x, s.y]]; }
      }),
      hearth: {
        ticks: 6, base: null, needs: "a firepit under you and clay or bricks", info: "upgrade the firepit you stand on: clay hearth, then stone fireplace — longer fires, less wood, wind and rain kept out",
        skill: "building", trains: ["building"], worky: true, labour: true,
        bill: (s, st, away, q) => { const lv = q.fireLevelAt ? q.fireLevelAt(s, s.x, s.y) : 0; return lv >= 1 && lv < 3 ? { ...q.FIRE_LEVELS[lv + 1].make } : {}; },
        run(c, E) {
          const { s, r, inv, spend } = c, lv = E.fireLevelAt(s, s.x, s.y);
          if (!lv) return r(false, "There is no firepit here to upgrade. Ring one first (4 stones).");
          if (lv >= 3) return r(false, "The stone fireplace is as good as fire gets.");
          const next = E.FIRE_LEVELS[lv + 1];
          if (!E.canPayBuild(inv, next.make)) return r(false, "A " + next.name + " wants " + Object.entries(next.make).map(([m, n]) => n + " " + m).join(" and ") + ".");
          E.payBuild(inv, next.make);
          s.firepits = s.firepits.map(p => p[0] === s.x && p[1] === s.y ? [p[0], p[1], lv + 1] : p);
          const notes = spend();
          return r(true, lv + 1 === 2 ? "You line the pit with clay and brick it round: a clay hearth. Fires here burn longer and the rain barely reaches them."
            : "You raise stone walls and a chimney over the hearth: a stone fireplace. Wind and rain cannot touch a fire in it now.", notes);
        }
      },
      lookout: building("lookout", 8, {
        here: (E, s) => E.lookoutAt(s, s.x, s.y), count: s => (s.lookouts || []).length,
        done: "You raise a lookout platform on lashed poles.",
        put(s) { s.lookouts = [...(s.lookouts || []), [s.x, s.y]]; }
      }),
      climb: {
        ticks: 2, base: null, needs: "a lookout platform", info: "climb the lookout and look around: places within three tiles are spotted, animal sign nearby is read, and tomorrow's sky is judged from up high",
        skill: "foraging", trains: ["foraging"], worky: true, at: "lookout",
        run(c, E) {
          const { s, world, r, spend } = c;
          if (!E.lookoutAt(s, s.x, s.y)) return r(false, "There is no lookout platform here.");
          const notes = spend(), scan = E.scanLookout(s, world);
          if (scan.found.length) notes.push(...E.moodGrant(s, "inspired"));
          const bits = [];
          if (scan.found.length) bits.push("you spot " + scan.found.map(k => E.SITES[k].title).join(" and "));
          if (scan.sign.length) bits.push("sign nearby: " + scan.sign.join(", "));
          return r(true, "You climb the lookout and look around" + (bits.length ? ": " + bits.join("; ") + "." : ".") + " " + E.forecast(s).text + " " + E.shipHint(s).text, notes);
        }
      },
      garden: building("garden", 5, {
        here: (E, s) => !!E.gardenAt(s, s.x, s.y), count: s => (s.gardens || []).length,
        done: "You clear a garden plot and fence it with sticks and leaves.",
        put(s) { s.gardens = [...(s.gardens || []), { x: s.x, y: s.y, planted: null, done: null }]; }
      }),
      bench: building("bench", 5, {
        here: (E, s) => E.benchAt(s, s.x, s.y), count: s => (s.benches || []).length,
        done: "You build a workbench: a flat top on stout legs, with room to work.",
        put(s) { s.benches = [...(s.benches || []), [s.x, s.y]]; }
      }),
      plant: {
        ticks: 2, base: null, needs: "an empty garden plot and " + "2 berries", info: "plant berries in the garden plot; ripe in about three days (rain and summer hurry growth, cold, storm and winter slow it), then harvest",
        skill: "foraging", trains: ["foraging"], worky: true, at: "garden",
        prep(c, E) {
          const { s, inv } = c;
          if (!(s.gardens || []).some(t => t.planted == null)) {
            if ((s.gardens || []).length >= BUILDINGS.garden.max) return null; // refused in place
            return gatherFor(c, E, BUILDINGS.garden.make, "a garden plot") || { act: "garden", why: "You need a garden plot first, so you clear one." };
          }
          return inv.berries < E.PLANT_BERRIES && E.nearKind(s, c.w, "forage") ? { act: "forage", why: "You need berries to plant, so you gather some first." } : null;
        },
        run(c, E) {
          const { s, r, inv, spend } = c, plot = E.gardenAt(s, s.x, s.y);
          if (!plot) return r(false, "There is no garden plot here.");
          if (plot.planted != null) return r(false, E.gardenRipe(s, plot) ? "The berries are ripe: harvest them first." : "Something is already growing here.");
          if (inv.berries < E.PLANT_BERRIES) return r(false, "You need " + E.PLANT_BERRIES + " berries to plant.");
          E.unstock(s, "berries", E.PLANT_BERRIES);
          const notes = spend();
          plot.planted = s.time; plot.done = s.time + E.GROW_TICKS;
          return r(true, "You plant berries in the garden plot. They should ripen in about three days; rain will hurry them.", notes);
        }
      },
      harvest: {
        ticks: 2, base: null, needs: "a ripe garden plot", info: "harvest the ripe berries from the garden plot (about 5 portions, more in summer, fewer in winter; left too long past ripe, the crop rots)",
        skill: "foraging", trains: ["foraging"], worky: true, at: "garden",
        run(c, E) {
          const { s, r, spend } = c, plot = E.gardenAt(s, s.x, s.y);
          if (!plot) return r(false, "There is no garden plot here.");
          if (plot.planted == null) return r(false, "Nothing is planted here.");
          if (!E.gardenRipe(s, plot)) return r(false, "The berries are not ripe yet (about " + Math.max(1, Math.ceil((plot.done - s.time) / 24)) + " day" + (plot.done - s.time > 24 ? "s" : "") + " to go).");
          const notes = spend();
          plot.planted = null; plot.done = null;
          const n = E.gardenYield(s);
          E.stock(s, "berries", n);
          return r(true, "You harvest " + n + " portions of berries from the garden plot.", notes);
        }
      },
      salt: {
        ticks: 3, base: null, needs: "the shore, a clay pot and a fire", info: "boil seawater in a clay pot over a fire at the shore: 2 salt, which cures raw food so it keeps for weeks",
        skill: "cooking", trains: ["cooking"], worky: true, labour: true, at: "shore",
        bill: (s, st, away, q) => !away && q.fireNear(s) ? {} : { wood: WOOD.fire },
        prep(c, E) {
          const { s, w, inv, wood } = c;
          if (!inv.pot) return gatherFor(c, E, Items.pot.make, "a clay pot") || { act: "make", item: "pot", why: "You need a clay pot to boil seawater in, so you make one first." };
          if (!E.atKind(s, w, "shore", s.x, s.y)) { // go to the shore as a prep step, so prep is asked again there and the fire is lit beside the water
            const shore = E.findWhere(w, s, (x, y) => E.atKind(s, w, "shore", x, y));
            return shore ? { act: "goto", x: shore[0], y: shore[1], why: "Salt comes from seawater, so you go to the shore first.", arrive: "You arrive at the shore." } : null;
          }
          if (E.fireNear(s)) return null;
          if (E.stormy(s, w)) return null; // the act itself refuses in place
          return wood(WOOD.fire, "a fire to boil seawater") || (inv.wood >= WOOD.fire ? { act: "fire", why: "You need a fire to boil the seawater, so you light one." } : null);
        },
        run(c, E) {
          const { s, world, r, inv, spend } = c;
          if (!E.atKind(s, world, "shore", s.x, s.y)) return r(false, "Salt comes from seawater: go to the sand at the water's edge.");
          if (!inv.pot) return r(false, "You need a clay pot to boil seawater in.");
          if (!E.fireNear(s)) return r(false, "You need a fire next to you to boil the seawater down.");
          const notes = spend();
          E.stock(s, "salt", 2);
          return r(true, "You boil seawater in the pot until only salt is left: 2 salt.", notes);
        }
      },
      cure: {
        ticks: 2, base: null, needs: "salt and raw food (1 salt cures 3 portions)", info: "salt all your raw food: salted food keeps about twenty days, far longer than dried, and needs no rack or fire",
        skill: "cooking", trains: ["cooking"], worky: true,
        bill: s => ({ salt: Math.max(1, Math.ceil(Object.keys(Items).filter(k => Items[k].eat?.cooksTo).reduce((n, k) => n + (s.inv?.[k] || 0), 0) / 3)) }),
        prep(c, E) {
          const { inv, food } = c;
          if (!E.raw(c.s)) return food(true);
          const need = Math.ceil(E.raw(c.s) / 3);
          return inv.salt < need ? { act: "salt", why: "You need salt to cure the food, so you boil seawater first." } : null;
        },
        run(c, E) {
          const { s, r, inv, spend } = c;
          if (!E.raw(s)) return r(false, "You have nothing raw to salt.");
          const need = Math.ceil(E.raw(s) / 3);
          if (inv.salt < need) return r(false, "You need " + need + " salt to cure this much food (1 salt cures 3 portions).");
          inv.salt -= need;
          const notes = spend();
          let n = 0;
          for (const k of E.RAW) n += E.unstock(s, k, inv[k]);
          if (!n) return r(false, "The raw food has rotted before you could salt it.", notes);
          E.stock(s, "salted", n);
          return r(true, "You rub salt into " + n + " portion" + (n > 1 ? "s" : "") + " of raw food. Salted, it will keep for weeks.", notes);
        }
      },
      light: {
        ticks: 1, base: 0.8, needs: "a torch in the pack", info: "light a torch and carry the flame: it lights the dark, keeps night predators mostly off and makes the cave safe, for about 10 ticks; rain and sleep put it out",
        skill: "firemaking", trains: ["firemaking"], worky: true, labour: true,
        bill: () => ({ torch: 1 }),
        prep(c, E) {
          const { inv } = c;
          return inv.torch < 1 ? gatherFor(c, E, Items.torch.make, "a torch") || { act: "make", item: "torch", why: "You need a torch to light, so you make one first." } : null;
        },
        run(c, E) {
          const { s, world, r, inv, roll, spend, fate } = c;
          if (E.torchLit(s)) return r(false, "Your torch is already burning.");
          if (inv.torch < 1) return r(false, "You have no torch to light. Make one from wood and leaves.");
          if (E.stormy(s, world)) return r(false, "The storm snuffs out any flame you could raise. Build a shelter first.");
          inv.torch--;
          const ok = roll(), notes = spend();
          if (!ok) return r(false, "The torch head will not catch. It is wasted." + fate(false), notes);
          s.torchUntil = s.time + E.TORCH_TICKS;
          return r(true, "You light the torch and hold it high. The dark steps back." + fate(true), notes);
        }
      },
      raft: {
        ticks: 8, base: null, needs: "3 raft parts on the shore (or 1 part and 1 rope at a damaged raft to mend it)", info: "assemble a raft on the shore from 3 raft parts made at a workbench, then launch to sail for rescue; at a damaged raft, mend it with 1 part and 1 rope",
        skill: "building", trains: ["building"], worky: true, labour: true, at: "shore",
        bill: s => s.raft ? { raftpart: 1, rope: 1 } : { raftpart: 3 },
        prep(c, E) {
          const { s } = c;
          if (s.raft && s.raft.hull >= 100) return null; // refused in place, or walked to by approach
          return gatherFor(c, E, s.raft ? { raftpart: 1, rope: 1 } : { raftpart: E.RAFT_PARTS }, s.raft ? "mending the raft" : "a raft");
        },
        run(c, E) {
          const { s, world, r, inv, spend } = c;
          if (s.raft) {
            if (!E.raftHere(s)) return r(false, "Your raft waits at " + s.raft.x + "," + s.raft.y + ". Go to it to mend or launch it.");
            if (s.raft.hull >= 100) return r(false, "The raft is sound. Launch it when the sea and your supplies are right.");
            if (inv.raftpart < 1 || inv.rope < 1) return r(false, "Mending the raft takes 1 raft part and 1 rope.");
            inv.raftpart--; inv.rope--;
            const notes = spend();
            s.raft.hull = 100;
            notes.push(...E.moodGrant(s, "hopeful"));
            return r(true, "You lash fresh timbers into the raft. She is sound again.", notes);
          }
          if (!E.atKind(s, world, "shore", s.x, s.y)) return r(false, "A raft is assembled on the sand at the water's edge.");
          if (inv.raftpart < E.RAFT_PARTS) return r(false, "You need " + E.RAFT_PARTS + " raft parts (made at a workbench from planks, rope and wood).");
          inv.raftpart -= E.RAFT_PARTS;
          const notes = spend(), note = E.useTool(s, "hammer"); if (note) notes.push(note);
          s.raft = { x: s.x, y: s.y, hull: 100 };
          notes.push(...E.moodGrant(s, "hopeful")); // a way off the island, built by his own hands
          return r(true, "You lash the parts into a raft on the shore. She could carry you off this island: stock food and clean water, pick a calm day, and launch.", notes);
        }
      },
      launch: {
        ticks: 6, base: null, needs: "a raft here", info: "launch the raft and sail for rescue: the odds ride on the weather, the hull and the food and clean water aboard; failure usually washes you back hurt, and foul weather can lose you at sea. Never done unasked",
        skill: "building", trains: ["building"], worky: true, labour: true, at: "raft",
        bill: () => ({}),
        run(c, E) {
          const { s, rng, r, inv, spend } = c;
          if (!s.raft) return r(false, "You have no raft. Assemble one on the shore from raft parts.");
          if (!E.raftHere(s)) return r(false, "Your raft waits at " + s.raft.x + "," + s.raft.y + ".");
          const odds = E.raftOdds(s), lost = E.raftLostOdds(s), sea = E.weatherOf(s);
          // Supplies go aboard and are spent win or lose: ready food first, then the clean water.
          let foodLeft = 4;
          for (const k of E.FOOD.filter(k => !E.Items[k].eat.cooksTo)) { const take = Math.min(foodLeft, inv[k]); if (take) { E.unstock(s, k, take); foodLeft -= take; } }
          const w = E.carried(s); E.setWater(s, Math.max(0, w.clean - 4), w.dirty, w.risk);
          const roll = rng(), fateRoll = roll < odds ? null : rng();
          const notes = spend();
          if (roll < odds) {
            s.escaped = s.over = true; s.cause = "rescued by raft";
            return r(true, "You push the raft out through the surf and sail. Days later, a ship's lookout spots your sail. You are rescued!", notes);
          }
          if (fateRoll < lost) {
            s.hp = 0; s.over = true; s.cause = "lost at sea";
            return r(false, "The sea takes the raft apart far from shore. You are lost at sea.", notes);
          }
          s.raft.hull -= 35;
          s.wet = 100; s.warmth = Math.max(0, s.warmth - 20); s.hunger = Math.max(0, s.hunger - 15); s.thirst = Math.max(0, s.thirst - 15);
          if (s.injury < E.MAX_LEVEL) s.injury++;
          if (s.raft.hull <= 0) {
            s.raft = null; E.stock(s, "planks", 2);
            return r(false, "The " + sea + " sea throws you back on the shore, hurt and soaked, and the raft breaks up. You salvage 2 planks from the wreckage.", notes);
          }
          return r(false, "The " + sea + " sea throws you back on the shore, hurt and soaked, and the raft is battered (hull " + s.raft.hull + "/100). Mend it, stock up, and pick a calmer day.", notes);
        }
      },
      feed: {
        ticks: 1, base: null, needs: "a dog nearby and food in the pack", info: "feed the dog one portion (scraps first: meat, fish, crab, eggs, then cooked, dried, salted, berries; optional item names the food). Feeding wins a wild dog's trust over days; a tamed dog must be kept fed or he leaves",
        at: "dog",
        prep(c, E) {
          const { s, food } = c;
          return E.dogPresent(s) && !E.dogFood(s) ? food(false) : null; // nothing to give him: look for food first
        },
        run(c, E) {
          const { s, r, opts, spend } = c, d = E.dogOf(s);
          if (!E.dogPresent(s)) return r(false, d.state === "dead" ? d.name + " is dead." : d.state === "gone" ? d.name + " has gone." : "There is no dog here to feed. One may come to camp after a few days, drawn by fire and food.");
          if (E.dogDist(s) > 1) return r(false, "The dog is not close enough to feed.");
          const item = E.dogFood(s, opts?.item);
          if (!item) return r(false, "You have no food to give the dog.");
          if (d.hunger > 85) return r(false, (d.state === "tamed" ? d.name : "The dog") + " is full and turns away from the " + E.foodName(item) + ".");
          if (!E.unstock(s, item, 1)) return r(false, "It has rotted before you could give it to him.");
          const notes = spend();
          return r(true, E.feedDog(s, item), notes);
        }
      },
      call: {
        ticks: 1, base: null, needs: "a tamed dog", info: "call the dog: he comes to you and follows again",
        prep() { return null; },
        run(c, E) {
          const { s, world, r, spend } = c, d = E.dogOf(s);
          if (!E.dogTamed(s)) return r(false, E.dogPresent(s) ? "The dog is not yours to call yet. Feed him to win his trust." : "There is no dog to call.");
          const notes = spend();
          s.dog = { ...E.dogOf(s), following: true };
          if (E.dogDist(s) <= 1) return r(true, d.name + " is already at your heels, tail wagging.", notes);
          if (E.dogDist(s) > 16) return r(true, "You whistle for " + d.name + ". He is far off, but he will make his way back to you.", notes);
          const beside = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [s.x + dx, s.y + dy]).find(([x, y]) => E.walkable(world, x, y));
          if (beside) s.dog = { ...s.dog, x: beside[0], y: beside[1] };
          return r(true, "You whistle, and " + d.name + " comes trotting in to your heels.", notes);
        }
      },
      stay: {
        ticks: 1, base: null, needs: "a tamed dog beside you", info: "tell the dog to stay: he waits where he is (scavenging around camp) until called",
        at: "dog",
        prep() { return null; },
        run(c, E) {
          const { s, r, spend } = c, d = E.dogOf(s);
          if (!E.dogTamed(s)) return r(false, E.dogPresent(s) ? "The dog is not yours to command yet. Feed him to win his trust." : "There is no dog to tell to stay.");
          if (E.dogDist(s) > 1) return r(false, d.name + " is not beside you to tell to stay. Call him first.");
          const notes = spend();
          s.dog = { ...E.dogOf(s), following: false, x: d.x ?? s.x, y: d.y ?? s.y };
          return r(true, "You tell " + d.name + " to stay. He sits, watching you go.", notes);
        }
      },
      wait: {
        ticks: 1, base: null, needs: "nothing", info: "pass a tick",
        prep(c, E) {
          const { s, w, inv, wood } = c;
          const { WOOD, homeGo, recalls, stormy } = E;
          return stormy(s, w) && homeGo(s, w, "A storm is raging, so you go back to your shelter to wait it out.") || (stormy(s, w) && recalls(s, "storm") ? wood(WOOD.shelter, "a shelter") || (inv.wood >= WOOD.shelter ? { act: "shelter", why: "You know better than to wait out a storm in the open, so you build a shelter." } : null) : null);
        },
        run(c, E) {
          const { r, spend } = c;
          return r(true, "You wait.", spend());
        }
      }
    };
  }
  const api = { create };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.Actions = api;
})();
