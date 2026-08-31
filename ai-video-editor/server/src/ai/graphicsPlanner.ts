import crypto from "node:crypto";
import { v4 as uuid } from "uuid";
import type { AssetEntry, GraphicSpec, Transcript } from "../types.js";
import { segmentSentences } from "./sentences.js";
import type { AICapabilities } from "./types.js";

function contentHash(g: Pick<GraphicSpec, "type" | "content" | "position" | "animation" | "style">): string {
  return crypto.createHash("sha1").update(JSON.stringify(g)).digest("hex").slice(0, 16);
}

/**
 * Runs the graphics planner against a rough-cut transcript. Locked graphics
 * (the user has manually approved/edited them) are preserved untouched;
 * everything else is regenerated from the current script. This is what
 * keeps re-running "Generate Graphics" non-destructive to work already done.
 */
export async function planProjectGraphics(
  capabilities: AICapabilities,
  transcript: Transcript,
  stylePresetId: string,
  formatPreset: string,
  assets: AssetEntry[],
  qualityMode: "fast" | "balanced" | "high" | "ultra",
  existing: GraphicSpec[]
): Promise<GraphicSpec[]> {
  const sentences = segmentSentences(transcript.words);
  const planned = await capabilities.planGraphics({ sentences, stylePresetId, formatPreset, assets, qualityMode });

  const locked = existing.filter((g) => g.locked);
  const generated: GraphicSpec[] = planned.map((p) => {
    const base: Omit<GraphicSpec, "contentHash"> = {
      id: uuid(),
      start: p.start,
      end: p.end,
      narrationRef: p.narrationRef,
      type: p.type,
      content: p.content,
      position: p.position,
      animation: p.animation,
      style: stylePresetId,
      status: "planned",
      locked: false,
    };
    return { ...base, contentHash: contentHash(base) };
  });

  // drop any freshly-planned graphic that overlaps a locked one in time —
  // the user's locked choice for that moment wins.
  const filtered = generated.filter((g) => !locked.some((l) => g.start < l.end && g.end > l.start));

  return [...locked, ...filtered].sort((a, b) => a.start - b.start);
}
