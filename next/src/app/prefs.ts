// Comfort choices kept outside the save, like mute: vibration off and
// the left-handed swap (plan.md section 4).
import { comfort } from "../render/comfort.ts";
import type { HapticsAdapter, StorageAdapter } from "../platform/types.ts";

const PREFS = {
  still: { key: "plcgame.still", on: "Vibration is off", off: "Vibration is on" },
  lefty: { key: "plcgame.lefty", on: "Left-handed layout", off: "Right-handed layout" },
  plain: { key: "plcgame.plain", on: "Takeovers show a plain label", off: "Takeovers bend the screen" },
} as const;
type Pref = keyof typeof PREFS;

export function createPrefs(storage: StorageAdapter, haptics: HapticsAdapter, apply: (lefty: boolean) => void) {
  const on: Record<Pref, boolean> = { still: false, lefty: false, plain: false };
  const names = Object.keys(PREFS) as Pref[];
  for (const name of names) {
    void Promise.resolve(storage.get(PREFS[name].key)).then((v) => {
      on[name] = v === "1";
      comfort.plain = on.plain;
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
        comfort.plain = on.plain;
        apply(on.lefty);
        void Promise.resolve(storage.set(PREFS[name].key, on[name] ? "1" : "0")).catch(() => undefined);
      },
    })),
  };
}
