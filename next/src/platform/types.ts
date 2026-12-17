// Platform adapter interfaces (S1-T8, plan.md 6.10): storage, audio,
// haptics and app lifecycle sit behind small interfaces with browser
// implementations now and Capacitor implementations later. The sim and
// rules never import this layer; only the app wires it up.

// Async because Capacitor storage is async; the browser implementation
// resolves immediately. Values are strings; serializing state is the
// caller's job (saves arrive in Slice 2).
export interface StorageAdapter {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
  // False once writes only reach memory (a refused or full backend fell
  // back to it): the save will not outlive this session. Absent means the
  // adapter has no such failure mode (#267).
  persistent?(): boolean;
}

// Sound effects by name. Slice 1 ships a silent stub; real sounds land
// with the actions that make them. unlock() is called from a user gesture
// so a later WebAudio implementation can start its context.
export interface AudioAdapter {
  unlock(): void;
  play(name: string): Promise<void>;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
}

export interface HapticsAdapter {
  // A short tick for taps and confirmations.
  tap(): void;
  // A longer buzz, e.g. danger. Milliseconds, clamped by the platform.
  buzz(ms: number): void;
}

export type LifecycleListener = (visible: boolean) => void;

// In solo, hidden pauses the game and showing resumes with no time jump
// (plan.md 6.10); the app subscribes here and drives its loop from it.
export interface LifecycleAdapter {
  isVisible(): boolean;
  // Returns an unsubscribe function.
  onChange(listener: LifecycleListener): () => void;
}

export interface Platform {
  storage: StorageAdapter;
  audio: AudioAdapter;
  haptics: HapticsAdapter;
  lifecycle: LifecycleAdapter;
}
