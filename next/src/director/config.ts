// Director provider config (plan.md 6.8, S5-T3): which provider,
// model, key and local endpoint the story director uses. Stored
// through the platform storage adapter under its own key -- never
// in sim state, never in a save, so a shared save/replay cannot
// leak a key. Provider ids and default models are the old game's
// router seeds (engine/planning/router.js); unlike the old game
// there is no model discovery/rotation here: one configured model,
// and any failure falls back to the built-in table.

import type { StorageAdapter } from "../platform/types.ts";

export const PROVIDER_IDS = ["anthropic", "openai", "gemini", "local"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  anthropic: "Claude",
  openai: "OpenAI",
  gemini: "Gemini",
  local: "Local (Ollama / LM Studio)",
};

// First seed model per provider in the old router. Local has no
// default: the model name is whatever the user's server serves.
export const DEFAULT_MODELS: Record<ProviderId, string> = {
  anthropic: "claude-haiku-5-5",
  openai: "gpt-5.4-mini",
  gemini: "gemini-3.5-flash-lite",
  local: "",
};

export const LOCAL_DEFAULT_URL = "http://localhost:11434/v1";

export interface DirectorConfig {
  // Master switch: off = fallback table only, key kept for later.
  enabled: boolean;
  provider: ProviderId;
  model: string;
  key: string;
  // Local OpenAI-compatible base URL (Ollama, LM Studio, ...).
  baseUrl: string;
}

export const DEFAULT_CONFIG: DirectorConfig = {
  enabled: false,
  provider: "anthropic",
  model: DEFAULT_MODELS.anthropic,
  key: "",
  baseUrl: LOCAL_DEFAULT_URL,
};

export const DIRECTOR_CONFIG_KEY = "plcgame-next-director";

// Ported from the old router: only http(s) addresses, no query or
// fragment; anything else falls back to Ollama's default.
export function cleanLocalBase(value: unknown): string {
  const text = typeof value === "string" ? value.trim().replace(/\/+$/, "") : "";
  return /^https?:\/\/[^\s?#]+$/i.test(text) ? text : LOCAL_DEFAULT_URL;
}

const cleanText = (value: unknown, max: number): string =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

// Validate unknown stored/typed config into a safe shape. A model
// left blank for a cloud provider means that provider's default.
export function cleanConfig(value: unknown): DirectorConfig {
  const record = typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  const provider = (PROVIDER_IDS as readonly string[]).includes(record.provider as string)
    ? record.provider as ProviderId
    : DEFAULT_CONFIG.provider;
  const model = cleanText(record.model, 120) || DEFAULT_MODELS[provider];
  return {
    enabled: record.enabled === true,
    provider,
    model,
    key: cleanText(record.key, 300),
    baseUrl: cleanLocalBase(record.baseUrl),
  };
}

// Ready to actually call: enabled, a model, and a key for cloud
// providers (a local server may or may not want one). Not ready =
// the fallback table is the director, exactly as with no key.
export function directorReady(config: DirectorConfig): boolean {
  if (!config.enabled || !config.model) return false;
  return config.provider === "local" || config.key.length > 0;
}

export function configStatus(config: DirectorConfig): string {
  if (!config.enabled) return "Story director: off — built-in fallback table.";
  if (!directorReady(config)) {
    return config.provider === "local"
      ? "Story director: on, but no local model set — fallback table for now."
      : `Story director: on, but no ${PROVIDER_LABELS[config.provider]} key — fallback table for now.`;
  }
  return `Story director: ${PROVIDER_LABELS[config.provider]} · ${config.model} ` +
    "(max 2 calls a day; failures fall back).";
}

export async function loadConfig(storage: StorageAdapter): Promise<DirectorConfig> {
  try {
    const raw = await storage.get(DIRECTOR_CONFIG_KEY);
    return cleanConfig(raw ? JSON.parse(raw) as unknown : null);
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export async function saveConfig(
  storage: StorageAdapter, config: DirectorConfig,
): Promise<DirectorConfig> {
  const clean = cleanConfig(config);
  await storage.set(DIRECTOR_CONFIG_KEY, JSON.stringify(clean));
  return clean;
}
