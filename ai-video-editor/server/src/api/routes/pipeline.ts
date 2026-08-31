import { Router } from "express";
import { loadProject, snapshot } from "../../project/store.js";
import {
  lockRoughCutStage,
  runFullAutomation,
  runQCStage,
  runStageByName,
  startExportJob,
} from "../pipeline.js";
import * as timeline from "../../editing/timeline.js";
import { friendlyError } from "../errors.js";
import type { WorkflowStage } from "../../types.js";

export const pipelineRouter = Router();

function handleErr(res: any, err: unknown) {
  res.status(500).json(friendlyError(err));
}

pipelineRouter.post("/projects/:id/stages/:stage/run", async (req, res) => {
  try {
    let project = await loadProject(req.params.id);
    project = await runStageByName(project, req.params.stage as WorkflowStage);
    res.json(project);
  } catch (err) {
    handleErr(res, err);
  }
});

pipelineRouter.post("/projects/:id/run-all", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const result = await runFullAutomation(project, req.body?.presetId);
    res.json(result);
  } catch (err) {
    handleErr(res, err);
  }
});

// --- Rough cut editing ----------------------------------------------

pipelineRouter.post("/projects/:id/rough-cut/lock", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    res.json(await lockRoughCutStage(project));
  } catch (err) {
    handleErr(res, err);
  }
});

pipelineRouter.post("/projects/:id/rough-cut/ops", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    if (!project.roughCut) return res.status(400).json({ message: "No rough cut yet." });
    const { op, cutId, start, end, deltaStart, deltaEnd, seconds, deltaSeconds, locked } = req.body ?? {};

    switch (op) {
      case "restore":
        timeline.restoreSection(project.roughCut, cutId);
        break;
      case "remove":
        timeline.removeSection(project.roughCut, start, end);
        break;
      case "extend":
        timeline.extendCut(project.roughCut, cutId, deltaStart ?? 0, deltaEnd ?? 0);
        break;
      case "shorten":
        timeline.shortenCut(project.roughCut, cutId, seconds ?? 0);
        break;
      case "move":
        timeline.moveCut(project.roughCut, cutId, deltaSeconds ?? 0);
        break;
      case "lock":
        timeline.setLocked(project.roughCut, cutId, locked ?? true);
        break;
      default:
        return res.status(400).json({ message: `Unknown op "${op}"` });
    }
    res.json(await snapshot(project, `Rough cut: ${op}`, "rough-cut"));
  } catch (err) {
    handleErr(res, err);
  }
});

// --- Captions ---------------------------------------------------------

pipelineRouter.patch("/projects/:id/captions", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const { enabled, presetId } = req.body ?? {};
    if (enabled !== undefined) project.captions.enabled = enabled;
    if (presetId) project.captions.presetId = presetId;
    res.json(await snapshot(project, "Captions updated", "captions"));
  } catch (err) {
    handleErr(res, err);
  }
});

// --- Music --------------------------------------------------------

pipelineRouter.post("/projects/:id/music", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const { sourceFileId } = req.body ?? {};
    const source = project.sources.find((s) => s.id === sourceFileId);
    if (!source) return res.status(400).json({ message: "That music file isn't in this project yet." });
    project.music.push({
      id: source.id,
      sourceFileId: source.id,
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
    res.json(await snapshot(project, "Music added", "music"));
  } catch (err) {
    handleErr(res, err);
  }
});

pipelineRouter.patch("/projects/:id/music/:musicId", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const track = project.music.find((m) => m.id === req.params.musicId);
    if (!track) return res.status(404).json({ message: "Music track not found." });
    Object.assign(track, req.body ?? {});
    res.json(await snapshot(project, "Music updated", "music"));
  } catch (err) {
    handleErr(res, err);
  }
});

pipelineRouter.delete("/projects/:id/music/:musicId", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    project.music = project.music.filter((m) => m.id !== req.params.musicId);
    res.json(await snapshot(project, "Music removed", "music"));
  } catch (err) {
    handleErr(res, err);
  }
});

// --- Export + QC --------------------------------------------------

pipelineRouter.post("/projects/:id/export", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const { jobId } = await startExportJob(project, req.body?.presetId ?? project.exportPresetId);
    res.status(202).json({ jobId });
  } catch (err) {
    handleErr(res, err);
  }
});

pipelineRouter.get("/projects/:id/export/:jobId", async (req, res) => {
  const project = await loadProject(req.params.id);
  const job = project.exportJobs.find((j) => j.id === req.params.jobId);
  if (!job) return res.status(404).json({ message: "Export job not found." });
  res.json(job);
});

pipelineRouter.post("/projects/:id/qc", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    res.json(await runQCStage(project));
  } catch (err) {
    handleErr(res, err);
  }
});
