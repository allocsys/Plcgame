// Action logic (plan.md R4.1): Eating and drinking: drink, boil, fill, eat, cook.
// bill/prep/run per act; tables in engine/data/acts-food.js. c is the situation, E the engine;
// run returns c.r(ok, message, notes). D is the create() deps, H the shared helpers (acts-helpers.js).
export const foodActs = (D, H) => {
  const { WOOD, Items } = D;
  const { gatherFor } = H;
  return {
    drink: {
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
  };
};
