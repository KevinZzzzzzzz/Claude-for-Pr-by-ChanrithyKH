// Orchestrates the full render pipeline (spec section 19): cut -> overlay
// graphics + burn captions -> mix audio -> final encode at the chosen
// preset. Multiple small ffmpeg passes rather than one giant filtergraph —
// easier to reason about, cache, and debug, and each stage's intermediate
// file is disposable (never touches footage/raw).
import fs from "node:fs/promises";
import path from "node:path";
import { renderKeepSegments, runFfmpeg, probeMedia } from "../media/ffmpeg.js";
import { renderComposite } from "./compositor.js";
import { mixAudio } from "../music/mixer.js";
import { buildAssSubtitle } from "../captions/ass.js";
import { getCaptionPreset } from "../captions/presets.js";
import { getExportPreset } from "./presets.js";
import { keepSegments as computeKeepSegments } from "../editing/roughcut.js";
import type { Project } from "../types.js";

export interface ExportProgress {
  stage: string;
  pct: number;
}

export async function runExport(
  project: Project,
  presetId: string,
  onProgress?: (p: ExportProgress) => void
): Promise<{ outputPath: string; durationSec: number }> {
  const preset = getExportPreset(presetId);
  const source = project.sources.find((s) => s.kind === "video");
  if (!source) throw new Error("No video source to export.");
  const inputPath = path.join(project.rootPath, source.relativePath);

  const workDir = path.join(project.rootPath, "edits", "final");
  await fs.mkdir(workDir, { recursive: true });

  onProgress?.({ stage: "Cutting rough cut", pct: 5 });
  const segments = project.roughCut ? computeKeepSegments(project.roughCut) : [{ start: 0, end: source.probe?.durationSec ?? 0 }];
  const baseVideoPath = path.join(workDir, "base.mp4");
  await renderKeepSegments(inputPath, segments, baseVideoPath);

  const baseProbe = await probeMedia(baseVideoPath);

  onProgress?.({ stage: "Preparing captions", pct: 30 });
  let assPath: string | undefined;
  if (project.captions.enabled && project.captions.cues.length > 0) {
    const capPreset = getCaptionPreset(project.captions.presetId);
    const ass = buildAssSubtitle(project.captions.cues, capPreset, preset.width, preset.height);
    assPath = path.join(workDir, "captions.ass");
    await fs.writeFile(assPath, ass, "utf-8");
  }

  onProgress?.({ stage: "Compositing graphics + captions", pct: 45 });
  const compositePath = path.join(workDir, "composite.mp4");
  await renderComposite({
    baseVideoPath,
    projectRoot: project.rootPath,
    graphics: project.graphics,
    assPath,
    preset,
    outputPath: compositePath,
  });

  onProgress?.({ stage: "Mixing audio", pct: 70 });
  const voiceWav = path.join(workDir, "voice.wav");
  await runFfmpeg(["-y", "-i", baseVideoPath, "-vn", "-ac", "2", voiceWav]);

  const musicInputs = project.music
    .map((m) => {
      const src = project.sources.find((s) => s.id === m.sourceFileId);
      return src ? { track: m, filePath: path.join(project.rootPath, src.relativePath) } : null;
    })
    .filter((x): x is { track: (typeof project.music)[number]; filePath: string } => Boolean(x));

  const mixedWav = path.join(workDir, "mixed.wav");
  const finalAudioPath = await mixAudio(voiceWav, musicInputs, baseProbe.durationSec, mixedWav);

  onProgress?.({ stage: "Final encode", pct: 88 });
  const outputsDir = path.join(project.rootPath, "outputs");
  await fs.mkdir(outputsDir, { recursive: true });
  const outputPath = path.join(outputsDir, `final-${preset.id}.mp4`);

  const codec = preset.codec === "h265" ? "libx265" : "libx264";
  await runFfmpeg([
    "-y",
    "-i",
    compositePath,
    "-i",
    finalAudioPath,
    "-map",
    "0:v",
    "-map",
    "1:a",
    "-c:v",
    codec,
    "-b:v",
    `${preset.videoBitrateK}k`,
    "-c:a",
    "aac",
    "-b:a",
    `${preset.audioBitrateK}k`,
    "-shortest",
    outputPath,
  ]);

  onProgress?.({ stage: "Done", pct: 100 });
  return { outputPath: path.relative(project.rootPath, outputPath), durationSec: baseProbe.durationSec };
}

export async function copyToDownloadFolder(project: Project, outputRelativePath: string, downloadDir: string): Promise<string> {
  await fs.mkdir(downloadDir, { recursive: true });
  const src = path.join(project.rootPath, outputRelativePath);
  const dest = path.join(downloadDir, `${project.name.replace(/[^a-z0-9-_ ]/gi, "_")}.mp4`);
  await fs.copyFile(src, dest);
  return dest;
}
