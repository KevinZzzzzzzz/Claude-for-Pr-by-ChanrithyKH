import { useRef, useState } from "react";
import { api } from "../api/client";
import type { StageProps } from "./types";

function fmtBytes(n?: number) {
  if (!n) return "--";
  const mb = n / (1024 * 1024);
  return mb > 1 ? `${mb.toFixed(1)} MB` : `${(n / 1024).toFixed(0)} KB`;
}

function kindFromFile(file: File): string {
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("audio/")) return file.name.toLowerCase().includes("music") ? "music" : "audio";
  if (file.name.match(/\.svg$/i)) return "svg";
  if (file.name.match(/logo/i)) return "logo";
  if (file.type.startsWith("image/")) return "image";
  if (file.name.match(/\.(ttf|otf|woff2?)$/i)) return "font";
  return "image";
}

export default function IntakeStage({ project, setProject, id, withBusy, onContinue }: StageProps & { onContinue: () => void }) {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function importFiles(files: FileList | File[]) {
    await withBusy(async () => {
      let p = project;
      for (const file of Array.from(files)) {
        p = await api.importFile(id, file, kindFromFile(file));
      }
      setProject(p);
    });
  }

  return (
    <div>
      <div className="panel">
        <h2>1. Add footage</h2>
        <div className="desc">Drag in your raw video, plus any music, logos, or fonts you want the AI to use.</div>
        <div
          className={`dropzone ${dragging ? "active" : ""}`}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); importFiles(e.dataTransfer.files); }}
          onClick={() => inputRef.current?.click()}
        >
          Drop video, audio, images, logos, or fonts here — or click to browse
          <input
            ref={inputRef}
            type="file"
            multiple
            hidden
            onChange={(e) => e.target.files && importFiles(e.target.files)}
          />
        </div>

        {project.sources.length === 0 && project.assets.length === 0 ? (
          <div className="empty-state" style={{ marginTop: 12 }}>Nothing imported yet.</div>
        ) : (
          <div className="source-list">
            {project.sources.map((s) => (
              <div className="source-row" key={s.id}>
                {s.kind === "video" ? (
                  <img src={api.mediaThumbnailUrl(id, s.id)} onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
                ) : (
                  <div style={{ width: 56, height: 32, background: "#000", borderRadius: 4 }} />
                )}
                <div style={{ flex: 1 }}>
                  <div className="name">{s.originalName}</div>
                  <div className="meta">
                    {s.probe
                      ? `${s.probe.durationSec.toFixed(1)}s · ${s.probe.width}×${s.probe.height} · ${s.probe.fps}fps · ${s.probe.hasAudio ? "has audio" : "no audio"} · ${fmtBytes(s.probe.sizeBytes)}`
                      : "Metadata unavailable (install FFmpeg)"}
                  </div>
                </div>
                <span className="badge">{s.kind}</span>
              </div>
            ))}
            {project.assets.map((a) => (
              <div className="source-row" key={a.id}>
                <div style={{ width: 56, height: 32, background: "#000", borderRadius: 4 }} />
                <div style={{ flex: 1 }}>
                  <div className="name">{a.name}</div>
                  <div className="meta">Asset</div>
                </div>
                <span className="badge">{a.kind}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="row">
        <button className="primary" disabled={project.sources.every((s) => s.kind !== "video")} onClick={onContinue}>
          Start Editing
        </button>
      </div>
    </div>
  );
}
