import type { AIConfig } from "../types.js";
import type { AICapabilities } from "./types.js";
import { localCapabilities } from "./localProvider.js";
import { createAnthropicCapabilities } from "./anthropicProvider.js";
import { createOpenAICapabilities } from "./openaiProvider.js";

// Spec section 22: the video-editing workflow is identical regardless of
// which model backs it. Every call site asks this registry for capabilities
// and never talks to a provider SDK directly.
export function resolveAICapabilities(config: AIConfig): AICapabilities {
  const envVar = config.apiKeyEnvVar || (config.provider === "anthropic" ? "ANTHROPIC_API_KEY" : "OPENAI_API_KEY");
  const apiKey = process.env[envVar];

  if (config.provider === "anthropic" && apiKey) {
    return createAnthropicCapabilities(apiKey, config.model);
  }
  if (config.provider === "openai" && apiKey) {
    return createOpenAICapabilities(apiKey, config.model);
  }
  return localCapabilities;
}
