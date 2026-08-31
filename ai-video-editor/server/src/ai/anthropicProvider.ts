import type { GraphicSpec } from "../types.js";
import { callAnthropic, extractJson } from "./llm.js";
import { buildCommandPrompt, buildGraphicsPlanPrompt, buildRefinePrompt } from "./prompts.js";
import type { AICapabilities, CommandAction, CommandContext, GraphicsPlanInput, PlannedGraphic } from "./types.js";
import { localCapabilities } from "./localProvider.js";

export function createAnthropicCapabilities(apiKey: string, model = "claude-sonnet-5"): AICapabilities {
  return {
    id: "anthropic",
    async planGraphics(input: GraphicsPlanInput): Promise<PlannedGraphic[]> {
      const { system, prompt } = buildGraphicsPlanPrompt(input);
      try {
        const text = await callAnthropic({ apiKey, model, system, prompt, maxTokens: 4096 });
        const raw = extractJson<Array<Record<string, any>>>(text);
        return raw
          .filter((r) => typeof r.sentenceIndex === "number" && input.sentences[r.sentenceIndex])
          .map((r) => {
            const s = input.sentences[r.sentenceIndex];
            return {
              start: s.start,
              end: s.end,
              narrationRef: s.text,
              type: r.type,
              content: r.content ?? {},
              position: r.position ?? "bottom",
              animation: r.animation ?? "fade",
            };
          });
      } catch (err) {
        // graceful degradation: fall back to the local heuristic planner
        // rather than leaving the user with a hard failure.
        return localCapabilities.planGraphics(input);
      }
    },
    async parseCommand(ctx: CommandContext): Promise<CommandAction[]> {
      const { system, prompt } = buildCommandPrompt(ctx);
      try {
        const text = await callAnthropic({ apiKey, model, system, prompt, maxTokens: 1024 });
        return extractJson<CommandAction[]>(text);
      } catch {
        return localCapabilities.parseCommand(ctx);
      }
    },
    async refineGraphic(current: GraphicSpec, instruction: string): Promise<Partial<GraphicSpec>> {
      const { system, prompt } = buildRefinePrompt(current, instruction);
      try {
        const text = await callAnthropic({ apiKey, model, system, prompt, maxTokens: 1024 });
        return extractJson<Partial<GraphicSpec>>(text);
      } catch {
        return localCapabilities.refineGraphic(current, instruction);
      }
    },
  };
}
