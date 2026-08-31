import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

// All projects live under DATA_DIR. Each project is its own self-contained,
// non-destructive directory tree (see project/store.ts).
export const DATA_DIR = process.env.AIVE_DATA_DIR || path.resolve(here, "..", "data", "projects");

export const PORT = Number(process.env.PORT || 5175);

export const PROJECT_SUBDIRS = [
  "footage/raw",
  "footage/processed",
  "audio/voice",
  "audio/music",
  "transcripts",
  "edits/rough-cut",
  "edits/final",
  "edits/history",
  "graphics/generated",
  "graphics/assets",
  "graphics/previews",
  "captions",
  "presets",
  "workflows",
  "renders",
  "outputs",
] as const;
