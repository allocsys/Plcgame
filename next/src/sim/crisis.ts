// Conduct crises (plan.md Slice 4, S4-T3): grievance-driven
// theft and desertion, ported basic from engine/actors/
// extremes.js. Nothing is sudden: a daily check starts a saved
// two-day warning (note + party sheet choice: confront / share /
// let go), amends clear it, ignored it lands. Mutiny/takeover is
// not ported this slice; desertion covers the lowest conduct.

import { clamp, leading, charisma } from "../rules/bonds.ts";
import type { CrisisKind } from "../rules/conduct.ts";
import { EXTREMES, extremeKind, extremeRisk } from "../rules/conduct.ts";
import { PARTY_CAP } from "../rules/companions.ts";
import { waterCap } from "../rules/items.ts";
import { STEPS_PER_DAY } from "../rules/time-scale.ts";
import { interruptAction } from "./actions.ts";
import type { SimEvent } from "./events.ts";
import { countOf, readyFoodCount, readyFoodItem, transferItem } from "./inventory.ts";
import { clearMovement } from "./movement.ts";
import { personOf, recordConduct, shareSuppliesWith } from "./relations.ts";
import { nextFloat } from "./rng.ts";
import { landMutiny, mutinySupporters } from "./mutiny.ts";
import type { ActorState, SimState } from "./state.ts";
import { companionsOf, heroOf, livingParty } from "./state.ts";

const note = (events: SimEvent[], actor: ActorState | null, text: string): void => {
  events.push({ type: "note", actor: actor?.id ?? null, text });
};
const actorById = (state: SimState, id: number | null): ActorState | null =>
  state.actors.find((a) => a.id === id) ?? null;

function cooldown(state: SimState, steps: number = EXTREMES.cooldownSteps): void {
  state.crisis = {
    kind: "cooldown", stage: "cooldown", actorId: null,
    sinceStep: state.step, untilStep: state.step + steps, stolen: {}, triedStep: -1,
  };
}

export function desert(
  state: SimState, actor: ActorState, events: SimEvent[], why: string,
): void {
  actor.fate = "deserted";
  actor.fateStep = state.step;
  actor.task = null;
  actor.queue = [];
  actor.order = null;
  actor.counter = null;
  interruptAction(actor, "stopped", events);
  clearMovement(actor);
  const player = state.players[0];
  if (player) player.companionIds = player.companionIds.filter((id) => id !== actor.id);
  note(events, actor, `${actor.name} ${why} They take their own pack and go.`);
  events.push({ type: "companionLeft", actor: actor.id, name: actor.name });
}

// Theft: ready food and a couple of useful items from the hero's
// pack into the thief's, plus clean water. Recorded exactly.
function doTheft(state: SimState, thief: ActorState): Record<string, number> {
  const hero = heroOf(state);
  const stolen: Record<string, number> = {};
  if (!hero) return stolen;
  let foodLeft = 3;
  while (foodLeft > 0) {
    const food = readyFoodItem(hero);
    if (!food) break;
    const moved = transferItem(hero, thief, food, Math.min(foodLeft, countOf(hero, food)));
    if (!moved) break;
    stolen[food] = (stolen[food] ?? 0) + moved;
    foodLeft -= moved;
  }
  let itemLeft = 2;
  for (const item of ["medicine", "herbs", "rope", "wood"]) {
    if (!itemLeft) break;
    const moved = transferItem(hero, thief, item, Math.min(itemLeft, countOf(hero, item)));
    if (moved) {
      stolen[item] = (stolen[item] ?? 0) + moved;
      itemLeft -= moved;
    }
  }
  if (hero.water.clean > 0 &&
      waterCap(thief.inv) > thief.water.clean + thief.water.dirty) {
    const take = Math.min(2, hero.water.clean,
      waterCap(thief.inv) - thief.water.clean - thief.water.dirty);
    if (take > 0) {
      hero.water.clean -= take;
      thief.water.clean += take;
      stolen.water = take;
    }
  }
  return stolen;
}
const stolenText = (stolen: Record<string, number>): string =>
  Object.entries(stolen).map(([k, n]) => `${n} ${k}`).join(", ");

