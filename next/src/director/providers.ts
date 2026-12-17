// Provider router (plan.md 6.8, S5-T3): Claude, OpenAI, Gemini
// and a local OpenAI-compatible server (Ollama, LM Studio)
// behind the Director interface, ported from the old game's
// router request/response shapes (engine/planning/router.js).
// Deliberately smaller than the old router: one configured model,
// no discovery, rotation or cooldowns -- the director calls at
// most twice a day and any failure (HTTP error, timeout, empty
// or unparseable reply) is covered by the fallback table in the
// controller. Fetch is injectable; tests use fakes only and no
// test or CI run touches the network or a real key.

import { cleanNarrationText } from "../rules/beats.ts";
import type { DirectorConfig } from "./config.ts";
import { directorReady } from "./config.ts";
import { buildDirectorPrompt, buildSayPrompt } from "./prompt.ts";
import type { DirectorPrompt } from "./prompt.ts";
import type { BeatBatch, Director, DirectorSummary } from "./types.ts";
import { extractJson } from "./validate.ts";

export interface ProviderRequest {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

// The slice of fetch the router needs, so fakes stay tiny.
export interface FetchResponseLike {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => Promise<FetchResponseLike>;

const browserFetch: FetchLike = (url, init) => fetch(url, init);

// Build one provider request. Shapes match the old router; the
// Gemini key rides in the x-goog-api-key header instead of the
// old query string, so it never lands in a URL or log.
export function buildProviderRequest(
  config: DirectorConfig, prompt: DirectorPrompt,
): ProviderRequest {
  const { provider, model, key } = config;
  switch (provider) {
    case "anthropic":
      return {
        url: "https://api.anthropic.com/v1/messages",
        headers: {
          "content-type": "application/json",
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: {
          model, max_tokens: 900, system: prompt.system,
          messages: [{ role: "user", content: prompt.user }],
        },
      };
    case "openai":
      return {
        url: "https://api.openai.com/v1/chat/completions",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: {
          model, response_format: { type: "json_object" },
          messages: [
            { role: "system", content: prompt.system },
            { role: "user", content: prompt.user },
          ],
        },
      };
    case "gemini": {
      // Gemma models take no systemInstruction or JSON mode in
      // the old router either: fold the system text into the turn.
      const gemma = model.startsWith("gemma");
      const body: Record<string, unknown> = {
        contents: [{
          role: "user",
          parts: [{ text: gemma ? `${prompt.system}\n\n${prompt.user}` : prompt.user }],
        }],
      };
      if (!gemma) {
        body.systemInstruction = { parts: [{ text: prompt.system }] };
        body.generationConfig = { responseMimeType: "application/json" };
      }
      return {
        url: "https://generativelanguage.googleapis.com/v1beta/models/" +
          `${encodeURIComponent(model)}:generateContent`,
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body,
      };
    }
    case "local":
      return {
        url: `${config.baseUrl}/chat/completions`,
        headers: {
          "content-type": "application/json",
          ...(key ? { authorization: `Bearer ${key}` } : {}),
        },
        body: {
          model, max_tokens: 900,
          messages: [
            { role: "system", content: prompt.system },
            { role: "user", content: prompt.user },
          ],
        },
      };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOfParts(parts: unknown): string {
  if (!Array.isArray(parts)) return "";
  return parts.map((part) =>
    isRecord(part) && typeof part.text === "string" ? part.text : "").join("");
}

// Pull the reply text out of each provider's response shape;
// anything unexpected reads as empty, which the caller treats
// as a failed call (fallback covers it).
export function extractProviderText(provider: DirectorConfig["provider"], json: unknown): string {
  if (!isRecord(json)) return "";
  switch (provider) {
    case "anthropic":
      return textOfParts(json.content);
    case "openai":
    case "local": {
      const choices = Array.isArray(json.choices) ? json.choices : [];
      const first = isRecord(choices[0]) ? choices[0] : {};
      const message = isRecord(first.message) ? first.message : {};
      return typeof message.content === "string" ? message.content : "";
    }
    case "gemini": {
      const candidates = Array.isArray(json.candidates) ? json.candidates : [];
      const first = isRecord(candidates[0]) ? candidates[0] : {};
      const content = isRecord(first.content) ? first.content : {};
      return textOfParts(content.parts);
    }
  }
}

export interface ProviderDirectorDeps {
  fetch?: FetchLike;
  timeoutMs?: number;
}

// Default deadlines: cloud calls are quick; a local model may
// need to load first (the old router allowed 180 s locally).
export function providerTimeoutMs(config: DirectorConfig): number {
  return config.provider === "local" ? 120_000 : 30_000;
}

export function createProviderDirector(
  config: DirectorConfig, deps: ProviderDirectorDeps = {},
): Director {
  const fetchFn = deps.fetch ?? browserFetch;
  const timeoutMs = deps.timeoutMs ?? providerTimeoutMs(config);

  async function call(prompt: DirectorPrompt): Promise<string> {
    if (!directorReady(config)) throw new Error("director is not configured");
    const request = buildProviderRequest(config, prompt);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchFn(request.url, {
        method: "POST",
        headers: request.headers,
        body: JSON.stringify(request.body),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`provider HTTP ${response.status}`);
      const text = extractProviderText(config.provider, await response.json());
      if (!text.trim()) throw new Error("provider returned an empty reply");
      return text;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    name: config.provider,
    async plan(summary: DirectorSummary): Promise<BeatBatch> {
      const text = await call(buildDirectorPrompt(summary));
      const parsed = extractJson(text);
      // Unparseable output is a malformed batch, not a silent
      // failure: returning it lets the sim drop it with a
      // beatDropped event while the fallback table covers.
      if (parsed === null) return { beats: "unparseable" } as unknown as BeatBatch;
      return parsed as BeatBatch;
    },
    async say(text: string, summary: DirectorSummary): Promise<string> {
      const reply = await call(buildSayPrompt(summary, text));
      const parsed = extractJson(reply);
      const narration = isRecord(parsed) ? cleanNarrationText(parsed.narration) : null;
      // A plain-prose reply is still usable narration, capped.
      const line = narration ?? cleanNarrationText(reply.replace(/\s+/g, " ").trim().slice(0, 280));
      if (!line) throw new Error("provider returned no narration");
      return line;
    },
  };
}
