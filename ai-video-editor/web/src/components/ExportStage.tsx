import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { ExportPreset } from "../api/types";
import type { StageProps } from "./types";

interface QCIssue {
  id: string;
  severity: "error" | "warning";
  category: string;
  message: string;
  autoFixable: boolean;
}
interface QCReport {
  ready: boolean;
  issues: QCIssue[];
  checkedAt: string;
}

export default function ExportStage({ project, setProject, id, withBusy, busy }: StageProps) {
  const [presets, setPresets] = useState<ExportPreset[]>([]);
  const [qc, setQc] = useState<QCReport | null>(null);

  useEffect(() => {
    api.presets().then((r) => setPresets(r.exportPresets));
  }, []);

  async function runQC() {
    await withBusy(async () => setQc(await api.runQC(id)));
  }

  async function setPreset(presetId: string) {
    await withBusy(async () => setProject(await api.updateSettings(id, { exportPresetId: presetId })));
  }

  async function startExport() {
    await withBusy(async () => {
      const { jobId } = await api.startExport(id, project.exportPresetId);
      const poll = async () => {
        const job = await api.getExportJob(id, jobId);
        setProject({ ...project, exportJobs: [...project.exportJobs.filter((j) => j.id !== jobId), job] });
        if (job.status === "running" || job.status === "queued") setTimeout(poll, 1500);
      };
      poll();
    });
  }

  const lastJob = [...project.exportJobs].reverse()[0];

  return (
    <div>
      <div className="panel">
        <h2>Quality check</h2>
        <div className="desc">Runs before export: audio levels, black frames, caption safe zones, missing assets, sync.</div>
        <div className="row">
          <button onClick={runQC} disabled={busy}>Run Quality Check</button>
          {qc && <span className={`badge ${qc.ready ? "ok" : "err"}`}>{qc.ready ? "Ready to export" : `${qc.issues.length} issue(s)`}</span>}
        </div>
        {qc && qc.issues.length > 0 && (
          <div style={{ marginTop: 12 }}>
            {qc.issues.map((iss) => (
              <div className={`qc-issue ${iss.severity}`} key={iss.id}>
                <span className={`badge ${iss.severity === "error" ? "err" : "warn"}`}>{iss.category}</span>
                <span>{iss.message}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="panel">
        <h2>7. Export</h2>
        <div className="preset-grid">
          {presets.map((p) => (
            <button key={p.id} className={`preset-tile ${project.exportPresetId === p.id ? "selected" : ""}`} onClick={() => setPreset(p.id)}>
              <div className="name">{p.name}</div>
              <div className="sub" style={{ fontSize: 11, color: "var(--text-dim)", marginTop: 4 }}>
                {p.aspect} · {p.width}×{p.height} · {p.fps}fps
              </div>
            </button>
          ))}
        </div>

        <div className="row" style={{ marginTop: 14 }}>
          <button className="primary" onClick={startExport} disabled={busy || !project.roughCut}>
            Export Video
          </button>
          {lastJob && <span className={`badge ${lastJob.status === "done" ? "ok" : lastJob.status === "error" ? "err" : "warn"}`}>{lastJob.status}</span>}
        </div>

        {lastJob && lastJob.status !== "done" && lastJob.status !== "error" && (
          <div style={{ marginTop: 10 }}>
            <div style={{ background: "var(--bg-elevated)", borderRadius: 6, overflow: "hidden", height: 8 }}>
              <div style={{ width: `${lastJob.progressPct}%`, background: "var(--accent)", height: "100%", transition: "width .3s" }} />
            </div>
          </div>
        )}
        {lastJob?.status === "error" && <div className="qc-issue error" style={{ marginTop: 10 }}>{lastJob.error}</div>}
        {lastJob?.status === "done" && lastJob.outputPath && (
          <div className="row" style={{ marginTop: 10 }}>
            <video src={api.mediaExportUrl(id, lastJob.id)} controls style={{ maxWidth: 240, borderRadius: 8 }} />
            <a href={api.mediaExportUrl(id, lastJob.id)} target="_blank" rel="noreferrer">
              <button className="primary">Open final video</button>
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
