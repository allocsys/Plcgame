// Comfort choices kept outside the save, like mute: vibration off and
// the left-handed swap (plan.md section 4).
import type { HapticsAdapter, StorageAdapter } from "../platform/types.ts";

const PREFS = {
  still: { key: "plcgame.still", on: "Vibration is off", off: "Vibration is on" },
  lefty: { key: "plcgame.lefty", on: "Left-handed layout", off: "Right-handed layout" },
} as const;
type Pref = keyof typeof PREFS;

export function createPrefs(storage: StorageAdapter, haptics: HapticsAdapter, apply: (lefty: boolean) => void) {
  const on: Record<Pref, boolean> = { still: false, lefty: false };
  const names = Object.keys(PREFS) as Pref[];
  for (const name of names) {
    void Promise.resolve(storage.get(PREFS[name].key)).then((v) => {
      on[name] = v === "1";
      apply(on.lefty);
    }).catch(() => undefined);
  }
  return {
    lefty: (): boolean => on.lefty,
    haptics: {
      tap: () => { if (!on.still) haptics.tap(); },
      buzz: (ms: number) => { if (!on.still) haptics.buzz(ms); },
    } satisfies HapticsAdapter,
    rows: () => names.map((name) => ({
      text: on[name] ? PREFS[name].on : PREFS[name].off,
      flip: () => {
        on[name] = !on[name];
        apply(on.lefty);
        void Promise.resolve(storage.set(PREFS[name].key, on[name] ? "1" : "0")).catch(() => undefined);
      },
    })),
  };
}
