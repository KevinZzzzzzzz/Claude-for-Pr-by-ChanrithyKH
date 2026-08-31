import type { AssetEntry, GraphicSpec, GraphicType, Word, WorkflowStage } from "../types.js";

export interface ScriptSentence {
  text: string;
  start: number;
  end: number;
  words: Word[];
}

export interface GraphicsPlanInput {
  sentences: ScriptSentence[];
  stylePresetId: string;
  formatPreset: string;
  assets: AssetEntry[];
  qualityMode: "fast" | "balanced" | "high" | "ultra";
}

export type PlannedGraphic = Pick<GraphicSpec, "start" | "end" | "narrationRef" | "type" | "content" | "position" | "animation">;

export type CommandAction =
  | { type: "run_stage"; stage: WorkflowStage }
  | { type: "run_all" }
  | { type: "adjust_cut"; cutId?: string; deltaStart?: number; deltaEnd?: number; note?: string }
  | { type: "restore_cut"; cutId?: string }
  | { type: "modify_graphic"; graphicId?: string; index?: number; patch: Partial<GraphicSpec> }
  | { type: "regenerate_graphic"; graphicId?: string; index?: number }
  | { type: "delete_graphic"; graphicId?: string; index?: number }
  | { type: "set_captions_enabled"; enabled: boolean }
  | { type: "set_caption_preset"; presetId: string }
  | { type: "add_music"; sourceFileId?: string; fileNameHint?: string }
  | { type: "set_music_volume"; db: number }
  | { type: "export"; presetId?: string }
  | { type: "unknown"; reason: string };

export interface CommandContext {
  instruction: string;
  formatPreset: string;
  selectedCutId?: string;
  selectedGraphicId?: string;
  graphicsCount: number;
  musicAssetNames: string[];
}

export interface AICapabilities {
  id: "anthropic" | "openai" | "local";
  planGraphics(input: GraphicsPlanInput): Promise<PlannedGraphic[]>;
  parseCommand(ctx: CommandContext): Promise<CommandAction[]>;
  refineGraphic(current: GraphicSpec, instruction: string): Promise<Partial<GraphicSpec>>;
}

export const GRAPHIC_TYPES: GraphicType[] = [
  "stat-card",
  "number-counter",
  "fact-card",
  "quote-card",
  "label",
  "callout",
  "comparison",
  "pros-cons",
  "spec-comparison",
  "before-after",
  "bar-chart",
  "line-chart",
  "pie-chart",
  "timeline",
  "progress",
  "percentage",
  "flowchart",
  "process-diagram",
  "hierarchy",
  "tree-diagram",
  "step-sequence",
  "annotated-image",
  "highlight-box",
  "logo-reveal",
  "logo-callout",
  "brand-card",
  "watermark",
  "lower-third",
];
