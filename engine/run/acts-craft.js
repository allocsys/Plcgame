// Action logic (plan.md R4.1): Craft: search, make, repair.
// bill/prep/run per act; tables in engine/data/acts-craft.js. c is the situation, E the engine;
// run returns c.r(ok, message, notes). D is the create() deps, H the shared helpers (acts-helpers.js).
export const craftActs = (D, H) => {
  const { GARMENTS, TOOLS, repairCost, Items } = D;
  const { gatherFor, costText, benchStep, repairTarget } = H;
  return {
    search: {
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
  };
};
