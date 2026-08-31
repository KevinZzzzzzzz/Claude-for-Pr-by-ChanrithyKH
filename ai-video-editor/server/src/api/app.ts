import express from "express";
import cors from "cors";
import { setupRouter } from "./routes/setup.js";
import { presetsRouter } from "./routes/presets.js";
import { projectsRouter } from "./routes/projects.js";
import { pipelineRouter } from "./routes/pipeline.js";
import { graphicsRouter } from "./routes/graphics.js";
import { commandRouter } from "./routes/command.js";

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "5mb" }));

  app.use("/api", setupRouter);
  app.use("/api", presetsRouter);
  app.use("/api", projectsRouter);
  app.use("/api", pipelineRouter);
  app.use("/api", graphicsRouter);
  app.use("/api", commandRouter);

  app.get("/api/health", (_req, res) => res.json({ ok: true }));

  return app;
}
