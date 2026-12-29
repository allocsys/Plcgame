// Traps, clothing and dog handling effects (S3-T3/T4): setting and
// checking traps (deterministic catch, rules/gear.ts), wearing a
// garment, feeding the dog and telling him to stay or follow.
// Validation lives in sim/validate.ts; effects re-check because the
// world kept running while the action did.
import { MAX_TRAPS, garmentDef, trapDef, trapOutcome, trapPlaceBonus } from "../rules/gear.ts";
import { DOG, DOG_FOOD, dogTrustGain } from "../rules/predators.ts";
import { takeStock, thinnedShare } from "../rules/entities.ts";
import { STEPS_PER_OLD_TICK, dayAtStep } from "../rules/time-scale.ts";
import { tileCodeAt } from "./context.ts";
import type { ActionEffect } from "./effects-shared.ts";
import { fail } from "./effects-shared.ts";
import { addItem, countOf, foodName, removeItem } from "./inventory.ts";
import type { EntityState, SimState } from "./state.ts";
import { allocateId, makeEntity } from "./state.ts";
import { entitiesOfKind } from "./spatial.ts";

export function dogEntity(state: SimState): EntityState | undefined {
  return entitiesOfKind(state, "dog")[0];
}

export function trapsOf(state: SimState): EntityState[] {
  return entitiesOfKind(state, "trap").slice();
}

// Why a trap cannot be set here, or null (old set refusals).
export function trapSetProblem(state: SimState, x: number, y: number, kind: string): string | null {
  const def = trapDef(kind);
  if (!def) return `You do not know how to set a ${kind}.`;
  if (trapsOf(state).length >= MAX_TRAPS) return `You already have ${MAX_TRAPS} traps set.`;
  const i = Math.floor(x);
  const j = Math.floor(y);
  if (trapsOf(state).some((t) => Math.floor(t.x) === i && Math.floor(t.y) === j)) {
    return "There is already a trap on this tile.";
  }
  const code = tileCodeAt(state, x, y);
  if (kind === "snare" && code !== "F" && code !== "G") {
    return "A snare needs forest or grass.";
  }
  if (kind === "fishtrap") {
    const besideWater = ([[0, -1], [1, 0], [0, 1], [-1, 0]] as [number, number][]).some(
      ([a, b]) => tileCodeAt(state, i + a + 0.5, j + b + 0.5) === "W",
    );
    if (!besideWater) return "A fish trap needs water beside it.";
  }
  return null;
}

const settrap: ActionEffect = (state, actor, action, events) => {
  const kind = action.item ?? "";
  const def = trapDef(kind);
  if (!def) return fail(actor, action, events, "You do not know what trap to set.");
  if (countOf(actor, kind) < 1) return fail(actor, action, events, `You have no ${def.name} to set.`);
  const problem = trapSetProblem(state, actor.x, actor.y, kind);
  if (problem) return fail(actor, action, events, problem);
  removeItem(actor, kind, 1, events);
  const trap = makeEntity(
    allocateId(state), "trap",
    Math.floor(actor.x) + 0.5, Math.floor(actor.y) + 0.5,
    tileCodeAt(state, actor.x, actor.y) ?? "",
  );
  trap.species = kind;
  trap.setStep = state.step;
  trap.usesLeft = def.uses;
  state.entities.push(trap);
  events.push({
    type: "note", actor: actor.id,
    text: `You set the ${def.name}. Check it later for a catch.`,
  });
  return true;
};

const checktrap: ActionEffect = (state, actor, action, events) => {
  const trap = entitiesOfKind(state, "trap").find((e) => e.id === action.targetId);
  if (!trap || !trap.species) return fail(actor, action, events, "There is no trap here.");
  const def = trapDef(trap.species);
  if (!def) return fail(actor, action, events, "There is no trap here.");
  const i = Math.floor(trap.x);
  const j = Math.floor(trap.y);
  // Prey on the tile and the stock it draws on (old trapOutcome).
  const preyEntity = entitiesOfKind(state, "animal").find(
    (e) => Math.floor(e.x) === i && Math.floor(e.y) === j &&
      e.animalMode !== "gone",
  );
  const shoalNear = entitiesOfKind(state, "animal").some(
    (e) => e.species === "fish" &&
      Math.abs(Math.floor(e.x) - i) + Math.abs(Math.floor(e.y) - j) <= 1,
  );
  const stockEntity = state.entities.find(
    (e) => Math.floor(e.x) === i && Math.floor(e.y) === j && e.stocks[def.stock],
  ) ?? preyEntity;
  const stock = stockEntity?.stocks[def.stock] ?? stockEntity?.stocks.forage;
  const outcome = trapOutcome({
    seed: state.seed,
    kind: trap.species,
    tileX: i,
    tileY: j,
    setTick: trap.setStep / STEPS_PER_OLD_TICK,
    atTick: state.step / STEPS_PER_OLD_TICK,
    prey: preyEntity?.species ?? null,
    placeBonus: trapPlaceBonus({
      kind: trap.species,
      tile: trap.tile || tileCodeAt(state, trap.x, trap.y),
      hasGame: !!preyEntity && preyEntity.species !== "fish",
      shoalNear,
      prey: preyEntity?.species ?? null,
    }),
    thinnedShare: stock ? thinnedShare(stock, outcomeStock(def, preyEntity?.species ?? null), state.step) : 0,
  });
  if (outcome.kind !== "empty" && stockEntity && stock) {
    takeStock(stock, outcome.stock, state.step); // a catch (or robbed one) thins the tile
  }
  if (outcome.kind === "caught") {
    addItem(state, actor, outcome.food, 1, events);
    if (outcome.extra) {
      for (const [item, n] of Object.entries(outcome.extra)) addItem(state, actor, item, n, events);
    }
    events.push({
      type: "note", actor: actor.id,
      text: `The ${def.name} has caught ${foodName(outcome.food)}.`,
    });
  } else if (outcome.kind === "robbed") {
    events.push({
      type: "note", actor: actor.id,
      text: `Something robbed the ${def.name} before you checked it.`,
    });
  } else {
    events.push({
      type: "note", actor: actor.id,
      text: `The ${def.name} is empty. You reset it.`,
    });
  }
  trap.setStep = state.step; // checking resets it (old)
  trap.usesLeft -= 1;
  if (trap.usesLeft <= 0) {
    state.entities = state.entities.filter((e) => e !== trap);
    events.push({
      type: "note", actor: actor.id,
      text: `The ${def.name} falls apart. It stood its last check.`,
    });
  }
  return true;
};

