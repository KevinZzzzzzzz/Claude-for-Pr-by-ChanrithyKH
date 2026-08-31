import fs from "node:fs/promises";
import path from "node:path";
import { v4 as uuid } from "uuid";
import { DATA_DIR, PROJECT_SUBDIRS } from "../config.js";
import type { Project, VersionSnapshot, WorkflowStage } from "../types.js";
import { FORMAT_PRESETS } from "../export/presets.js";

const STAGES: WorkflowStage[] = [
  "intake",
  "transcription",
  "rough-cut",
  "graphics",
  "captions",
  "music",
  "qc",
  "export",
];

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "") || "project"
  );
}

export async function listProjects(): Promise<Project[]> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const entries = await fs.readdir(DATA_DIR, { withFileTypes: true }).catch(() => []);
  const projects: Project[] = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const p = await loadProject(e.name).catch(() => null);
    if (p) projects.push(p);
  }
  projects.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  return projects;
}

export async function loadProject(id: string): Promise<Project> {
  const file = path.join(DATA_DIR, id, "project.json");
  const raw = await fs.readFile(file, "utf-8");
  return JSON.parse(raw) as Project;
}

export async function saveProject(project: Project): Promise<Project> {
  project.updatedAt = new Date().toISOString();
  const file = path.join(project.rootPath, "project.json");
  await fs.writeFile(file, JSON.stringify(project, null, 2), "utf-8");
  return project;
}

export async function createProject(name: string, formatPreset: keyof typeof FORMAT_PRESETS = "short-form-explainer"): Promise<Project> {
  const id = `${slugify(name)}-${uuid().slice(0, 8)}`;
  const rootPath = path.join(DATA_DIR, id);
  for (const sub of PROJECT_SUBDIRS) {
    await fs.mkdir(path.join(rootPath, sub), { recursive: true });
  }

  const preset = FORMAT_PRESETS[formatPreset];
  const now = new Date().toISOString();
  const project: Project = {
    id,
    name,
    rootPath,
    createdAt: now,
    updatedAt: now,
    formatPreset,
    captionPresetId: preset.captionPresetId,
    stylePresetId: preset.stylePresetId,
    ai: { provider: "local", quality: "balanced", reasoningLevel: "medium" },
    sources: [],
    assets: [],
    transcripts: [],
    graphics: [],
    captions: { presetId: preset.captionPresetId, cues: [], enabled: true },
    music: [],
    exportPresetId: preset.exportPresetId,
    exportJobs: [],
    stages: STAGES.map((stage) => ({ stage, status: "pending", progressPct: 0, updatedAt: now })),
    currentVersion: 0,
    history: [],
  };

  await saveProject(project);
  return project;
}

export async function deleteProject(id: string): Promise<void> {
  const rootPath = path.join(DATA_DIR, id);
  await fs.rm(rootPath, { recursive: true, force: true });
}

export function setStage(
  project: Project,
  stage: WorkflowStage,
  patch: Partial<{ status: "pending" | "running" | "done" | "error"; progressPct: number; message: string }>
) {
  const s = project.stages.find((x) => x.stage === stage);
  if (!s) return;
  Object.assign(s, patch, { updatedAt: new Date().toISOString() });
}

// --- Non-destructive versioning (spec section 32) ---------------------

export async function snapshot(project: Project, label: string, stage: VersionSnapshot["stage"]): Promise<Project> {
  const version = project.currentVersion + 1;
  const snapshotPath = path.join("edits", "history", `${version}.json`);
  await fs.writeFile(path.join(project.rootPath, snapshotPath), JSON.stringify(project, null, 2), "utf-8");
  project.currentVersion = version;
  project.history.push({ version, label, createdAt: new Date().toISOString(), stage, snapshotPath });
  return saveProject(project);
}

export async function restoreVersion(project: Project, version: number): Promise<Project> {
  const entry = project.history.find((h) => h.version === version);
  if (!entry) throw new Error(`No such version: ${version}`);
  const raw = await fs.readFile(path.join(project.rootPath, entry.snapshotPath), "utf-8");
  const restored = JSON.parse(raw) as Project;
  // keep history/currentVersion growing forward (restoring is itself a new op)
  restored.history = project.history;
  restored.currentVersion = project.currentVersion;
  return snapshot(restored, `Restored to v${version}`, entry.stage);
}
