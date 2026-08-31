import { useRef } from "react";
import { api } from "../api/client";
import type { StageProps } from "./types";

export default function MusicStage({ project, setProject, id, withBusy, busy }: StageProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const musicSources = project.sources.filter((s) => s.kind === "music" || s.kind === "audio");

  async function upload(file: File) {
    await withBusy(async () => setProject(await api.importFile(id, file, "music")));
  }
  async function add(sourceFileId: string) {
    await withBusy(async () => setProject(await api.addMusic(id, sourceFileId)));
  }
  async function patch(musicId: string, body: Record<string, any>) {
    await withBusy(async () => setProject(await api.patchMusic(id, musicId, body)));
  }
  async function remove(musicId: string) {
    await withBusy(async () => setProject(await api.removeMusic(id, musicId)));
  }

  return (
    <div className="panel">
      <h2>6. Background music</h2>
      <div className="desc">Placed on the timeline, looped/trimmed to length, faded, and ducked under speech automatically.</div>

      <div className="row">
        <button onClick={() => inputRef.current?.click()}>Import music file</button>
        <input ref={inputRef} type="file" accept="audio/*" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      </div>

      {musicSources.length > 0 && (
        <div className="row" style={{ marginTop: 10 }}>
          {musicSources.map((s) => (
            <button key={s.id} onClick={() => add(s.id)} disabled={busy || project.music.some((m) => m.sourceFileId === s.id)}>
              + Use "{s.originalName}"
            </button>
          ))}
        </div>
      )}

      <div className="cut-list" style={{ marginTop: 16 }}>
        {project.music.length === 0 && <div className="empty-state">No music added yet.</div>}
        {project.music.map((m) => {
          const src = project.sources.find((s) => s.id === m.sourceFileId);
          return (
            <div className="cut-item" key={m.id} style={{ flexWrap: "wrap" }}>
              <span className="badge">{src?.originalName ?? "music"}</span>
              <label>
                Volume{" "}
                <input
                  type="range"
                  min={-40}
                  max={-6}
                  value={m.volumeDb}
                  onChange={(e) => patch(m.id, { volumeDb: Number(e.target.value) })}
                />{" "}
                {m.volumeDb} dB
              </label>
              <label className="row" style={{ gap: 4 }}>
                <input type="checkbox" checked={m.duckEnabled} onChange={(e) => patch(m.id, { duckEnabled: e.target.checked })} />
                Duck under speech
              </label>
              <label className="row" style={{ gap: 4 }}>
                <input type="checkbox" checked={m.loop} onChange={(e) => patch(m.id, { loop: e.target.checked })} />
                Loop
              </label>
              <span className="spacer" />
              <button className="danger" onClick={() => remove(m.id)}>Remove</button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
