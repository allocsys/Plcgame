// Action logic (plan.md R4.1): Gathering: goto, forage, fish, hunt, chop, gather, dig.
// bill/prep/run per act; tables in engine/data/acts-gather.js. c is the situation, E the engine;
// run returns c.r(ok, message, notes). D is the create() deps, H the shared helpers (acts-helpers.js).
export const gatherActs = (D, H) => {
  const { WOOD } = D;
  return {
    forage: {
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
  };
};
