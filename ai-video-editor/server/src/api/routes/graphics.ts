import { Router } from "express";
import path from "node:path";
import fs from "node:fs";
import { loadProject, snapshot } from "../../project/store.js";
import { renderGraphicsNow } from "../pipeline.js";
import { resolveAICapabilities } from "../../ai/registry.js";
import { renderGraphicClip } from "../../graphics/renderer.js";
import { friendlyError } from "../errors.js";

export const graphicsRouter = Router();

function handleErr(res: any, err: unknown) {
  res.status(500).json(friendlyError(err));
}

graphicsRouter.get("/projects/:id/graphics/:graphicId/preview", async (req, res) => {
  const project = await loadProject(req.params.id).catch(() => null);
  const graphic = project?.graphics.find((g) => g.id === req.params.graphicId);
  if (!project || !graphic?.renderPath) return res.status(404).end();
  const filePath = path.join(project.rootPath, graphic.renderPath);
  if (!fs.existsSync(filePath)) return res.status(404).end();
  res.setHeader("Content-Type", "video/quicktime");
  fs.createReadStream(filePath).pipe(res);
});

graphicsRouter.patch("/projects/:id/graphics/:graphicId", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const graphic = project.graphics.find((g) => g.id === req.params.graphicId);
    if (!graphic) return res.status(404).json({ message: "Graphic not found." });
    if (graphic.locked && req.body?.locked !== false) {
      return res.status(400).json({ message: "This graphic is locked. Unlock it before editing." });
    }
    const { position, animation, type, style, content, locked } = req.body ?? {};
    if (position) graphic.position = position;
    if (animation) graphic.animation = animation;
    if (type) graphic.type = type;
    if (style) graphic.style = style;
    if (content) graphic.content = { ...graphic.content, ...content };
    if (locked !== undefined) graphic.locked = locked;
    if (position || animation || type || style || content) graphic.status = "planned";
    res.json(await snapshot(project, "Graphic edited", "graphics"));
  } catch (err) {
    handleErr(res, err);
  }
});

graphicsRouter.delete("/projects/:id/graphics/:graphicId", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    project.graphics = project.graphics.filter((g) => g.id !== req.params.graphicId);
    res.json(await snapshot(project, "Graphic deleted", "graphics"));
  } catch (err) {
    handleErr(res, err);
  }
});

graphicsRouter.post("/projects/:id/graphics/:graphicId/duplicate", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const graphic = project.graphics.find((g) => g.id === req.params.graphicId);
    if (!graphic) return res.status(404).json({ message: "Graphic not found." });
    const { v4: uuid } = await import("uuid");
    const copy = { ...graphic, id: uuid(), locked: false, status: "planned" as const, renderPath: undefined };
    project.graphics.push(copy);
    res.json(await snapshot(project, "Graphic duplicated", "graphics"));
  } catch (err) {
    handleErr(res, err);
  }
});

graphicsRouter.post("/projects/:id/graphics/:graphicId/refine", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    const graphic = project.graphics.find((g) => g.id === req.params.graphicId);
    if (!graphic) return res.status(404).json({ message: "Graphic not found." });
    const { instruction } = req.body ?? {};
    if (!instruction) return res.status(400).json({ message: "Provide an instruction, e.g. 'move it to the bottom'." });

    const capabilities = resolveAICapabilities(project.ai);
    const patch = await capabilities.refineGraphic(graphic, instruction);
    if (patch.position) graphic.position = patch.position;
    if (patch.animation) graphic.animation = patch.animation;
    if (patch.type) graphic.type = patch.type;
    if (patch.style) graphic.style = patch.style;
    if (patch.content) {
      const merged = { ...graphic.content, ...patch.content };
      if (typeof merged.sizeDeltaPct === "number") {
        const current = typeof merged.sizePct === "number" ? (merged.sizePct as number) : 100;
        merged.sizePct = Math.max(30, Math.min(200, current + (merged.sizeDeltaPct as number)));
        delete merged.sizeDeltaPct;
      }
      graphic.content = merged;
    }
    graphic.status = "planned";
    const { renderPath } = await renderGraphicClip(graphic, project.rootPath, project.ai.quality);
    graphic.renderPath = renderPath;
    graphic.status = "generated";

    res.json(await snapshot(project, "Graphic refined via AI", "graphics"));
  } catch (err) {
    handleErr(res, err);
  }
});

graphicsRouter.post("/projects/:id/graphics/render", async (req, res) => {
  try {
    const project = await loadProject(req.params.id);
    res.json(await renderGraphicsNow(project));
  } catch (err) {
    handleErr(res, err);
  }
});
