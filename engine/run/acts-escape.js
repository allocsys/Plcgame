// Action logic (plan.md R4.1): Garden, escape and the dog: plant, harvest, salt, cure, light, raft, launch, feed, call, stay, wait.
// bill/prep/run per act; tables in engine/data/acts-escape.js. c is the situation, E the engine;
// run returns c.r(ok, message, notes). D is the create() deps, H the shared helpers (acts-helpers.js).
import { aliveActors, heroOf } from "../actors/actor.js";
import { handleDeath } from "../actors/death.js";
import { finishRaftEscape } from "../actors/rescue.js";
export const escapeActs = (D, H) => {
  const { WOOD, BUILDINGS, Items } = D;
  const { gatherFor } = H;
  return {
    plant: {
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
          finishRaftEscape(s); // who the raft takes: the branch-6 seam (actors/rescue.js)
          return r(true, "You push the raft out through the surf and sail. Days later, a ship's lookout spots your sail. You are rescued!", notes);
        }
        if (fateRoll < lost) {
          // Lost at sea is this actor's death (C6): companions ashore carry
          // on under a new hero; a lone hero's game ends as before. The
          // raft is gone either way.
          s.raft = null; s.hp = 0;
          const actor = aliveActors(s).find(a => a.char === s.char) || heroOf(s);
          notes.push(...handleDeath(s, actor, "lost at sea", { grave: false }));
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
      prep(c, E) {
        const { s, w, inv, wood } = c;
        const { WOOD, homeGo, recalls, stormy } = E;
        return stormy(s, w) && homeGo(s, w, "A storm is raging, so you go back to your shelter to wait it out.") || (stormy(s, w) && recalls(s, "storm") ? wood(WOOD.shelter, "a shelter") || (inv.wood >= WOOD.shelter ? { act: "shelter", why: "You know better than to wait out a storm in the open, so you build a shelter." } : null) : null);
      },
      run(c, E) {
        const { r, spend } = c;
        return r(true, "You wait.", spend());
      }
    },
  };
};
