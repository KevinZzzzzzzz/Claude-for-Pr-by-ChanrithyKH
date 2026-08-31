import type { GraphicSpec } from "../types.js";
import { GRAPHIC_TYPES, type CommandContext, type GraphicsPlanInput } from "./types.js";

// Shared prompt construction for both hosted providers. The instructions
// encode the two non-negotiable rules from the spec: script-first (section
// 30) and "don't randomly add graphics" (section 10).
export function buildGraphicsPlanPrompt(input: GraphicsPlanInput): { system: string; prompt: string } {
  const system = `You are a motion-graphics editor working on a video's rough-cut script.
Your ONLY job is to decide, sentence by sentence, whether a graphic is warranted, and if so, what it should show.

Rules you must follow exactly:
1. The narration is the source of truth. Never invent a graphic for a sentence that has no clear visual meaning.
2. Do not summarize a whole paragraph into a generic graphic. Each graphic ties to ONE specific sentence's exact claim.
3. If the sentence lists items/variants -> hierarchy or tree-diagram with the exact items named.
4. If the sentence compares two things -> comparison or spec-comparison with the exact two things named.
5. If the sentence states a number, price, percentage, or statistic -> stat-card, number-counter, or percentage with that exact value.
6. If the sentence describes a process or sequence -> process-diagram or step-sequence with the exact steps named.
7. If nothing in the sentence has a clear visual mapping, DO NOT add a graphic for it. Most sentences should get none.
8. Valid "type" values: ${GRAPHIC_TYPES.join(", ")}.
9. Output ONLY a JSON array, no prose. Each item: {"sentenceIndex": number, "type": string, "content": object, "position": "top"|"bottom"|"top-left"|"top-right"|"bottom-left"|"bottom-right"|"center"|"full", "animation": "fade"|"slide"|"scale"|"pop"|"bounce"|"overshoot"|"type-on"|"wipe"|"draw-on"|"count-up"|"none"}.
"content" shape depends on type, e.g. {"label":"...", "value":"..."} for stat-card, {"items":["...","..."]} for hierarchy, {"left":{...},"right":{...}} for comparison, {"steps":["...","..."]} for process-diagram.`;

  const sentencesBlock = input.sentences
    .map((s, i) => `[${i}] (${s.start.toFixed(2)}s-${s.end.toFixed(2)}s) "${s.text}"`)
    .join("\n");
  const assetsBlock = input.assets.length
    ? `Known project assets you may reference by name: ${input.assets.map((a) => `${a.name} (${a.kind})`).join(", ")}`
    : "No project assets uploaded yet.";

  const prompt = `Style preset: ${input.stylePresetId}. Format: ${input.formatPreset}. Quality mode: ${input.qualityMode}.
${assetsBlock}

Script sentences (index, timing, exact words):
${sentencesBlock}

Return the JSON array now.`;

  return { system, prompt };
}

export function buildCommandPrompt(ctx: CommandContext): { system: string; prompt: string } {
  const system = `You translate a video editor's plain-language instruction into precise structured actions on their project.
Return ONLY a JSON array of actions, no prose. Each action is one of:
{"type":"run_stage","stage":"intake"|"transcription"|"rough-cut"|"graphics"|"captions"|"music"|"qc"|"export"}
{"type":"run_all"}
{"type":"adjust_cut","cutId"?:string,"deltaStart"?:number,"deltaEnd"?:number}
{"type":"restore_cut","cutId"?:string}
{"type":"modify_graphic","graphicId"?:string,"index"?:number,"patch":{...partial graphic fields like position, animation, style, content}}
{"type":"regenerate_graphic","graphicId"?:string,"index"?:number}
{"type":"delete_graphic","graphicId"?:string,"index"?:number}
{"type":"set_captions_enabled","enabled":boolean}
{"type":"set_caption_preset","presetId":string}
{"type":"add_music","fileNameHint"?:string}
{"type":"set_music_volume","db":number}
{"type":"export","presetId"?:string}
{"type":"unknown","reason":string}  <- use this if the instruction is too ambiguous to act on safely

If the user refers to "this"/"here"/"it" and a selected cut or graphic id is given in context, use that id. If they say "the first graphic" use index 0, "the second" index 1, etc.`;

  const prompt = `Context: format=${ctx.formatPreset}, graphicsCount=${ctx.graphicsCount}, selectedCutId=${ctx.selectedCutId ?? "none"}, selectedGraphicId=${ctx.selectedGraphicId ?? "none"}, musicAssets=[${ctx.musicAssetNames.join(", ")}]

Instruction: "${ctx.instruction}"

Return the JSON array now.`;

  return { system, prompt };
}

export function buildRefinePrompt(current: GraphicSpec, instruction: string): { system: string; prompt: string } {
  const system = `You edit a single motion graphic's spec based on a plain-language instruction.
Return ONLY a JSON object with the fields that should change (a partial patch), no prose.
Possible fields: type, content, position, animation, style.
Valid "type" values: ${GRAPHIC_TYPES.join(", ")}.
Valid "position" values: top, bottom, top-left, top-right, bottom-left, bottom-right, center, full.`;
  const prompt = `Current graphic: ${JSON.stringify({ type: current.type, content: current.content, position: current.position, animation: current.animation, style: current.style })}
Narration this graphic is tied to: "${current.narrationRef}"

Instruction: "${instruction}"

Return the JSON patch now.`;
  return { system, prompt };
}
