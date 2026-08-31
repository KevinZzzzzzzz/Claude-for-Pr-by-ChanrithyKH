import { api } from "../api/client";
import type { SourceFile } from "../api/types";
import type { StageProps } from "./types";

function fmt(sec: number) {
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(2);
  return `${m}:${s.padStart(5, "0")}`;
}

export default function RoughCutStage({
  project,
  setProject,
  id,
  withBusy,
  busy,
  onRun,
  videoSource,
  selectedCutId,
  setSelectedCutId,
}: StageProps & { onRun: () => void; videoSource?: SourceFile }) {
  const rc = project.roughCut;
  const raw = rc?.rawDurationSec ?? videoSource?.probe?.durationSec ?? 0;

  async function transcribe() {
    await withBusy(async () => setProject(await api.runStage(id, "transcription")));
  }

  async function op(body: Record<string, any>) {
    await withBusy(async () => setProject(await api.roughCutOp(id, body)));
  }

  async function lock() {
    await withBusy(async () => setProject(await api.lockRoughCut(id)));
  }

  return (
    <div>
      <div className="panel">
        <h2>Video</h2>
        {videoSource ? (
          <div className="player">
            <video src={api.mediaSourceUrl(id, videoSource.id)} controls />
          </div>
        ) : (
          <div className="empty-state">Import a video in Intake first.</div>
        )}
      </div>

      <div className="panel">
        <h2>2. Transcription</h2>
        <div className="desc">
          Word-level transcript used to drive every later stage.{" "}
          {project.transcripts[0] && `Engine: ${project.transcripts[0].engine}${project.transcripts[0].engine === "mock" ? " (placeholder — install WhisperX for a real transcript)" : ""}`}
        </div>
        <div className="row">
          <button className="primary" onClick={transcribe} disabled={busy || !videoSource}>
            {project.transcripts[0] ? "Re-transcribe" : "Transcribe"}
          </button>
          {project.transcripts[0] && <span className="badge ok">{project.transcripts[0].words.length} words</span>}
        </div>
      </div>

      <div className="panel">
        <h2>3. AI Rough Cut</h2>
        <div className="desc">Removes silence, filler words, stutters, and repeated phrases — preserving natural speech.</div>
        <div className="row">
          <button className="primary" onClick={onRun} disabled={busy || !project.transcripts[0]}>
            Run Rough Cut
          </button>
          {rc && !rc.lockedAt && (
            <button onClick={lock} disabled={busy}>Lock Rough Cut</button>
          )}
          {rc?.lockedAt && <span className="badge ok">Locked</span>}
        </div>

        {rc && (
          <>
            <div className="row" style={{ marginTop: 16 }}>
              <div className="stat">
                <div className="value">{fmt(rc.rawDurationSec)}</div>
                <div className="label">Raw footage</div>
              </div>
              <div className="stat">
                <div className="value">{fmt(rc.cutDurationSec)}</div>
                <div className="label">Rough cut</div>
              </div>
              <div className="stat">
                <div className="value">{fmt(rc.rawDurationSec - rc.cutDurationSec)}</div>
                <div className="label">Removed</div>
              </div>
            </div>

            <div className="timeline">
              {rc.cuts.map((c) => (
                <div
                  key={c.id}
                  className={`cut ${c.locked ? "locked" : ""} ${selectedCutId === c.id ? "" : ""}`}
                  style={{ left: `${(c.start / raw) * 100}%`, width: `${((c.end - c.start) / raw) * 100}%`, outline: selectedCutId === c.id ? "2px solid var(--accent)" : undefined }}
                  onClick={() => setSelectedCutId(c.id)}
                  title={`${c.reason}: ${fmt(c.start)} → ${fmt(c.end)}`}
                >
                  <small>{c.reason}</small>
                </div>
              ))}
            </div>

            <div className="cut-list">
              {rc.cuts.length === 0 && <div className="empty-state">No cuts — the rough cut kept everything.</div>}
              {rc.cuts.map((c) => (
                <div className="cut-item" key={c.id} onClick={() => setSelectedCutId(c.id)}>
                  <span className="badge">{c.reason}</span>
                  <span className="time">{fmt(c.start)} → {fmt(c.end)}</span>
                  <span className="spacer" />
                  <button className="subtle" onClick={() => op({ op: "restore", cutId: c.id })}>Restore</button>
                  <button className="subtle" onClick={() => op({ op: "shorten", cutId: c.id, seconds: 0.3 })}>Shorten 0.3s</button>
                  <button className="subtle" onClick={() => op({ op: "move", cutId: c.id, deltaSeconds: -0.3 })}>Earlier 0.3s</button>
                  <button className="subtle" onClick={() => op({ op: "lock", cutId: c.id, locked: !c.locked })}>
                    {c.locked ? "Unlock" : "Lock"}
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
