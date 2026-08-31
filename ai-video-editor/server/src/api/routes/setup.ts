import { Router } from "express";
import { detectDependencies, isReadyForCoreWorkflow } from "../../setup/detect.js";

export const setupRouter = Router();

setupRouter.get("/setup", async (_req, res) => {
  const checks = await detectDependencies();
  res.json({ checks, ready: isReadyForCoreWorkflow(checks) });
});
