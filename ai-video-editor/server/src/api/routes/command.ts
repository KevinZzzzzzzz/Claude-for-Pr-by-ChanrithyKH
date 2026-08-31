import { Router } from "express";
import { loadProject, snapshot } from "../../project/store.js";
import { resolveAICapabilities } from "../../ai/registry.js";
import { applyCommandActions } from "../../ai/commandBar.js";
import { renderGraphicClip } from "../../graphics/renderer.js";
import { runFullAutomation, runStageByName, startExportJob } from "../pipeline.js";
import { friendlyError } from "../errors.js";
import type { CommandContext } from "../../ai/types.js";

export const commandRouter = Router();

commandRouter.post("/projects/:id/command", async (req, res) => {
  try {
    let project = await loadProject(req.params.id);
    const { instruction, selectedCutId, selectedGraphicId } = req.body ?? {};
    if (!instruction) return res.status(400).json({ message: "Type an instruction for the AI to act on." });

    const capabilities = resolveAICapabilities(project.ai);
    const ctx: CommandContext = {
      instruction,
      formatPreset: project.formatPreset,
      selectedCutId,
      selectedGraphicId,
      graphicsCount: project.graphics.length,
      musicAssetNames: project.assets.filter((a) => a.kind === "music").map((a) => a.name),
    };
    const actions = await capabilities.parseCommand(ctx);
    const { applied, triggers, needsRegenerate } = applyCommandActions(project, actions);

    for (const id of needsRegenerate) {
      const graphic = project.graphics.find((g) => g.id === id);
      if (!graphic) continue;
      try {
        const { renderPath } = await renderGraphicClip(graphic, project.rootPath, project.ai.quality);
        graphic.renderPath = renderPath;
        graphic.status = "generated";
      } catch {
        graphic.status = "error";
      }
    }

    project = await snapshot(project, `AI command: "${instruction.slice(0, 40)}"`, "graphics");

    for (const trigger of triggers) {
      if (trigger.kind === "stage") project = await runStageByName(project, trigger.stage);
      else if (trigger.kind === "run_all") project = await runFullAutomation(project);
      else if (trigger.kind === "export") await startExportJob(project, trigger.presetId ?? project.exportPresetId);
    }

    res.json({ project, applied, actions });
  } catch (err) {
    res.status(500).json(friendlyError(err));
  }
});
