// Automatic QC pass (spec section 28-29) run before export. Checks that can
// be done from project state alone (missing assets, sync, safe zones,
// overlap heuristics) always run; checks that need the rendered file
// (black frames, clipping) run when a finished export is available.
//
// Note on face/subject awareness: real face detection needs a vision model
// we don't bundle here. `full`/`center` graphics are flagged with a
// conservative heuristic (they occupy the zone a talking-head speaker
// usually sits in) rather than actual face coordinates — treat that
// specific check as a placeholder for a proper face-detection pass.
import path from "node:path";
import { audioStats, detectBlackFrames, probeMedia } from "../media/ffmpeg.js";
import { getCaptionPreset } from "../captions/presets.js";
import { canvasSizeForPosition } from "../graphics/canvas.js";
import { getExportPreset } from "../export/presets.js";
import type { Project } from "../types.js";

export interface QCIssue {
  id: string;
  severity: "error" | "warning";
  category: "audio" | "video" | "captions" | "graphics" | "safe-zones" | "sync" | "timeline" | "aspect";
  message: string;
  autoFixable: boolean;
}

export interface QCReport {
  ready: boolean;
  issues: QCIssue[];
  checkedAt: string;
}

function charWidthEstimate(size: number): number {
  return size * 0.56;
}

export async function runQualityCheck(project: Project, renderedFilePath?: string): Promise<QCReport> {
  const issues: QCIssue[] = [];
  const preset = getExportPreset(project.exportPresetId);

  // Empty timeline
  if (project.roughCut) {
    const kept = project.roughCut.rawDurationSec > 0 ? project.roughCut.cutDurationSec : 0;
    if (kept <= 0.5) {
      issues.push({ id: "empty-timeline", severity: "error", category: "timeline", message: "The rough cut removes almost everything — the exported video would be empty or near-empty.", autoFixable: false });
    }
  }

  // Missing assets referenced by graphics
  for (const g of project.graphics) {
    const hint = (g.content?.assetHint as string) || (g.content?.imagePath as string);
    if (hint && hint !== "logo" && !project.assets.some((a) => a.name.toLowerCase().includes(String(hint).toLowerCase()))) {
      issues.push({ id: `missing-asset-${g.id}`, severity: "warning", category: "graphics", message: `Graphic "${g.narrationRef.slice(0, 40)}..." references "${hint}", which isn't in the asset library.`, autoFixable: false });
    }
    if (g.status === "error") {
      issues.push({ id: `broken-graphic-${g.id}`, severity: "error", category: "graphics", message: `Graphic "${g.narrationRef.slice(0, 40)}..." failed to render.`, autoFixable: true });
    }
  }
  for (const m of project.music) {
    if (!project.sources.some((s) => s.id === m.sourceFileId)) {
      issues.push({ id: `missing-music-${m.id}`, severity: "error", category: "audio", message: "A music track references an audio file that's no longer in the project.", autoFixable: false });
    }
  }

  // Caption safe-zone overflow
  if (project.captions.enabled) {
    const capPreset = getCaptionPreset(project.captions.presetId);
    const safeWidth = preset.width * (1 - (2 * capPreset.safeMarginPct) / 100);
    for (const cue of project.captions.cues) {
      const lineText = cue.words.map((w) => w.word).join(" ");
      const estWidth = lineText.length * charWidthEstimate(capPreset.size);
      if (estWidth > safeWidth) {
        issues.push({ id: `caption-overflow-${cue.id}`, severity: "warning", category: "captions", message: `Caption "${lineText.slice(0, 30)}..." may exceed the safe zone at this font size.`, autoFixable: true });
      }
    }
  }

  // Graphics vs. speaker / safe-zone overlap heuristic
  for (const g of project.graphics) {
    if ((g.position === "full" || g.position === "center") && !["watermark", "lower-third"].includes(g.type)) {
      issues.push({ id: `face-overlap-${g.id}`, severity: "warning", category: "safe-zones", message: `Graphic "${g.narrationRef.slice(0, 40)}..." is centered full-frame and may cover the speaker's face — consider top/bottom placement.`, autoFixable: true });
    }
  }

  // Aspect ratio sanity vs. format preset
  const canvas = canvasSizeForPosition("full");
  if (project.formatPreset !== "custom") {
    const expectedPortrait = project.formatPreset !== "long-form-youtube";
    const isPortrait = preset.height > preset.width;
    if (expectedPortrait !== isPortrait) {
      issues.push({ id: "aspect-mismatch", severity: "warning", category: "aspect", message: `Export preset "${preset.name}" (${preset.aspect}) doesn't match the "${project.formatPreset}" format's usual orientation.`, autoFixable: true });
    }
  }
  void canvas;

  // Rendered-file checks (only if we have an export to inspect)
  if (renderedFilePath) {
    try {
      const [videoStats, audio] = await Promise.all([
        detectBlackFrames(renderedFilePath).catch(() => []),
        audioStats(renderedFilePath).catch(() => ({ maxVolumeDb: 0, meanVolumeDb: -20 })),
      ]);
      for (const block of videoStats) {
        issues.push({ id: `black-frame-${block.start}`, severity: "warning", category: "video", message: `Black frames detected from ${block.start.toFixed(1)}s to ${block.end.toFixed(1)}s.`, autoFixable: false });
      }
      if (audio.maxVolumeDb > -0.3) {
        issues.push({ id: "audio-clipping", severity: "error", category: "audio", message: "Audio peaks are clipping (near 0 dB). Lower the mix and re-export.", autoFixable: true });
      }
      if (audio.meanVolumeDb < -40) {
        issues.push({ id: "audio-too-quiet", severity: "warning", category: "audio", message: "Overall audio level is very low.", autoFixable: true });
      }

      const probe = await probeMedia(renderedFilePath).catch(() => null);
      const voiceProbe = project.sources.find((s) => s.kind === "video")?.probe;
      if (probe && voiceProbe && Math.abs(probe.durationSec - (project.roughCut?.cutDurationSec ?? probe.durationSec)) > 1.5) {
        issues.push({ id: "sync-drift", severity: "warning", category: "sync", message: "The exported duration drifts noticeably from the expected rough-cut duration — check audio/video sync.", autoFixable: false });
      }
    } catch {
      // rendered file checks are best-effort; skip silently if ffmpeg is unavailable
    }
  }

  return {
    ready: !issues.some((i) => i.severity === "error"),
    issues,
    checkedAt: new Date().toISOString(),
  };
}

export function describeRenderedPath(project: Project, relativePath: string): string {
  return path.join(project.rootPath, relativePath);
}
