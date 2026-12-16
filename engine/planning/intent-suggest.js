// Intent suggestions (plan.md R4.3): up to 3 short commands computed from the game state,
// most urgent first; each parses 1:1, so tapping it needs no AI call.
import Sv from "../index.js";
import { parse } from "./intent-parse.js";

// Up to 3 short commands computed from the game state, most urgent first. Each one parses 1:1, so tapping it needs no AI.
export function suggest(g, world) {
  if (!g || g.over) return [];
  const out = [], add = c => { if (c && !out.includes(c)) out.push(c) };
  const food = Sv.FOOD.some(f => g.inv[f] > 0), raw = Sv.raw(g) > 0, fire = Sv.fireNear(g), night = Sv.isNight(g.time);
  // A storm stops fires being lit in the open, so then a shelter comes first.
  const stormy = ["storm", "thunder"].includes(Sv.weatherOf(g)) && !Sv.sheltered(g, world), foul = !["clear", "calm", "overcast", "heat"].includes(Sv.weatherOf(g)) && !Sv.sheltered(g, world);
  // A shelter you already have close by is walked back to, not built again.
  const home = !Sv.sheltered(g, world) && !!Sv.homeShelter(g, world), goHome = "go to my shelter";
  const campFire = Sv.structuresOf(g, "fire", Sv.heroOf(g))[0];
  const fireNearCamp = !!campFire && campFire.d <= Sv.FIRE_RANGE; // M7: use that fire, never light a second
  const canFire = !fire && !fireNearCamp && g.inv.wood >= Sv.WOOD.fire && !stormy, canShelter = !Sv.sheltered(g, world) && !home && g.inv.wood >= Sv.WOOD.shelter;
  const warmUp = () => fireNearCamp ? (campFire.until - g.time <= 8 && g.inv.wood >= 1 ? "stoke the fire" : "go to my fire")
    : canFire ? "light a fire" : stormy && home ? goHome : stormy && canShelter ? "build a shelter" : "chop wood";
  // Critical needs, worst first.
  const needs = ["thirst", "hunger", "warmth", "energy"].filter(k => g[k] < Sv.LOW).sort((a, b) => g[a] - g[b]);
  for (const k of needs) {
    if (k === "thirst") add("drink");
    else if (k === "hunger") add(food ? "eat" : "forage");
    else if (k === "energy") add("sleep");
    else if (!fire) add(warmUp());
  }
  if ((g.injury || g.illness) && g.inv.herbs) add("treat myself");
  const dog = g.dog;
  if (dog?.seen && ["wild", "taming", "tamed"].includes(dog.state)) {
    if (dog.injury > 0 && (g.inv.herbs || g.inv.medicine)) add("treat the dog");
    else if (food && (dog.state !== "tamed" || dog.hunger < 45)) add("feed the dog");
    else if (dog.state === "tamed" && !dog.following) add("call the dog");
  }
  if (night && !fire) add(warmUp());
  if ((night || foul) && home) add(goHome);
  if ((night || foul) && canShelter) add("build a shelter");
  // Party bigger than the tent: someone sleeps rough until it grows a wing.
  const homeTile = Sv.homeShelter(g, world);
  if (homeTile && Sv.partySize(g) > Sv.tentCapAt(g, homeTile[0], homeTile[1])
      && Sv.canPayBuild(g.inv, Sv.TENT_EXPAND[Sv.tentCapAt(g, homeTile[0], homeTile[1]) + 1])) add("expand the tent");
  if (foul && !canShelter && !home && !Sv.sheltered(g, world)) add("chop wood");
  // Useful next steps.
  if ((g.drying || []).some(d => g.time >= d.done)) add("collect the dried food");
  if (Sv.seenSite(g, "wreck") && !Sv.siteState(g, "wreck").looted) add("search the wreck");
  if ((g.traps || []).some(t => g.time - t.set >= 12)) add("check the traps");
  if ((g.gardens || []).some(t => t.planted != null && g.time >= t.done)) add("harvest the garden");
  if (g.hunger < 50 && Sv.storedFood(g) > 0 && !food) add("retrieve food from the pit");
  if (Sv.FOOD.reduce((n, k) => n + g.inv[k], 0) >= 6 && (g.stores || []).length) add("stash food in the pit");
  if (g.illness > 0 && g.inv.herbs > 0 && (g.inv.pot || g.inv.flask) && (fire || canFire)) add("brew herb tea");
  else if (g.inv.meat > 0 && g.inv.berries > 0 && fire && g.hunger < 65) add("cook stew");
  if (raw) add(fire ? "cook" : canFire ? "light a fire" : stormy && home ? goHome : stormy && canShelter ? "build a shelter" : "chop wood");
  if (Sv.raw(g) >= 3 && g.inv.salt >= Math.ceil(Sv.raw(g) / 3)) add("salt the food");
  else if (Sv.raw(g) >= 3 && Sv.findNear(world, g, "rack", 6)) add("hang the food to dry");
  if (night && !fire && g.inv.torch > 0 && !Sv.torchLit(g)) add("light a torch");
  if (Sv.shipToday(g) && g.inv.mirror > 0 && Sv.mirrorSky(g) && g.mirrorDay !== Sv.dayNum(g.time) && !g.signalDays.includes(Sv.dayNum(g.time))) add("flash the mirror");
  if ((g.camps || []).some(c => c.found && c.respectsDay !== Sv.dayNum(g.time) && Math.abs(c.x - g.x) + Math.abs(c.y - g.y) <= 6)) add("pay respects");
  if (!g.raft && g.inv.raftpart >= Sv.RAFT_PARTS) add("build a raft");
  if (g.raft && g.raft.hull < 100 && g.inv.raftpart >= 1 && g.inv.rope >= 1) add("mend the raft");
  if (g.raft && Sv.raftSize(g) === 1 && g.raft.hull >= 100 && Sv.aliveActors(g).length > Sv.raftCapacity(g)
    && g.inv.raftpart >= 2 && g.inv.rope >= 1) add("enlarge the raft");
  // Carried water only boils in a pot or bamboo flask: a shell alone cannot, so point at making one instead of looping on a refusal.
  if (g.water?.dirty > 0 && fire) add(Sv.canBoil(g) ? "boil water" : g.inv.bamboo ? "make a flask" : "make a clay pot");
  if (Sv.waterCap(g) > Sv.waterCarried(g) && Sv.waterAt(g, world, g.x, g.y)) add("fill up");
  if (g.inv.bamboo && !g.inv.flask) add("make a flask");
  for (const k of Object.keys(Sv.TOOLS)) if (Sv.toolUses(g, k) === 0) add("make a " + Sv.TOOLS[k].name); // a broken tool he knows
  for (const k of Object.keys(Sv.TOOLS)) if (Sv.toolNearly(g, k)) add("mend my " + Sv.TOOLS[k].name);
  if (Sv.weatherOf(g) === "heat" && Sv.waterCap(g) > Sv.waterCarried(g) && Sv.waterAt(g, world, g.x, g.y)) add("fill up");
  if (g.thirst < 60) add("drink");
  if (g.hunger < 60) add(food ? "eat" : "forage");
  if (g.inv.wood < Sv.WOOD.shelter) add("chop wood"); else if (canShelter) add("build a shelter");
  add("forage"); add("fish"); add("go to the forest");
  return out.slice(0, 3);
}

// What to show: local suggestions by default. AI choices are kept only when they add something a plain command does not.
export function choices(local, ai) {
  const extra = (ai || []).filter(c => !parse(c)).slice(0, 2);
  return [...local.slice(0, 3 - extra.length), ...extra];
}

