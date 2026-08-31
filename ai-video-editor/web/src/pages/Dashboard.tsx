import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import type { Project } from "../api/types";

function fmtDuration(sec?: number) {
  if (!sec && sec !== 0) return "--:--";
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export default function Dashboard() {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [formatPreset, setFormatPreset] = useState("short-form-explainer");
  const [depsReady, setDepsReady] = useState<boolean | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    api.listProjects().then(setProjects);
    api.setup().then((r) => setDepsReady(r.ready)).catch(() => setDepsReady(null));
  }, []);

  async function createProject() {
    if (!name.trim()) return;
    const project = await api.createProject(name.trim(), formatPreset);
    navigate(`/project/${project.id}`);
  }

  return (
    <div className="page">
      <div className="topbar">
        <div className="brand">
          <span className="dot" />
          AI VIDEO EDITOR
        </div>
        <div className="row">
          {depsReady === false && (
            <span className="badge warn" style={{ cursor: "pointer" }} onClick={() => navigate("/setup")}>
              Setup needed
            </span>
          )}
          {depsReady === true && <span className="badge ok">Ready</span>}
          <button className="subtle" onClick={() => navigate("/setup")}>Setup</button>
        </div>
      </div>
      <div className="container">
        <h1 style={{ fontSize: 20, marginBottom: 4 }}>Projects</h1>
        <p style={{ color: "var(--text-dim)", fontSize: 13, marginTop: 0 }}>
          Raw footage in, professional edit out. Import, review the AI's rough cut, refine the graphics, and export.
        </p>

        <div className="project-grid">
          {projects === null && <div className="empty-state">Loading projects…</div>}
          {projects?.map((p) => {
            const raw = p.roughCut?.rawDurationSec ?? p.sources.find((s) => s.kind === "video")?.probe?.durationSec;
            const cut = p.roughCut?.cutDurationSec;
            return (
              <div className="project-card" key={p.id} onClick={() => navigate(`/project/${p.id}`)}>
                <h3>{p.name}</h3>
                <div className="meta">
                  {fmtDuration(raw)} raw {cut !== undefined ? `→ ${fmtDuration(cut)} final` : ""}
                </div>
                <div className="meta">Last edited: {new Date(p.updatedAt).toLocaleString()}</div>
                <div className="row" style={{ marginTop: 4 }}>
                  <span className="badge">{p.formatPreset}</span>
                </div>
              </div>
            );
          })}

          {creating ? (
            <div className="project-card">
              <input placeholder="Project name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
              <select value={formatPreset} onChange={(e) => setFormatPreset(e.target.value)}>
                <option value="short-form-explainer">Short-Form Explainer</option>
                <option value="raw-social">Raw Social</option>
                <option value="long-form-youtube">Long-Form YouTube</option>
              </select>
              <div className="row">
                <button className="primary" onClick={createProject}>Create</button>
                <button className="subtle" onClick={() => setCreating(false)}>Cancel</button>
              </div>
            </div>
          ) : (
            <div className="new-project-card" onClick={() => setCreating(true)}>
              + New Project
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
