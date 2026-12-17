import type { SimState } from "./state.ts";

// Deterministic state hash (plan.md 12.8): JSON with object keys sorted
// recursively, then FNV-1a 32-bit over the UTF-16 code units.
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return "[" + value.map((item) => stableStringify(item)).join(",") + "]";
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const parts: string[] = [];
  for (const key of keys) {
    const item = record[key];
    if (item === undefined) continue;
    parts.push(JSON.stringify(key) + ":" + stableStringify(item));
  }
  return "{" + parts.join(",") + "}";
}

export function hashState(state: SimState): number {
  const text = stableStringify(state);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}
