import { FIRE_RANGE } from "../planning/camp-sense.js";
// Action logic (plan.md R4.1): Camp and care: fire, shelter, sleep, treat, stoke, spear.
// bill/prep/run per act; tables in engine/data/acts-camp.js. c is the situation, E the engine;
// run returns c.r(ok, message, notes). D is the create() deps, H the shared helpers (acts-helpers.js).
export const campActs = (D, H) => {
  const { WOOD, BED } = D;
  return {
    fire: {
      bill: (s, st, away, q) => !away && q.fireNear(s) ? {} : { wood: WOOD.fire },
      prep(c, E) {
        const { s, wood } = c;
        const { WOOD, fireNear } = E;
        return fireNear(s) ? null : wood(WOOD.fire, "a fire");
      },
      run(c, E) {
        const { s, world, code, r, inv, roll, spend, fate } = c;
        const { FIRE_LEVELS, fireLevelAt, WOOD, dry, fireNear, learn, stormy, weatherOf } = E;
        const pit = fireLevelAt(s, s.x, s.y);
        if (code === "W") return r(false, "You cannot light a fire on water.");
        if (fireNear(s)) return r(false, "A fire is already burning here.");
        if (stormy(s, world) && !pit) return r(false, weatherOf(s) === "thunder" ? "The thunderstorm snuffs out your tinder. Build a shelter first." : "The storm snuffs out your tinder. Build a shelter first.", [learn(s, "storm")].filter(Boolean));
        if (inv.wood < WOOD.fire) return r(false, "You need " + WOOD.fire + " wood.");
        inv.wood -= WOOD.fire;
        const before = new Set(s.fires || []);
        const ok = roll(), notes = spend();
        // Someone may have lit the camp fire while these ticks passed: feed that one, never burn a second beside it.
        const other = (s.fires || []).find(f => !before.has(f) && !f.signal && f.until > s.time && Math.abs(f.x - s.x) + Math.abs(f.y - s.y) <= FIRE_RANGE);
        if (other) {
          other.until = Math.max(other.until, s.time + FIRE_LEVELS[pit].ticks);
          return r(true, "A fire is already going by the time you are ready, so you add your wood to it.", notes);
        }
        if (!ok) { inv.wood += 1; return r(false, (dry(s, world) || pit ? "The tinder will not catch. Some wood is wasted." : "The wet wood will not catch. Some wood is wasted.") + fate(false), notes); }
        s.fires = [...(s.fires || []), { x: s.x, y: s.y, until: s.time + FIRE_LEVELS[pit].ticks }].slice(-6);
        return r(true, pit ? "You light a fire in the " + FIRE_LEVELS[pit].name + "." + fate(true) : "You light a campfire." + fate(true), notes);
      }
    },
    shelter: {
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
      const bare = !sheltered(s, world) && !bedHere(s), notes = c.opts?.noAdvance ? [] : advance(s, a.ticks, "sleep", rng, world); // companion sleep already ticked in sleep mode
      if (bare && !s.over) { s.stiff = s.time + STIFF_TICKS; notes.push("You wake stiff and sore from the bare ground."); }
      return r(true, caveHere(s, world) ? (bedHere(s) ? "You sleep on a bed of leaves in the cave." : "You sleep in the cave, out of the weather.") : E.hutCover(s) && bedHere(s) ? "You sleep on a bed of leaves in your hut." : E.hutCover(s) ? "You sleep in your hut, warm and dry." : sheltered(s) && bedHere(s) ? "You sleep on a bed of leaves under your shelter." : sheltered(s) ? "You sleep under your shelter." : E.shelterFull(s) ? "The " + (E.hutHere(s) ? "hut" : "shelter") + " is full, so you sleep rough beside it — expand the tent and everyone fits." : bedHere(s) ? "You sleep on your bed of leaves." : "You sleep rough.", notes);
    }
  },
  treat: {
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
  };
};
