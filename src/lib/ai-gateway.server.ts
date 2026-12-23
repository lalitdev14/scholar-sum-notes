import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

/**
 * Pluggable AI provider.
 *
 * Supply ONE provider key (checked in this order):
 *
 *   OPENAI_API_KEY=sk-...                 -> api.openai.com
 *   GOOGLE_GENERATIVE_AI_API_KEY=...      -> Google AI (OpenAI-compatible endpoint)
 *
 * Optional overrides:
 *   AI_BASE_URL   - any other OpenAI-compatible endpoint
 *   AI_API_KEY    - key for AI_BASE_URL
 *   AI_REASONING_EFFORT - low | medium | high | off (default: low for Google, off otherwise)
 *   AI_TEXT_MODEL - model id for note summaries, handwriting transcription and slide overviews
 */

type ProviderConfig = {
  name: string;
  baseURL: string;
  headers: Record<string, string>;
  defaultModel: string;
};

function resolveProviderConfig(): ProviderConfig {
  const config = findProviderConfig();
  if (config) return config;
  throw new Error(
    "AI is not configured. Set OPENAI_API_KEY, GOOGLE_GENERATIVE_AI_API_KEY, or AI_BASE_URL + AI_API_KEY.",
  );
}

/** The configured main provider, or null when no AI key is set. */
function findProviderConfig(): ProviderConfig | null {
  const custom = process.env["AI_BASE_URL"];
  const customKey = process.env["AI_API_KEY"];
  if (custom && customKey) {
    return {
      name: "custom",
      baseURL: custom,
      headers: { Authorization: `Bearer ${customKey}` },
      defaultModel: process.env["AI_TEXT_MODEL"] ?? "gpt-4o-mini",
    };
  }

  const openaiKey = process.env["OPENAI_API_KEY"];
  if (openaiKey) {
    return {
      name: "openai",
      baseURL: "https://api.openai.com/v1",
      headers: { Authorization: `Bearer ${openaiKey}` },
      defaultModel: process.env["AI_TEXT_MODEL"] ?? "gpt-4o-mini",
    };
  }

  const googleKey = process.env["GOOGLE_GENERATIVE_AI_API_KEY"];
  if (googleKey) {
    return {
      name: "google",
      baseURL: "https://generativelanguage.googleapis.com/v1beta/openai",
      headers: { Authorization: `Bearer ${googleKey}` },
      defaultModel: process.env["AI_TEXT_MODEL"] ?? "gemini-3.8-flash",
    };
  }

  return null;
}

/** Returns a ready-to-use text model for whichever provider is configured. */
export function resolveTextModel() {
  return modelFor(resolveProviderConfig());
}

function modelFor(
  config: ProviderConfig,
  modelId = config.defaultModel,
  options: { includeUsage?: boolean } = {},
) {
  // Thinking effort for reasoning models (Gemini 3.x, o-series). "low" keeps note summaries
  // and transcriptions fast; set AI_REASONING_EFFORT=off to send nothing.
  const effort = process.env["AI_REASONING_EFFORT"] ?? (config.name === "google" ? "low" : "off");
  const provider = createOpenAICompatible({
    name: config.name,
    baseURL: config.baseURL,
    headers: config.headers,
    // Use the provider's native JSON-schema mode for structured output (faster, reliable).
    supportsStructuredOutputs: true,
    ...(options.includeUsage ? { includeUsage: true } : {}),
    transformRequestBody: (body) =>
      effort === "off" || body["reasoning_effort"] ? body : { ...body, reasoning_effort: effort },
  });
  return provider(modelId);
}

/**
 * The Concept tutor's model (REQ-2026-12-22-subject-concept-tutor-chatbot). Server-only env:
 *
 *   TUTOR_AI_BASE_URL - any OpenAI-compatible chat endpoint (e.g. https://api.example.com/v1)
 *   TUTOR_AI_API_KEY  - its key (optional for keyless local endpoints)
 *   TUTOR_AI_MODEL    - model id (default gpt-4o-mini)
 *
 * Without TUTOR_AI_BASE_URL the tutor uses the main provider above (TUTOR_AI_MODEL still
 * overrides its model). Returns null when nothing is configured. Streaming asks the provider
 * to report token usage (`stream_options.include_usage`) so the tutor's token budget
 * (REQ-2026-12-22-tutor-token-cost-guard) counts real tokens.
 */
export function resolveTutorModel() {
  const baseURL = process.env["TUTOR_AI_BASE_URL"]?.trim();
  const model = process.env["TUTOR_AI_MODEL"]?.trim();
  if (baseURL) {
    const key = process.env["TUTOR_AI_API_KEY"]?.trim();
    const provider = createOpenAICompatible({
      name: "tutor",
      baseURL: baseURL.replace(/\/+$/, ""),
      headers: key ? { Authorization: `Bearer ${key}` } : {},
      includeUsage: true,
    });
    return provider(model || "gpt-4o-mini");
  }
  const config = findProviderConfig();
  return config ? modelFor(config, model || config.defaultModel, { includeUsage: true }) : null;
}

/** True when the tutor has a model to talk to (for the panel's "not set up" state). */
export function isTutorConfigured(): boolean {
  return !!process.env["TUTOR_AI_BASE_URL"]?.trim() || findProviderConfig() !== null;
}