// An ignored crisis lands (checked every step; deadlines are
// steps, warnings last two days).
export function expireCrisis(state: SimState, events: SimEvent[]): void {
  const crisis = state.crisis;
  if (!crisis || crisis.kind === "cooldown" || state.step < crisis.untilStep) return;
  const actor = actorById(state, crisis.actorId);
  const hero = heroOf(state);
  if (!actor || actor.dead || actor === hero || actor.fate === "deserted") {
    cooldown(state, EXTREMES.theftChoiceSteps * 2);
    return;
  }
  if (crisis.kind === "theft" && crisis.stage === "warning") {
    const stolen = doTheft(state, actor);
    if (!Object.keys(stolen).length) {
      cooldown(state, EXTREMES.theftChoiceSteps * 3);
      note(events, actor,
        `${actor.name} went through the stores in the night and found nothing worth taking.`);
      return;
    }
    state.crisis = {
      ...crisis, stage: "done", sinceStep: state.step,
      untilStep: state.step + EXTREMES.theftChoiceSteps, stolen,
    };
    note(events, actor,
      `Supplies are missing: ${stolenText(stolen)}. ${actor.name}'s pack is heavier, and they do not deny it. Confront them, share, or let it go.`);
    return;
  }
  if (crisis.kind === "theft") { // unanswered theft hardens
    if (actor.rel.bond < 35 || actor.rel.grievance >= 55) {
      desert(state, actor, events, "takes the stolen supplies and deserts.");
    } else {
      note(events, actor,
        `${actor.name} keeps what they took. The party counts its shares twice now.`);
    }
    cooldown(state, EXTREMES.theftChoiceSteps * 3);
    return;
  }
  if (crisis.kind === "mutiny") landMutiny(state, actor, events, desert);
  else desert(state, actor, events, "has had enough and deserts in the night.");
  cooldown(state);
}

// The player's answer: confront, share, or let go (old
// resolveCrisis, mutiny branch dropped with mutiny itself).
export function resolveCrisis(
  state: SimState, choice: string, events: SimEvent[],
): string | null {
  const crisis = state.crisis;
  if (!crisis || crisis.kind === "cooldown") return "There is no crisis to answer.";
  const actor = actorById(state, crisis.actorId);
  if (!actor || actor.dead) {
    cooldown(state, EXTREMES.theftChoiceSteps * 2);
    return "The moment has passed.";
  }
  const rel = actor.rel;
  if (choice === "share") {
    const gave = shareSuppliesWith(state, actor, events);
    if (!gave.food && !gave.water) {
      return "You have no food or clean water of your own to share. Gather some first.";
    }
    recordConduct(state, "shareLoot", { targets: [actor] }, events);
    rel.grievance = clamp(rel.grievance - 18, 0, 100);
    rel.bond = clamp(rel.bond + 6, 0, 100);
    note(events, actor, `You share your own supplies with ${actor.name}. It is seen, and it counts. The crisis eases.`);
    cooldown(state);
    return null;
  }
  if (choice === "letGo") {
    if (crisis.kind === "desertion" || crisis.kind === "mutiny") {
      const supporters = crisis.kind === "mutiny" ? mutinySupporters(state, actor) : [];
      desert(state, actor, events, "is let go without a fight and deserts.");
      for (const sup of supporters) desert(state, sup, events, `goes with ${actor.name}.`);
      cooldown(state);
      return null;
    }
    if (crisis.stage === "warning") {
      const stolen = doTheft(state, actor);
      rel.grievance = clamp(rel.grievance - 12, 0, 100);
      cooldown(state);
      note(events, actor, Object.keys(stolen).length
        ? `You let ${actor.name} take a share (${stolenText(stolen)}) without a word. The tension eases.`
        : "You let it go. There was nothing in the stores to take.");
      return null;
    }
    rel.grievance = clamp(rel.grievance - 10, 0, 100);
    rel.bond = clamp(rel.bond + 2, 0, 100);
    cooldown(state, EXTREMES.theftChoiceSteps * 3);
    note(events, actor,
      `You let the theft go. ${actor.name} keeps the supplies, and knows you chose not to fight over them.`);
    return null;
  }
  if (choice === "confront") {
    if (crisis.triedStep === state.step) {
      return `You have just pressed ${actor.name} and it did not help. Give it time.`;
    }
    const hero = heroOf(state);
    const heroPerson = hero ? personOf(hero) : null;
    const p = clamp(0.5 + (leading(heroPerson) - 3) * 0.06 +
      (charisma(heroPerson) - 3) * 0.05 + (rel.bond - 45) * 0.004 -
      rel.grievance * 0.004 + (state.conduct.score - 30) * 0.004 -
      (actor.traits.includes("proud") ? 0.12 : 0) -
      (actor.traits.includes("stubborn") ? 0.1 : 0) +
      (actor.traits.includes("loyal") ? 0.12 : 0), 0.05, 0.95);
    const roll = nextFloat(state);
    if (crisis.kind === "theft" && crisis.stage === "done") {
      if (roll < p) {
        let returned = 0;
        for (const [item, n] of Object.entries(crisis.stolen)) {
          if (item === "water") continue;
          returned += transferItem(actor, hero as ActorState, item, Math.ceil(n / 2));
        }
        rel.grievance = clamp(rel.grievance - 5, 0, 100);
        cooldown(state, EXTREMES.theftChoiceSteps * 3);
        note(events, actor,
          `You confront ${actor.name} and they hand back ${returned} of what they took. The rest is gone.`);
        return null;
      }
      if (rel.bond < 35 || rel.grievance >= 55) {
        desert(state, actor, events, "will not be confronted and deserts with the stolen supplies.");
        cooldown(state);
        return null;
      }
      rel.grievance = clamp(rel.grievance + 12, 0, 100);
      rel.bond = clamp(rel.bond - 10, 0, 100);
      cooldown(state, EXTREMES.theftChoiceSteps * 3);
      note(events, actor, `You confront ${actor.name} and they keep the supplies anyway. The party saw it.`);
      return null;
    }
    if (roll < p) {
      rel.grievance = clamp(rel.grievance - 8, 0, 100);
      rel.bond = clamp(rel.bond - 3, 0, 100);
      rel.respect = clamp(rel.respect + 4, 0, 100);
      note(events, actor, `You face ${actor.name} down and talk it through. The crisis eases, for now.`);
      cooldown(state, EXTREMES.theftChoiceSteps * 3);
      return null;
    }
    rel.grievance = clamp(rel.grievance + 10, 0, 100);
    rel.bond = clamp(rel.bond - 8, 0, 100);
    state.crisis = {
      ...crisis,
      untilStep: Math.min(crisis.untilStep, state.step + EXTREMES.theftChoiceSteps),
      triedStep: state.step,
    };
    note(events, actor,
      `The confrontation goes badly. ${actor.name} is closer to breaking, not further.`);
    return null;
  }
  return "Confront them, share supplies, or let it go.";
}

