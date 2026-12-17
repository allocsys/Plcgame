// Which sound (a name in audio.ts SOUNDS) a sim event makes, if any. Only
// the hero's own events are heard, so companions working do not chatter.
import type { SimEvent } from "../sim/events.ts";
import type { AudioAdapter } from "./types.ts";

export function soundForEvent(event: SimEvent, heroId: number): string | null {
  switch (event.type) {
    case "actionCompleted":
      return event.actor === heroId ? "done" : null;
    case "itemGained":
      return event.actor === heroId ? "pickup" : null;
    case "actionFailed":
    case "interactFailed":
      return event.actor === heroId ? "fail" : null;
    case "needLow":
    case "actorSick":
      return event.actor === heroId ? "low" : null;
    case "woke":
      return event.actor === heroId && event.reason === "danger" ? "danger" : null;
    case "fireLit":
      return "fire";
    case "actorDied":
    case "gameOver":
      return "death";
    case "newcomerArrived":
    case "beatFired":
      return "notice";
    default:
      return null;
  }
}

export function playEventSounds(
  audio: AudioAdapter,
  events: readonly SimEvent[],
  heroId: number,
): void {
  for (const event of events) {
    const sound = soundForEvent(event, heroId);
    if (sound) void audio.play(sound);
  }
}
