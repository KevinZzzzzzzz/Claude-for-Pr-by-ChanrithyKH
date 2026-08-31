import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { CaptionPreset } from "../api/types";
import type { StageProps } from "./types";

export default function CaptionsStage({ project, setProject, id, withBusy, busy, onRun }: StageProps & { onRun: () => void }) {
  const [presets, setPresets] = useState<CaptionPreset[]>([]);

  useEffect(() => {
    api.presets().then((r) => setPresets(r.captionPresets));
  }, []);

  async function setPreset(presetId: string) {
    await withBusy(async () => setProject(await api.patchCaptions(id, { presetId })));
  }
  async function toggle(enabled: boolean) {
    await withBusy(async () => setProject(await api.patchCaptions(id, { enabled })));
  }

  return (
    <div className="panel">
      <h2>5. Captions</h2>
      <div className="desc">Reuses the existing word-level transcript — no re-transcription. Short-form only, burn-in on beat.</div>
      <div className="row">
        <button className="primary" onClick={onRun} disabled={busy || !project.roughCut}>
          Generate Captions
        </button>
        <label className="row" style={{ gap: 6 }}>
          <input type="checkbox" checked={project.captions.enabled} onChange={(e) => toggle(e.target.checked)} />
          Enabled
        </label>
        <span className="badge">{project.captions.cues.length} cues</span>
      </div>

      <div className="preset-grid">
        {presets.map((p) => (
          <button
            key={p.id}
            className={`preset-tile ${project.captions.presetId === p.id ? "selected" : ""}`}
            onClick={() => setPreset(p.id)}
          >
            <div className="name">{p.name}</div>
            <div className="sub" style={{ fontSize: 11, color: "var(--text-dim)", marginTop: 4 }}>
              {p.animation} · {p.position} · {p.size}px
            </div>
          </button>
        ))}
      </div>

      {project.captions.cues.length > 0 && (
        <div className="cut-list" style={{ marginTop: 16 }}>
          {project.captions.cues.slice(0, 8).map((c) => (
            <div className="cut-item" key={c.id}>
              <span className="time">{c.start.toFixed(1)}s</span>
              <span>{c.words.map((w) => w.word).join(" ")}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
