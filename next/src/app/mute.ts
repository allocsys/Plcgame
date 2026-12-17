// The sound mute choice (#270): kept under its own key, outside the
// save, so New game and Restore never change it. A storage that
// refuses reads or writes just leaves sound on / unremembered.
import type { AudioAdapter, StorageAdapter } from "../platform/types.ts";

export const MUTE_KEY = "plcgame.muted";

// Applies the stored choice to the audio adapter at boot.
export async function loadMute(storage: StorageAdapter, audio: AudioAdapter): Promise<void> {
  try {
    audio.setMuted((await storage.get(MUTE_KEY)) === "1");
  } catch {
    // sound stays on
  }
}

// Mutes or unmutes at once, then remembers the choice.
export function setMute(storage: StorageAdapter, audio: AudioAdapter, muted: boolean): void {
  audio.setMuted(muted);
  try {
    void Promise.resolve(storage.set(MUTE_KEY, muted ? "1" : "0")).catch(() => undefined);
  } catch {
    // not remembered
  }
}
