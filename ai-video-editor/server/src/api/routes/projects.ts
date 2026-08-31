import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { v4 as uuid } from "uuid";
import { createProject, deleteProject, listProjects, loadProject, saveProject } from "../../project/store.js";
import { probeMedia, generateThumbnail } from "../../media/ffmpeg.js";
import { addAsset } from "../../assets/library.js";
import { friendlyError } from "../errors.js";
import type { SourceFile } from "../../types.js";

export const projectsRouter = Router();
const upload = multer({ dest: "/tmp/aive-uploads" });

projectsRouter.get("/projects", async (_req, res) => {
  res.json(await listProjects());
});

projectsRouter.post("/projects", async (req, res) => {
  const { name, formatPreset } = req.body ?? {};
  if (!name || typeof name !== "string") {
    return res.status(400).json({ error: "Project name is required." });
  }
  const project = await createProject(name, formatPreset);
  res.status(201).json(project);
});

projectsRouter.get("/projects/:id", async (req, res) => {
  try {
    res.json(await loadProject(req.params.id));
  } catch {
    res.status(404).json({ error: "Project not found." });
  }
});

projectsRouter.delete("/projects/:id", async (req, res) => {
  await deleteProject(req.params.id);
  res.status(204).end();
});

projectsRouter.patch("/projects/:id/settings", async (req, res) => {
  const project = await loadProject(req.params.id);
  const { ai, stylePresetId, captionPresetId, exportPresetId } = req.body ?? {};
  if (ai) project.ai = { ...project.ai, ...ai };
  if (stylePresetId) project.stylePresetId = stylePresetId;
  if (captionPresetId) project.captions.presetId = captionPresetId;
  if (exportPresetId) project.exportPresetId = exportPresetId;
  res.json(await saveProject(project));
});

// --- Intake (spec section 4) -------------------------------------------

const KIND_DIR: Record<string, string> = {
  video: "footage/raw",
  audio: "audio/voice",
  music: "audio/music",
  image: "graphics/assets",
  logo: "graphics/assets",
  png: "graphics/assets",
  svg: "graphics/assets",
  font: "presets",
};

projectsRouter.post("/projects/:id/import", upload.single("file"), async (req, res) => {
  const project = await loadProject(req.params.id);
  const file = req.file;
  const kind = String(req.body?.kind ?? "video");
  if (!file) return res.status(400).json({ error: "No file uploaded." });

  try {
    const destDir = path.join(project.rootPath, KIND_DIR[kind] ?? "graphics/assets");
    await fsp.mkdir(destDir, { recursive: true });
    const ext = path.extname(file.originalname) || "";
    const destName = `${uuid()}${ext}`;
    const destPath = path.join(destDir, destName);
    await fsp.rename(file.path, destPath).catch(async () => {
      await fsp.copyFile(file.path, destPath);
      await fsp.unlink(file.path).catch(() => {});
    });

    if (kind === "video" || kind === "audio" || kind === "music") {
      const relativePath = path.relative(project.rootPath, destPath);
      const entry: SourceFile = {
        id: uuid(),
        kind: kind as SourceFile["kind"],
        originalName: file.originalname,
        relativePath,
        importedAt: new Date().toISOString(),
      };
      try {
        entry.probe = await probeMedia(destPath);
      } catch (err) {
        // ffmpeg missing — keep the import, just without probed metadata
      }
      if (kind === "video") {
        try {
          const thumbDir = path.join(project.rootPath, "footage", "processed");
          await fsp.mkdir(thumbDir, { recursive: true });
          await generateThumbnail(destPath, path.join(thumbDir, `${entry.id}.png`));
        } catch {
          /* thumbnail is best-effort */
        }
      }
      project.sources.push(entry);
      if (kind === "music") addAsset(project, relativePath, file.originalname, ["music"]);
    } else {
      addAsset(project, path.relative(project.rootPath, destPath), file.originalname, [kind]);
    }

    await saveProject(project);
    res.status(201).json(project);
  } catch (err) {
    const friendly = friendlyError(err);
    res.status(500).json(friendly);
  }
});

// --- Media streaming (for the player / previews) ------------------------

function streamFile(req: any, res: any, filePath: string, contentType: string) {
  fs.stat(filePath, (err, stat) => {
    if (err) return res.status(404).end();
    const range = req.headers.range;
    if (!range) {
      res.writeHead(200, { "Content-Type": contentType, "Content-Length": stat.size });
      fs.createReadStream(filePath).pipe(res);
      return;
    }
    const [startStr, endStr] = range.replace(/bytes=/, "").split("-");
    const start = parseInt(startStr, 10);
    const end = endStr ? parseInt(endStr, 10) : stat.size - 1;
    res.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${stat.size}`,
      "Accept-Ranges": "bytes",
      "Content-Length": end - start + 1,
      "Content-Type": contentType,
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
  });
}

projectsRouter.get("/projects/:id/media/source/:sourceId", async (req, res) => {
  const project = await loadProject(req.params.id).catch(() => null);
  const source = project?.sources.find((s) => s.id === req.params.sourceId);
  if (!project || !source) return res.status(404).end();
  streamFile(req, res, path.join(project.rootPath, source.relativePath), "video/mp4");
});

projectsRouter.get("/projects/:id/media/thumbnail/:sourceId", async (req, res) => {
  const project = await loadProject(req.params.id).catch(() => null);
  if (!project) return res.status(404).end();
  const thumbPath = path.join(project.rootPath, "footage", "processed", `${req.params.sourceId}.png`);
  if (!fs.existsSync(thumbPath)) return res.status(404).end();
  res.setHeader("Content-Type", "image/png");
  fs.createReadStream(thumbPath).pipe(res);
});

projectsRouter.get("/projects/:id/media/export/:jobId", async (req, res) => {
  const project = await loadProject(req.params.id).catch(() => null);
  const job = project?.exportJobs.find((j) => j.id === req.params.jobId);
  if (!project || !job?.outputPath) return res.status(404).end();
  streamFile(req, res, path.join(project.rootPath, job.outputPath), "video/mp4");
});

// --- Version history ------------------------------------------------

projectsRouter.get("/projects/:id/history", async (req, res) => {
  const project = await loadProject(req.params.id);
  res.json(project.history);
});

projectsRouter.post("/projects/:id/history/:version/restore", async (req, res) => {
  const project = await loadProject(req.params.id);
  const { restoreVersion } = await import("../../project/store.js");
  const restored = await restoreVersion(project, Number(req.params.version));
  res.json(restored);
});
