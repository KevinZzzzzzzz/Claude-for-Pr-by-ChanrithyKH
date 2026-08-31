import { useState } from "react";
import { api } from "../api/client";
import type { StageProps } from "./types";

function fmt(sec: number) {
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1);
  return `${m}:${s.padStart(4, "0")}`;
}

export default function GraphicsStage({ project, setProject, id, withBusy, busy, onRun, selectedGraphicId, setSelectedGraphicId }: StageProps & { onRun: () => void }) {
  const [refineText, setRefineText] = useState<Record<string, string>>({});

  async function patch(graphicId: string, body: Record<string, any>) {
    await withBusy(async () => setProject(await api.patchGraphic(id, graphicId, body)));
  }
  async function del(graphicId: string) {
    await withBusy(async () => setProject(await api.deleteGraphic(id, graphicId)));
  }
  async function duplicate(graphicId: string) {
    await withBusy(async () => setProject(await api.duplicateGraphic(id, graphicId)));
  }
  async function refine(graphicId: string) {
    const text = refineText[graphicId];
    if (!text?.trim()) return;
    await withBusy(async () => setProject(await api.refineGraphic(id, graphicId, text)));
    setRefineText((r) => ({ ...r, [graphicId]: "" }));
  }

  return (
    <div>
      <div className="panel">
        <h2>4. Graphics</h2>
        <div className="desc">
          The AI reads the exact script and adds a graphic only where the narration has a clear visual meaning —
          statistics, comparisons, lists, processes. Most sentences get none.
        </div>
        <div className="row">
          <button className="primary" onClick={onRun} disabled={busy || !project.roughCut}>
            Generate Graphics
          </button>
          <span className="badge">{project.graphics.length} graphics</span>
          <span className="badge">Style: {project.stylePresetId}</span>
        </div>
      </div>

      <div className="panel">
        {project.graphics.length === 0 && (
          <div className="empty-state">No graphics yet. Run the rough cut, then generate graphics.</div>
        )}
        <div className="graphics-grid">
          {project.graphics.map((g, idx) => (
            <div
              className="graphic-card"
              key={g.id}
              onClick={() => setSelectedGraphicId(g.id)}
              style={{ outline: selectedGraphicId === g.id ? "2px solid var(--accent)" : undefined }}
            >
              {g.status === "generated" && g.renderPath ? (
                <video src={api.graphicPreviewUrl(id, g.id)} muted loop autoPlay playsInline />
              ) : (
                <div className="no-preview">{g.status === "error" ? "Render failed" : "Not rendered yet"}</div>
              )}
              <div className="title">
                Graphic #{String(idx + 1).padStart(2, "0")} · {fmt(g.start)} → {fmt(g.end)}
              </div>
              <div className="sub">{g.narrationRef}</div>
              <div className="row" style={{ gap: 6 }}>
                <span className="badge">{g.type}</span>
                <span className={`badge ${g.status === "generated" ? "ok" : g.status === "error" ? "err" : "warn"}`}>{g.status}</span>
                {g.locked && <span className="badge">locked</span>}
              </div>

              <div className="row" style={{ gap: 6 }}>
                <select value={g.position} onChange={(e) => patch(g.id, { position: e.target.value })}>
                  {["top", "bottom", "center", "top-left", "top-right", "bottom-left", "bottom-right", "full"].map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
                <select value={g.animation} onChange={(e) => patch(g.id, { animation: e.target.value })}>
                  {["fade", "slide", "scale", "pop", "bounce", "overshoot", "type-on", "wipe", "count-up", "none"].map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
              </div>

              <div className="actions">
                <button onClick={() => patch(g.id, { locked: !g.locked })}>{g.locked ? "Unlock" : "Lock"}</button>
                <button onClick={() => duplicate(g.id)}>Duplicate</button>
                <button className="danger" onClick={() => del(g.id)}>Delete</button>
              </div>

              <div className="refine-input" onClick={(e) => e.stopPropagation()}>
                <input
                  placeholder="e.g. move it to the bottom"
                  value={refineText[g.id] ?? ""}
                  onChange={(e) => setRefineText((r) => ({ ...r, [g.id]: e.target.value }))}
                  onKeyDown={(e) => e.key === "Enter" && refine(g.id)}
                />
                <button onClick={() => refine(g.id)} disabled={busy}>Apply</button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
