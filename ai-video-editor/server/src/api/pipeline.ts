// Orchestration layer: each function runs one workflow stage against a
// Project and persists the result. Shared by the explicit per-stage routes
// and by the AI command bar (so "run the rough cut" via chat does exactly
// what the "Rough Cut" button does).
import path from "node:path";
import fs from "node:fs/promises";
import { v4 as uuid } from "uuid";
import type { Project, WorkflowStage } from "../types.js";
import { setStage, saveProject, snapshot } from "../project/store.js";
import { transcribeWithBestAvailable } from "../transcription/index.js";
import { extractAudio } from "../media/ffmpeg.js";
import { buildRoughCut, keepSegments } from "../editing/roughcut.js";
import { resolveAICapabilities } from "../ai/registry.js";
import { planProjectGraphics } from "../ai/graphicsPlanner.js";
import { remapGraphicsToFinalTimeline } from "../ai/remapGraphics.js";
import { renderPendingGraphics } from "../graphics/renderer.js";
import { generateCaptionCues } from "../captions/generator.js";
import { getCaptionPreset } from "../captions/presets.js";
import { runExport } from "../export/exporter.js";
import { runQualityCheck, type QCReport } from "../qc/checks.js";

export async function runTranscriptionStage(project: Project): Promise<Project> {
  const source = project.sources.find((s) => s.kind === "video" || s.kind === "audio");
  if (!source) throw new Error("Import footage before transcribing.");
  setStage(project, "transcription", { status: "running", progressPct: 10 });
  await saveProject(project);

  const audioPath = path.join(project.rootPath, "audio", "voice", `${source.id}.wav`);
  await fs.mkdir(path.dirname(audioPath), { recursive: true });
  await extractAudio(path.join(project.rootPath, source.relativePath), audioPath);

  const transcript = await transcribeWithBestAvailable(audioPath, source.id);
  project.transcripts = [transcript, ...project.transcripts.filter((t) => t.sourceFileId !== source.id)];

  setStage(project, "transcription", { status: "done", progressPct: 100, message: `${transcript.words.length} words (${transcript.engine})` });
  return snapshot(project, "Transcription complete", "transcription");
}

export async function runRoughCutStage(project: Project): Promise<Project> {
  const transcript = project.transcripts[0];
  const source = project.sources.find((s) => s.id === transcript?.sourceFileId);
  if (!transcript || !source) throw new Error("Transcribe the footage before running the rough cut.");
  setStage(project, "rough-cut", { status: "running", progressPct: 20 });
  await saveProject(project);

  const audioPath = path.join(project.rootPath, "audio", "voice", `${source.id}.wav`);
  const rawDuration = source.probe?.durationSec ?? transcript.words.at(-1)?.end ?? 0;
  project.roughCut = await buildRoughCut(transcript, audioPath, rawDuration);

  setStage(project, "rough-cut", {
    status: "done",
    progressPct: 100,
    message: `${rawDuration.toFixed(1)}s -> ${project.roughCut.cutDurationSec.toFixed(1)}s`,
  });
  return snapshot(project, "Rough cut generated", "rough-cut");
}

export async function lockRoughCutStage(project: Project): Promise<Project> {
  if (!project.roughCut) throw new Error("No rough cut to lock.");
  project.roughCut.lockedAt = new Date().toISOString();
  return snapshot(project, "Rough cut locked", "rough-cut");
}

export async function runGraphicsStage(project: Project): Promise<Project> {
  const transcript = project.transcripts[0];
  if (!transcript) throw new Error("Transcribe the footage before generating graphics.");
  if (!project.roughCut) throw new Error("Run the rough cut before generating graphics.");
  setStage(project, "graphics", { status: "running", progressPct: 15 });
  await saveProject(project);

  const capabilities = resolveAICapabilities(project.ai);
  let planned = await planProjectGraphics(
    capabilities,
    transcript,
    project.stylePresetId,
    project.formatPreset,
    project.assets,
    project.ai.quality,
    project.graphics
  );
  planned = remapGraphicsToFinalTimeline(planned, keepSegments(project.roughCut));
  project.graphics = planned;

  setStage(project, "graphics", { status: "running", progressPct: 50, message: `Rendering ${planned.filter((g) => g.status !== "generated").length} graphics` });
  await saveProject(project);

  await renderPendingGraphics(project.graphics, project.rootPath, project.ai.quality, (done, total) => {
    setStage(project, "graphics", { status: "running", progressPct: 50 + Math.round((done / Math.max(total, 1)) * 45) });
  });

  setStage(project, "graphics", { status: "done", progressPct: 100, message: `${project.graphics.length} graphics` });
  return snapshot(project, "Graphics generated", "graphics");
}