const WARNING_TEXT: Readonly<Record<CrisisKind, (name: string) => string>> = {
  theft: (name) => `${name} has been eyeing the stores and counting shares aloud. Supplies may go missing — confront them, share, or let it go.`,
  desertion: (name) => `${name} packs and repacks their bag and talks about the far side of the island. They may desert — confront them, share, or let them go.`,
  mutiny: (name) => `${name} is done taking orders and is sounding out the party. A mutiny is brewing — confront them, share, or let them go.`,
};

// Once a day: deserters may return if leadership improved, a
// subsided warning clears, and the closest-to-breaking companion
// starts a warning. One crisis at a time; cooldowns keep it rare.
export function dailyExtremes(state: SimState, events: SimEvent[]): void {
  if (state.step === 0 || state.step % STEPS_PER_DAY !== 0) return;
  const hero = heroOf(state);
  if (!hero || hero.dead) return;
  for (const actor of state.actors) {
    if (actor.fate !== "deserted" || actor.dead) continue;
    if (state.step - actor.fateStep < EXTREMES.returnAfterSteps) continue;
    if (livingParty(state).length >= PARTY_CAP) continue;
    if (state.conduct.score < 35 && actor.rel.bond < 45) continue;
    const p = clamp(EXTREMES.returnChance +
      Math.max(0, state.conduct.score - 35) * 0.003 +
      (actor.rel.bond >= 60 ? 0.05 : 0), 0, 0.3);
    if (nextFloat(state) < p) {
      actor.fate = "";
      actor.fateStep = 0;
      actor.x = hero.x;
      actor.y = hero.y;
      actor.rel.grievance = Math.round(actor.rel.grievance / 2);
      actor.rel.bond = clamp(actor.rel.bond + 5, 0, 100);
      actor.decideStep = state.step;
      state.players[0]?.companionIds.push(actor.id);
      note(events, actor,
        `${actor.name} comes back to camp, pack on their back, and asks to rejoin. The party lets them.`);
      events.push({ type: "companionJoined", actor: actor.id, name: actor.name });
      break;
    }
  }
  const crisis = state.crisis;
  if (crisis && crisis.kind !== "cooldown" && crisis.stage === "warning") {
    const actor = actorById(state, crisis.actorId);
    const eased = !actor || actor.dead || actor.fate === "deserted" ||
      (actor.rel.grievance < 35 &&
        state.conduct.score >= (crisis.kind === "theft" ? 35 : crisis.kind === "mutiny" ? 20 : 28));
    if (eased) {
      cooldown(state, EXTREMES.theftChoiceSteps * 2);
      if (actor && !actor.dead) {
        note(events, actor, `The tension around ${actor.name} eases. For now, the party holds.`);
      }
    }
    return;
  }
  if (crisis && crisis.kind !== "cooldown") return;
  if (crisis?.kind === "cooldown" && state.step < crisis.untilStep) return;
  if (companionsOf(state).length < 1) return;
  let best: { actor: ActorState; kind: CrisisKind; risk: number } | null = null;
  for (const actor of companionsOf(state)) {
    const input = {
      rel: actor.rel, mood: actor.mood, traits: actor.traits,
      worstNeed: Math.min(actor.needs.hunger, actor.needs.thirst, actor.needs.warmth),
      hunger: actor.needs.hunger, thirst: actor.needs.thirst,
      heroSuppliesMore: readyFoodCount(hero) > readyFoodCount(actor),
    };
    const kind = extremeKind(state.conduct, input);
    const risk = extremeRisk(state.conduct, input);
    if (kind && (!best || risk > best.risk)) best = { actor, kind, risk };
  }
  if (best) {
    state.crisis = {
      kind: best.kind, stage: "warning", actorId: best.actor.id,
      sinceStep: state.step, untilStep: state.step + EXTREMES.warnSteps,
      stolen: {}, triedStep: -1,
    };
    note(events, best.actor, WARNING_TEXT[best.kind](best.actor.name));
  }
}
