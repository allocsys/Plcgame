import { updateLevels } from "./levels.ts";
import { learnStations } from "./camp.ts";
import { updateCrossroads } from "./crossroads.ts";
import { updateActions } from "./actions.ts";
import { updateAnimals } from "./animals.ts";
import { updateFires } from "./fire.ts";
import { updateCamp, updateDiscovery } from "./sites.ts";
import { updateInteract } from "./interact.ts";
import { updateSpoilage } from "./inventory.ts";
import type { Command } from "./commands.ts";
import type { SimEvent } from "./events.ts";
import { updateMovement } from "./movement.ts";
import { updateSteering } from "./steer.ts";
import { updateDaimon } from "./daimon.ts";
import { updateCombat } from "./combat.ts";
import { updateStalk } from "./stalk.ts";
import { updateNeeds } from "./needs.ts";
import { updatePredatorsAndDog } from "./predators.ts";
import { updateArrivals } from "./companions.ts";
import { updateAdrift } from "./adrift.ts";
import { updateInfection } from "./infection.ts";
import { updateDogThread } from "./dog-host.ts";
import { updateFocus } from "./parasite.ts";
import { updateFeeding } from "./feeding.ts";
import { updateDebt } from "./debt.ts";
import { updateHive } from "./hive.ts";
import { updateRival } from "./rival.ts";
import { updateHunter } from "./hunter.ts";
import { updateSecondVoice } from "./second-voice.ts";
import { updatePurger } from "./purger.ts";
import { updateLesson } from "./onboarding.ts";
import { updateFirstDay } from "./first-day.ts";
import { updateColonyFirstDay } from "./colony-start.ts";
import { updateGoal } from "./goal.ts";
import { updateOvershadow } from "./overshadow.ts";
import { updateParty } from "./party-turn.ts";
import { updateDirector } from "./beats.ts";
import type { BeatTriggerKind } from "../rules/beats.ts";
import { dailyExtremes, expireCrisis } from "./crisis.ts";
import { updateDark } from "./dark.ts";
import { updateDefence } from "./colony-defence.ts";
import { updateDrying } from "./drying.ts";
import { updateEscape } from "./escape.ts";
import { updateMind } from "./mind.ts";
import { updateCarrierMinds } from "./carrier-mind.ts";
import { updateMood } from "./mood.ts";
import { updatePartyCare } from "./party-care.ts";
import { updateRelations } from "./relations.ts";
import { updateHostResidue } from "./host-residue.ts";
import { updateForagePonder } from "./forage-ponder.ts";
import { updateForageLearn } from "./forage-learn.ts";
import { updateWantLife } from "./want-life.ts";
import { updateEchoBank } from "./echo-bank.ts";
import { updateOldAge } from "./old-age.ts";
import { updateLore } from "./lore.ts";
import type { SimState } from "./state.ts";
import { applyCommand } from "./apply-command.ts";

export function step(state: SimState, commands: Command[]): SimEvent[] {
  const events: SimEvent[] = [];
  let directorTriggers: BeatTriggerKind[] | null = null;
  for (const command of commands) {
    if (command.kind === "directorTrigger" &&
        ["discovery", "bigEvent"].includes(command.trigger)) {
      (directorTriggers ??= []).push(command.trigger);
    }
    applyCommand(state, command, events);
  }
  // An accepted nudge whose lag has passed acts like the hero's own order,
  // and so does a carrier's (plan.md 8b).
  for (const due of [...updateMind(state, events), ...updateCarrierMinds(state)]) applyCommand(state, due, events);
  updateParty(state, events);
  updateInteract(state, events);
  updateMovement(state, events);
  updateDaimon(state, events); // offers and slips (RW-4)
  updateSteering(state);
  updateStalk(state); // a hunter creeps in on the prey he is lining up (HUNT-CHASE)
  updateAnimals(state);
  updateCombat(state, events);
  updatePredatorsAndDog(state, events);
  updateDefence(state, events); // C-5 gate shut / alarm (colony only)
  updateActions(state, events);
  updateDiscovery(state, events);
  updateCamp(state, events);
  updateFires(state, events);
  updateSpoilage(state, events);
  updateOldAge(state, events); // the voice wears its host out (PACE-AGE)
  const hero = state.actors[0];
  if (state.newPlay && hero && hero.hand === undefined) hero.hand = null;
  learnStations(state, events);
  updateDark(state, events); // no light at night is deadly (RW-2c)
  updateNeeds(state, events);
  updateLevels(state, events);
  updateRelations(state, events);
  updateHostResidue(state, events); // E-2: a former host shakes it off
  updatePartyCare(state, events);
  updateMood(state, events);
  updateDrying(state, events);
  updateEscape(state, events);
  dailyExtremes(state, events);
  expireCrisis(state, events);
  updateArrivals(state, events);
  updateInfection(state, events); // the thread spreads once a game hour (P7c-2)
  updateDogThread(state, events); // ... and may take in the tamed dog (P7f-3)
  updateOvershadow(state, events); // the voice lets go of the man it held (P7e-2)
  updateWantLife(state, events); // a dream is lived out, a want goes stale (FLOW-6b)
  updateForageLearn(state, events); // what each food source gave him is remembered (FORAGE-3)
  updateForagePonder(state, events); // the thinning berries come to mind once (FORAGE-1)
  updateLore(state, events); // the voice learns what its host handles (CRAFT-UNKNOWN-2)
  updateEchoBank(state); // the voice banks a share of what its host learned (ECHOES-1)
  updateFeeding(state, events); // strong feelings feed the voice a little (P7e-3)
  if (!state.newPlay) updateHive(state); // linked carriers share strain once a game hour (P7f-2)
  if (!state.newPlay) updateDebt(state, events); // a host who knows the voice may ask it for an answer (P7e-3b)
  updateFocus(state); // the voice's focus refills a little each game hour (P7d-1)
  if (state.newPlay) updateSecondVoice(state, events); // the rival in one of the party (RW-8)
  if (!state.newPlay) updateRival(state, events); // another voice, if the player allowed it (P7g-1)
  if (state.newPlay) updateHunter(state, events); // one who has seen too much (RW-8)
  if (!state.newPlay) updatePurger(state, events); // a keen companion hunts the carriers (P7g-2)
  if (!state.newPlay) updateCrossroads(state, events); // he leans to the worse choice (FEEL-CHOICE)
  updateGoal(state, events); // the ambition on screen (FEEL-GOAL)
  updateFirstDay(state, events); // the kin asks for help, one thing at a time (RW-7)
  updateColonyFirstDay(state, events); // C-6 prep colony kin asks (colony only)
  updateLesson(state, events); // a guided new game hints at nudging until the first lands (P8-1)
  updateAdrift(state, events); // host dead: the voice drifts and may leap (P7b-3)
  updateDirector(state, events, directorTriggers ?? NO_TRIGGERS); // a beat reacts to this step (Slice 5)
  state.step += 1;
  return events;
}

const NO_TRIGGERS: readonly BeatTriggerKind[] = [];
