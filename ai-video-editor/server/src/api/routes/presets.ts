import { Router } from "express";
import { STYLE_PRESETS } from "../../graphics/styles.js";
import { CAPTION_PRESETS } from "../../captions/presets.js";
import { EXPORT_PRESETS, FORMAT_PRESETS } from "../../export/presets.js";

export const presetsRouter = Router();

presetsRouter.get("/presets", (_req, res) => {
  res.json({
    stylePresets: STYLE_PRESETS,
    captionPresets: CAPTION_PRESETS,
    exportPresets: EXPORT_PRESETS,
    formatPresets: FORMAT_PRESETS,
  });
});