export async function renderGraphicsNow(project: Project): Promise<Project> {
  await renderPendingGraphics(project.graphics, project.rootPath, project.ai.quality);
  return saveProject(project);
}

export async function runCaptionsStage(project: Project): Promise<Project> {
  const transcript = project.transcripts[0];
  if (!transcript) throw new Error("Transcribe the footage before generating captions.");
  if (!project.roughCut) throw new Error("Run the rough cut before generating captions.");
  setStage(project, "captions", { status: "running", progressPct: 40 });
  await saveProject(project);

  const preset = getCaptionPreset(project.captions.presetId);
  const cues = generateCaptionCues(transcript.words, keepSegments(project.roughCut), preset);
  project.captions.cues = cues;
  project.captions.enabled = true;

  setStage(project, "captions", { status: "done", progressPct: 100, message: `${cues.length} caption cues` });
  return snapshot(project, "Captions generated", "captions");
}

export async function runMusicVolumeUpdate(project: Project): Promise<Project> {
  setStage(project, "music", { status: "done", progressPct: 100, message: `${project.music.length} track(s)` });
  return snapshot(project, "Music updated", "music");
}

interface ExportJobRegistryEntry {
  onUpdate?: (pct: number, stage: string) => void;
}
const exportRegistry = new Map<string, ExportJobRegistryEntry>();

export async function startExportJob(project: Project, presetId: string): Promise<{ jobId: string }> {
  const jobId = uuid();
  project.exportJobs.push({ id: jobId, presetId, status: "queued", progressPct: 0, startedAt: new Date().toISOString() });
  setStage(project, "export", { status: "running", progressPct: 0 });
  await saveProject(project);

  // fire-and-forget background render
  (async () => {
    try {
      const job = project.exportJobs.find((j) => j.id === jobId)!;
      job.status = "running";
      const result = await runExport(project, presetId, (p) => {
        job.progressPct = p.pct;
        setStage(project, "export", { status: "running", progressPct: p.pct, message: p.stage });
      });
      job.status = "done";
      job.progressPct = 100;
      job.outputPath = result.outputPath;
      job.finishedAt = new Date().toISOString();
      setStage(project, "export", { status: "done", progressPct: 100, message: "Export complete" });
      await snapshot(project, `Exported (${presetId})`, "export");
    } catch (err: any) {
      const job = project.exportJobs.find((j) => j.id === jobId)!;
      job.status = "error";
      job.error = err?.message ?? String(err);
      setStage(project, "export", { status: "error", progressPct: job.progressPct, message: job.error });
      await saveProject(project);
    }
  })();

  return { jobId };
}

export async function runQCStage(project: Project): Promise<QCReport> {
  const lastDoneExport = [...project.exportJobs].reverse().find((j) => j.status === "done");
  const renderedPath = lastDoneExport?.outputPath ? path.join(project.rootPath, lastDoneExport.outputPath) : undefined;
  const report = await runQualityCheck(project, renderedPath);
  setStage(project, "qc", { status: report.ready ? "done" : "error", progressPct: 100, message: `${report.issues.length} issue(s)` });
  await saveProject(project);
  return report;
}

const STAGE_RUNNERS: Partial<Record<WorkflowStage, (p: Project) => Promise<Project>>> = {
  transcription: runTranscriptionStage,
  "rough-cut": runRoughCutStage,
  graphics: runGraphicsStage,
  captions: runCaptionsStage,
};

export async function runStageByName(project: Project, stage: WorkflowStage): Promise<Project> {
  const runner = STAGE_RUNNERS[stage];
  if (!runner) throw new Error(`Stage "${stage}" can't be run directly from here.`);
  return runner(project);
}

export async function runFullAutomation(project: Project, presetId?: string): Promise<Project> {
  project = await runTranscriptionStage(project);
  project = await runRoughCutStage(project);
  project = await lockRoughCutStage(project);
  project = await runGraphicsStage(project);
  project = await runCaptionsStage(project);
  await runQCStage(project);
  await startExportJob(project, presetId ?? project.exportPresetId);
  return project;
}
