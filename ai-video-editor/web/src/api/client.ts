import type { CaptionPreset, ExportPreset, Project, StylePreset, WorkflowStage } from "./types";

const BASE = "/api";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: init?.body && !(init.body instanceof FormData) ? { "content-type": "application/json", ...init.headers } : init?.headers,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error(body.message || body.error || `Request failed: ${res.status}`);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export interface DependencyCheck {
  id: string;
  name: string;
  required: boolean;
  installed: boolean;
  version?: string;
  purpose: string;
  installHint: string;
}

export const api = {
  setup: () => req<{ checks: DependencyCheck[]; ready: boolean }>("/setup"),
  presets: () =>
    req<{ stylePresets: StylePreset[]; captionPresets: CaptionPreset[]; exportPresets: ExportPreset[]; formatPresets: Record<string, any> }>(
      "/presets"
    ),

  listProjects: () => req<Project[]>("/projects"),
  createProject: (name: string, formatPreset?: string) =>
    req<Project>("/projects", { method: "POST", body: JSON.stringify({ name, formatPreset }) }),
  getProject: (id: string) => req<Project>(`/projects/${id}`),
  deleteProject: (id: string) => req<void>(`/projects/${id}`, { method: "DELETE" }),
  updateSettings: (id: string, patch: Record<string, any>) =>
    req<Project>(`/projects/${id}/settings`, { method: "PATCH", body: JSON.stringify(patch) }),

  importFile: (id: string, file: File, kind: string) => {
    const form = new FormData();
    form.append("file", file);
    form.append("kind", kind);
    return req<Project>(`/projects/${id}/import`, { method: "POST", body: form });
  },

  runStage: (id: string, stage: WorkflowStage) => req<Project>(`/projects/${id}/stages/${stage}/run`, { method: "POST" }),
  runAll: (id: string, presetId?: string) => req<Project>(`/projects/${id}/run-all`, { method: "POST", body: JSON.stringify({ presetId }) }),

  lockRoughCut: (id: string) => req<Project>(`/projects/${id}/rough-cut/lock`, { method: "POST" }),
  roughCutOp: (id: string, body: Record<string, any>) => req<Project>(`/projects/${id}/rough-cut/ops`, { method: "POST", body: JSON.stringify(body) }),

  patchGraphic: (id: string, graphicId: string, patch: Record<string, any>) =>
    req<Project>(`/projects/${id}/graphics/${graphicId}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteGraphic: (id: string, graphicId: string) => req<Project>(`/projects/${id}/graphics/${graphicId}`, { method: "DELETE" }),
  duplicateGraphic: (id: string, graphicId: string) => req<Project>(`/projects/${id}/graphics/${graphicId}/duplicate`, { method: "POST" }),
  refineGraphic: (id: string, graphicId: string, instruction: string) =>
    req<Project>(`/projects/${id}/graphics/${graphicId}/refine`, { method: "POST", body: JSON.stringify({ instruction }) }),
  renderGraphics: (id: string) => req<Project>(`/projects/${id}/graphics/render`, { method: "POST" }),

  patchCaptions: (id: string, patch: Record<string, any>) => req<Project>(`/projects/${id}/captions`, { method: "PATCH", body: JSON.stringify(patch) }),

  addMusic: (id: string, sourceFileId: string) => req<Project>(`/projects/${id}/music`, { method: "POST", body: JSON.stringify({ sourceFileId }) }),
  patchMusic: (id: string, musicId: string, patch: Record<string, any>) =>
    req<Project>(`/projects/${id}/music/${musicId}`, { method: "PATCH", body: JSON.stringify(patch) }),
  removeMusic: (id: string, musicId: string) => req<Project>(`/projects/${id}/music/${musicId}`, { method: "DELETE" }),

  startExport: (id: string, presetId?: string) => req<{ jobId: string }>(`/projects/${id}/export`, { method: "POST", body: JSON.stringify({ presetId }) }),
  getExportJob: (id: string, jobId: string) => req<Project["exportJobs"][number]>(`/projects/${id}/export/${jobId}`),

  runQC: (id: string) => req<any>(`/projects/${id}/qc`, { method: "POST" }),

  command: (id: string, instruction: string, selectedCutId?: string, selectedGraphicId?: string) =>
    req<{ project: Project; applied: string[]; actions: any[] }>(`/projects/${id}/command`, {
      method: "POST",
      body: JSON.stringify({ instruction, selectedCutId, selectedGraphicId }),
    }),

  history: (id: string) => req<Project["history"]>(`/projects/${id}/history`),
  restoreVersion: (id: string, version: number) => req<Project>(`/projects/${id}/history/${version}/restore`, { method: "POST" }),

  mediaSourceUrl: (id: string, sourceId: string) => `${BASE}/projects/${id}/media/source/${sourceId}`,
  mediaThumbnailUrl: (id: string, sourceId: string) => `${BASE}/projects/${id}/media/thumbnail/${sourceId}`,
  mediaExportUrl: (id: string, jobId: string) => `${BASE}/projects/${id}/media/export/${jobId}`,
  graphicPreviewUrl: (id: string, graphicId: string) => `${BASE}/projects/${id}/graphics/${graphicId}/preview`,
};