function outcomeStock(def: { stock: string }, prey: string | null): string {
  return prey === "crab" && def.stock === "fish" ? "forage" : def.stock;
}

// Put a garment on: it leaves the pack, what it replaces goes back
// (old wearIt). Wear is per garment kind, kept across swaps.
const wear: ActionEffect = (state, actor, action, events) => {
  const id = action.item ?? "";
  const def = garmentDef(id);
  if (!def) return fail(actor, action, events, "That is not clothing.");
  if (actor.worn[def.slot] === id) return fail(actor, action, events, `You already wear the ${def.name}.`);
  if (countOf(actor, id) < 1) return fail(actor, action, events, `You have no ${def.name}.`);
  removeItem(actor, id, 1, events, false);
  const old = actor.worn[def.slot];
  if (old) addItem(state, actor, old, 1, events);
  actor.worn[def.slot] = id;
  if (typeof actor.gearWear[id] !== "number") actor.gearWear[id] = def.life;
  events.push({ type: "note", actor: actor.id, text: `You put on the ${def.name}.` });
  return true;
};

// Feed the dog one portion (old feedDog): belly and trust, first
// portion of a day counts most; at trust 90 he is tamed and follows.
const feeddog: ActionEffect = (state, actor, action, events) => {
  const dog = state.dog;
  const entity = dogEntity(state);
  if (!entity || !dog.seen || dog.state === "gone" || dog.state === "dead") {
    return fail(actor, action, events, "There is no dog here to feed.");
  }
  const item = action.item && DOG_FOOD[action.item] && countOf(actor, action.item) > 0
    ? action.item
    : Object.keys(DOG_FOOD).find((k) => countOf(actor, k) > 0) ?? null;
  if (!item) return fail(actor, action, events, "You have nothing the dog will eat.");
  const food = DOG_FOOD[item] as { gain: number; trust: number };
  removeItem(actor, item, 1, events);
  const day = dayAtStep(state.step);
  const today = dog.fedDay === day ? dog.feeds : 0;
  dog.fedDay = day;
  dog.feeds = today + 1;
  dog.hunger = Math.min(100, dog.hunger + food.gain);
  dog.trust = Math.min(100, dog.trust + dogTrustGain(item, today));
  if (dog.state === "wild") dog.state = "taming";
  if (dog.state === "taming" && dog.trust >= DOG.tameAt) {
    dog.state = "tamed";
    dog.following = true;
    events.push({
      type: "note", actor: actor.id,
      text: `You feed the dog ${foodName(item)}. He eats from your hand, then presses ` +
        `against your leg and stays. He is yours now: you call him ${dog.name}.`,
    });
    return true;
  }
  events.push({
    type: "note", actor: actor.id,
    text: dog.state === "tamed"
      ? `${dog.name} wags his whole body and licks your hand clean.`
      : dog.trust >= 60 ? "He takes it gently now, and does not back away."
      : dog.trust >= 30 ? "He snatches it and eats a few paces off, watching you."
      : "He grabs it and bolts a little way off to eat, eyes on you.",
  });
  return true;
};

const dogstay: ActionEffect = (state, actor, action, events) => {
  if (state.dog.state !== "tamed") return fail(actor, action, events, "The dog is not yours to order.");
  state.dog.following = false;
  events.push({ type: "note", actor: actor.id, text: `${state.dog.name} settles down to wait here.` });
  return true;
};

const dogfollow: ActionEffect = (state, actor, action, events) => {
  if (state.dog.state !== "tamed") return fail(actor, action, events, "The dog is not yours to order.");
  state.dog.following = true;
  events.push({ type: "note", actor: actor.id, text: `${state.dog.name} falls in beside you.` });
  return true;
};

export const GEAR_EFFECTS: Readonly<Record<string, ActionEffect>> = {
  settrap, checktrap, wear, feeddog, dogstay, dogfollow,
};
