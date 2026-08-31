// The zero-config AI provider: no API key, no network call, works fully
// offline. It implements the same AICapabilities contract as the hosted
// providers (spec section 22 — the workflow must not change based on which
// model is behind it) using targeted rule-based pattern matching instead of
// an LLM. It is intentionally conservative: most sentences get no graphic,
// matching the "don't randomly add graphics" mandate (spec section 10).
import type { GraphicPosition, GraphicSpec, GraphicType } from "../types.js";
import type { AICapabilities, CommandAction, CommandContext, GraphicsPlanInput, PlannedGraphic, ScriptSentence } from "./types.js";

const ORDINALS: Record<string, number> = {
  first: 0,
  second: 1,
  third: 2,
  fourth: 3,
  fifth: 4,
  last: -1,
};

const POSITION_WORDS: Record<string, GraphicPosition> = {
  top: "top",
  bottom: "bottom",
  center: "center",
  middle: "center",
  "top left": "top-left",
  "top right": "top-right",
  "bottom left": "bottom-left",
  "bottom right": "bottom-right",
  left: "bottom-left",
  right: "bottom-right",
};

const COLOR_WORDS: Record<string, string> = {
  red: "#ff3b30",
  blue: "#4f7cff",
  green: "#34c759",
  yellow: "#ffd60a",
  purple: "#af52de",
  orange: "#ff9500",
  black: "#0a0a0a",
  white: "#ffffff",
  pink: "#ff2d78",
  teal: "#33e0ff",
};

function planSentenceGraphic(s: ScriptSentence, sentences: ScriptSentence[], index: number): PlannedGraphic | null {
  const text = s.text.trim();
  const lower = text.toLowerCase();

  const pctMatch = text.match(/\b\d+(\.\d+)?\s?%/);
  if (pctMatch) {
    return {
      start: s.start,
      end: Math.max(s.end, s.start + 2.2),
      narrationRef: text,
      type: "percentage" as GraphicType,
      content: { value: pctMatch[0].replace(/\s/g, ""), label: text.replace(pctMatch[0], "").trim().slice(0, 60) },
      position: "bottom-right",
      animation: "count-up",
    };
  }

  const moneyMatch = text.match(/\$\s?[\d,.]+\s?(million|billion|thousand|k|m|b)?/i);
  const bigNumberMatch = text.match(/\b\d[\d,]*(\.\d+)?\s?(million|billion|thousand)\b/i);
  if (moneyMatch || bigNumberMatch) {
    const value = (moneyMatch ?? bigNumberMatch)![0];
    return {
      start: s.start,
      end: Math.max(s.end, s.start + 2.2),
      narrationRef: text,
      type: "stat-card" as GraphicType,
      content: { value, label: text.replace(value, "").trim().slice(0, 60) },
      position: "bottom-right",
      animation: "count-up",
    };
  }

  if (/\b(vs\.?|versus|compared to|compared with|difference between)\b/i.test(text)) {
    const trigger = text.match(/\b(vs\.?|versus|compared to|compared with|difference between)\b/i)![0];
    const [left, right] = text.split(new RegExp(trigger, "i"));
    return {
      start: s.start,
      end: Math.max(s.end, s.start + 2.8),
      narrationRef: text,
      type: "comparison" as GraphicType,
      content: {
        left: { label: (left ?? "").trim().slice(-40) || "A" },
        right: { label: (right ?? "").trim().slice(0, 40) || "B" },
      },
      position: "full",
      animation: "slide",
    };
  }

  const enumMatch = lower.match(
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+(variants?|versions?|types?|kinds?|options?|models?|categories)\b/
  );
  if (enumMatch) {
    const colonList = text.split(":")[1];
    const items = colonList
      ? colonList
          .split(/,| and /i)
          .map((x) => x.trim())
          .filter(Boolean)
      : [];
    return {
      start: s.start,
      end: Math.max(s.end, s.start + 3),
      narrationRef: text,
      type: "hierarchy" as GraphicType,
      content: { root: text.split(enumMatch[0])[0].trim().slice(-40) || "Overview", items: items.length ? items : ["Item A", "Item B", "Item C"] },
      position: "full",
      animation: "type-on",
    };
  }

  if (/^(first|second|third|next|then|after that|finally),?\b/i.test(lower) || /\bstep (one|two|three|\d+)\b/i.test(lower)) {
    return {
      start: s.start,
      end: Math.max(s.end, s.start + 2.2),
      narrationRef: text,
      type: "step-sequence" as GraphicType,
      content: { step: text },
      position: "bottom",
      animation: "wipe",
    };
  }

  if (/"[^"]{6,}"/.test(text)) {
    const quote = text.match(/"([^"]{6,})"/)?.[1] ?? text;
    return {
      start: s.start,
      end: Math.max(s.end, s.start + 2.6),
      narrationRef: text,
      type: "quote-card" as GraphicType,
      content: { quote },
      position: "center",
      animation: "fade",
    };
  }

  if (/\b(our logo|the logo|our brand)\b/i.test(text)) {
    return {
      start: s.start,
      end: Math.max(s.end, s.start + 1.8),
      narrationRef: text,
      type: "logo-callout" as GraphicType,
      content: { assetHint: "logo" },
      position: "top-right",
      animation: "pop",
    };
  }

  return null;
}

