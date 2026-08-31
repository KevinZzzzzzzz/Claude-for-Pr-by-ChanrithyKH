// Dispatches parsed CommandActions (spec section 26) onto an in-memory
// Project. Actions that only touch project state (cut edits, graphic
// patches, caption/music settings) are applied here directly and
// synchronously. Actions that kick off real pipeline work (transcription,
// rough-cut, graphics, captions, music render, export, or "run everything")
// are handed back as `triggers` for the API route to execute, since that
// work is async/IO-bound and the route layer already owns those pipelines
// — keeping this module free of a circular dependency on api/.
import type { GraphicSpec, Project, WorkflowStage } from "../types.js";
import { restoreSection, extendCut } from "../editing/timeline.js";
import { getCaptionPreset } from "../captions/presets.js";
import type { CommandAction } from "./types.js";

export interface DispatchResult {
  project: Project;
  applied: string[];
  triggers: Array<{ kind: "stage"; stage: WorkflowStage } | { kind: "run_all" } | { kind: "export"; presetId?: string }>;
  needsRegenerate: string[]; // graphic ids that should be re-rendered
}

function resolveGraphic(project: Project, action: { graphicId?: string; index?: number }): GraphicSpec | undefined {
  if (action.graphicId) return project.graphics.find((g) => g.id === action.graphicId);
  if (action.index !== undefined) {
    const idx = action.index < 0 ? project.graphics.length + action.index : action.index;
    return project.graphics[idx];
  }
  return undefined;
}

function applySizeDelta(content: Record<string, unknown>): Record<string, unknown> {
  if (typeof content.sizeDeltaPct !== "number") return content;
  const delta = content.sizeDeltaPct as number;
  const current = typeof content.sizePct === "number" ? (content.sizePct as number) : 100;
  const next = Math.max(30, Math.min(200, current + delta));
  const { sizeDeltaPct, ...rest } = content;
  return { ...rest, sizePct: next };
}

export function applyCommandActions(project: Project, actions: CommandAction[]): DispatchResult {
  const applied: string[] = [];
  const triggers: DispatchResult["triggers"] = [];
  const needsRegenerate: string[] = [];

  for (const action of actions) {
    switch (action.type) {
      case "run_stage":
        triggers.push({ kind: "stage", stage: action.stage });
        applied.push(`Queued stage: ${action.stage}`);
        break;
      case "run_all":
        triggers.push({ kind: "run_all" });
        applied.push("Queued full automation (Edit Everything)");
        break;
      case "export":
        triggers.push({ kind: "export", presetId: action.presetId });
        applied.push("Queued export");
        break;
      case "adjust_cut": {
        if (!project.roughCut) {
          applied.push("No rough cut yet — nothing to adjust.");
          break;
        }
        const cutId = action.cutId ?? project.roughCut.cuts[project.roughCut.cuts.length - 1]?.id;
        if (cutId) {
          extendCut(project.roughCut, cutId, action.deltaStart ?? 0, action.deltaEnd ?? 0);
          applied.push(`Adjusted cut ${cutId}`);
        }
        break;
      }
      case "restore_cut": {
        if (!project.roughCut) break;
        const cutId = action.cutId ?? project.roughCut.cuts[project.roughCut.cuts.length - 1]?.id;
        if (cutId) {
          restoreSection(project.roughCut, cutId);
          applied.push(`Restored cut ${cutId}`);
        }
        break;
      }
      case "modify_graphic": {
        const g = resolveGraphic(project, action);
        if (!g) {
          applied.push("Couldn't find that graphic.");
          break;
        }
        if (g.locked) {
          applied.push(`Graphic ${g.id} is locked — unlock it first.`);
          break;
        }
        if (action.patch.position) g.position = action.patch.position;
        if (action.patch.animation) g.animation = action.patch.animation;
        if (action.patch.type) g.type = action.patch.type;
        if (action.patch.style) g.style = action.patch.style;
        if (action.patch.content) g.content = applySizeDelta({ ...g.content, ...action.patch.content });
        g.status = "planned";
        needsRegenerate.push(g.id);
        applied.push(`Updated graphic ${g.id}`);
        break;
      }
      case "regenerate_graphic": {
        const g = resolveGraphic(project, action);
        if (g && !g.locked) {
          g.status = "planned";
          needsRegenerate.push(g.id);
          applied.push(`Regenerating graphic ${g.id}`);
        }
        break;
      }
      case "delete_graphic": {
        const g = resolveGraphic(project, action);
        if (g) {
          project.graphics = project.graphics.filter((x) => x.id !== g.id);
          applied.push(`Deleted graphic ${g.id}`);
        }
        break;
      }
      case "set_captions_enabled":
        project.captions.enabled = action.enabled;
        applied.push(`Captions ${action.enabled ? "enabled" : "disabled"}`);
        break;
      case "set_caption_preset":
        project.captions.presetId = getCaptionPreset(action.presetId).id;
        applied.push(`Caption preset set to ${action.presetId}`);
        break;
      case "add_music": {
        const asset = action.sourceFileId
          ? project.sources.find((s) => s.id === action.sourceFileId)
          : project.sources.find(
              (s) => s.kind === "music" && (!action.fileNameHint || s.originalName.toLowerCase().includes(action.fileNameHint.toLowerCase()))
            );
        if (asset) {
          project.music.push({
            id: asset.id,
            sourceFileId: asset.id,
            startSec: 0,
            volumeDb: -23,
            peakVolumeDb: -14,
            fadeInSec: 1.5,
            fadeOutSec: 2,
            loop: true,
            duckEnabled: true,
            duckThresholdDb: -30,
            duckRatio: 8,
          });
          applied.push(`Added music: ${asset.originalName}`);
        } else {
          applied.push("Couldn't find a matching music file in this project's assets.");
        }
        break;
      }
      case "set_music_volume":
        project.music.forEach((m) => (m.volumeDb = action.db));
        applied.push(`Music volume set to ${action.db} dB`);
        break;
      case "unknown":
        applied.push(`Couldn't act on that: ${action.reason}`);
        break;
    }
  }

  return { project, applied, triggers, needsRegenerate };
}
