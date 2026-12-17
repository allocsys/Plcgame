// Adaptive resolution: sustained vsync misses step the pixel ratio
// down (2 -> 1.5/1.25/1); a long clean stretch steps it back up one
// step at a time. A fast phone never leaves 2.

// Pixel-ratio steps below the full ratio.
const RATIO_STEPS = [1, 1.25, 1.5];
// Seconds of clean frames before the ratio steps back up.
const RECOVER_SECONDS = 10;

export class AdaptiveRatio {
  cap = Number.POSITIVE_INFINITY;
  private lastDrawAt = 0;
  private emaDelta = 0;
  private overFrames = 0;
  private cooldown = 0;
  private cleanSeconds = 0;
  private recoverAfter = RECOVER_SECONDS;
  private steppedUp = false;
  // Frames left in which a fresh raise is still on probation.
  private probeFrames = 0;

  // Feed one frame; true when the cap changed and a resize is due.
  frame(time: number, ratio: number, base: number): boolean {
    const delta = this.lastDrawAt > 0 ? time - this.lastDrawAt : 0;
    this.lastDrawAt = time;
    if (delta <= 0.004 || delta >= 0.25) return false;
    // EMA of frame time: a 5-10% vsync-miss rate (camp/party on CI,
    // draw p95 13-19 ms) settles the EMA above 17.5 ms while a clean
    // 60 fps phone sits at 16.7 and never adapts. The old slow-frame
    // counter needed a >33% miss rate, so it never fired in exactly
    // the marginal case it exists for.
    this.emaDelta = this.emaDelta > 0 ? this.emaDelta * 0.92 + delta * 0.08 : delta;
    if (this.cooldown > 0) {
      this.cooldown -= 1;
      return false;
    }
    // A raise is on probation for ~10 s: a miss streak ends it after
    // 12 frames, not 45, so a failed raise costs few frames.
    const need = this.probeFrames > 0 ? 12 : 45;
    if (this.probeFrames > 0) this.probeFrames -= 1;
    if (this.emaDelta > 0.0175) {
      this.cleanSeconds = 0;
      // Sustained, not one stall: ~0.75 s over the line.
      if (ratio > 1) this.overFrames += 1;
      return this.overFrames >= need && this.stepDown(ratio);
    }
    this.overFrames = 0;
    // A vsynced 60 fps phone sits at 16.7 ms, so "clean" has to be
    // just above that.
    if (this.emaDelta >= 0.0172 || ratio >= base) return false;
    this.cleanSeconds += delta;
    return this.cleanSeconds >= this.recoverAfter && this.stepUp(ratio);
  }

  private stepDown(ratio: number): boolean {
    const target = this.emaDelta > 0.024 ? 1 : this.emaDelta > 0.02 ? 1.25 : 1.5;
    const below = RATIO_STEPS.filter((r) => r < ratio).pop() ?? 1;
    if (!this.steppedUp) return this.settle(Math.min(target, below));
    // A raise that did not hold: go back one step only (the ratio that
    // was working, whose layers are still around) and wait twice as long.
    this.recoverAfter *= 2;
    this.steppedUp = false;
    return this.settle(below);
  }

  private stepUp(ratio: number): boolean {
    this.steppedUp = true;
    this.probeFrames = 600;
    return this.settle(RATIO_STEPS.find((r) => r > ratio) ?? Number.POSITIVE_INFINITY, 60);
  }

  private settle(cap: number, cooldown = 240): boolean {
    this.cap = cap;
    this.overFrames = 0;
    this.cleanSeconds = 0;
    this.cooldown = cooldown;
    this.emaDelta = 0;
    return true;
  }
}