function planGraphics(input: GraphicsPlanInput): PlannedGraphic[] {
  const results: PlannedGraphic[] = [];
  input.sentences.forEach((s, i) => {
    const g = planSentenceGraphic(s, input.sentences, i);
    if (g) results.push(g);
  });
  return results;
}

function resolveIndex(instruction: string): number | undefined {
  for (const [word, idx] of Object.entries(ORDINALS)) {
    if (instruction.includes(word)) return idx;
  }
  const numMatch = instruction.match(/graphic\s*#?(\d+)/i);
  if (numMatch) return Number(numMatch[1]) - 1;
  return undefined;
}

function resolvePosition(instruction: string): GraphicPosition | undefined {
  for (const [phrase, pos] of Object.entries(POSITION_WORDS)) {
    if (instruction.includes(phrase)) return pos;
  }
  return undefined;
}

function resolveColor(instruction: string): string | undefined {
  for (const [word, hex] of Object.entries(COLOR_WORDS)) {
    if (instruction.includes(word)) return hex;
  }
  return undefined;
}

async function parseCommand(ctx: CommandContext): Promise<CommandAction[]> {
  const i = ctx.instruction.toLowerCase().trim();

  if (/\b(edit everything|full automation|automate everything|do (it |the whole thing )?all)\b/.test(i)) {
    return [{ type: "run_all" }];
  }
  if (/\brough[- ]?cut\b/.test(i) && /\b(run|generate|create|start)\b/.test(i)) {
    return [{ type: "run_stage", stage: "rough-cut" }];
  }
  if (/\bgraphics\b/.test(i) && /\b(run|generate|create|add)\b/.test(i)) {
    return [{ type: "run_stage", stage: "graphics" }];
  }
  if (/\bcaptions?\b/.test(i) && /\b(run|generate|create|add)\b/.test(i)) {
    return [{ type: "run_stage", stage: "captions" }];
  }
  if (/\bremove all captions|delete all captions|turn off captions|disable captions\b/.test(i)) {
    return [{ type: "set_captions_enabled", enabled: false }];
  }
  if (/\bexport|render (the )?(final )?video\b/.test(i)) {
    return [{ type: "export" }];
  }
  if (/\bmusic\b/.test(i) && /\b(add|use|import)\b/.test(i)) {
    const nameMatch = ctx.instruction.match(/"([^"]+)"/);
    return [{ type: "add_music", fileNameHint: nameMatch?.[1] ?? ctx.musicAssetNames[0] }];
  }
  const dbMatch = i.match(/(-?\d+(\.\d+)?)\s?db/);
  if (dbMatch && /music/.test(i)) {
    return [{ type: "set_music_volume", db: Number(dbMatch[1]) }];
  }
  if (/\bmusic\b/.test(i) && /\bquieter|lower|softer\b/.test(i)) {
    return [{ type: "set_music_volume", db: -28 }];
  }
  if (/\bmusic\b/.test(i) && /\blouder|higher\b/.test(i)) {
    return [{ type: "set_music_volume", db: -14 }];
  }

  if (/\bgraphic\b/.test(i) || /\bit\b/.test(i)) {
    const index = resolveIndex(i);
    const graphicId = index === undefined ? ctx.selectedGraphicId : undefined;
    if (index !== undefined || graphicId) {
      const patch: Partial<GraphicSpec> = {};
      const position = resolvePosition(i);
      if (position) patch.position = position;
      if (/smaller|shrink|reduce/.test(i)) patch.content = { sizeDeltaPct: -20 };
      if (/bigger|larger|increase/.test(i)) patch.content = { ...(patch.content ?? {}), sizeDeltaPct: 20 };
      const color = resolveColor(i);
      if (color && /color/.test(i)) patch.content = { ...(patch.content ?? {}), accentColorOverride: color };
      if (/subtle/.test(i)) patch.animation = "fade";
      const typeMatch = i.match(
        /(flowchart|comparison|chart|hierarchy|tree|timeline|bar chart|line chart|pie chart|process diagram|stat card|quote card)/
      );
      if (typeMatch) {
        const map: Record<string, GraphicType> = {
          flowchart: "flowchart",
          comparison: "comparison",
          chart: "bar-chart",
          hierarchy: "hierarchy",
          tree: "tree-diagram",
          timeline: "timeline",
          "bar chart": "bar-chart",
          "line chart": "line-chart",
          "pie chart": "pie-chart",
          "process diagram": "process-diagram",
          "stat card": "stat-card",
          "quote card": "quote-card",
        };
        patch.type = map[typeMatch[1]];
      }
      if (Object.keys(patch).length > 0) {
        return [{ type: "modify_graphic", index, graphicId, patch }];
      }
      if (/regenerate/.test(i)) return [{ type: "regenerate_graphic", index, graphicId }];
      if (/delete|remove/.test(i)) return [{ type: "delete_graphic", index, graphicId }];
    }
  }

  return [
    {
      type: "unknown",
      reason:
        "The local rule-based assistant couldn't confidently parse this instruction. Configure an Anthropic or OpenAI API key in Settings for full natural-language understanding of arbitrary phrasing.",
    },
  ];
}

async function refineGraphic(current: GraphicSpec, instruction: string): Promise<Partial<GraphicSpec>> {
  const i = instruction.toLowerCase();
  const patch: Partial<GraphicSpec> = {};
  const position = resolvePosition(i);
  if (position) patch.position = position;
  if (/smaller|shrink|reduce/.test(i)) {
    const pctMatch = i.match(/(\d+)\s?%/);
    patch.content = { ...current.content, sizeDeltaPct: -(pctMatch ? Number(pctMatch[1]) : 20) };
  }
  if (/bigger|larger|increase/.test(i)) {
    const pctMatch = i.match(/(\d+)\s?%/);
    patch.content = { ...current.content, sizeDeltaPct: pctMatch ? Number(pctMatch[1]) : 20 };
  }
  const color = resolveColor(i);
  if (color) patch.content = { ...(patch.content ?? current.content), accentColorOverride: color };
  if (/subtle/.test(i)) patch.animation = "fade";
  if (/logo/.test(i)) patch.content = { ...(patch.content ?? current.content), showLogo: true };
  return patch;
}

export const localCapabilities: AICapabilities = {
  id: "local",
  planGraphics: async (input) => planGraphics(input),
  parseCommand,
  refineGraphic,
};
