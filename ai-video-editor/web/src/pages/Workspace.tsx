import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../api/client";
import type { Project, WorkflowStage } from "../api/types";
import StageNav from "../components/StageNav";
import CommandBar from "../components/CommandBar";
import IntakeStage from "../components/IntakeStage";
import RoughCutStage from "../components/RoughCutStage";
import GraphicsStage from "../components/GraphicsStage";
import CaptionsStage from "../components/CaptionsStage";
import MusicStage from "../components/MusicStage";
import ExportStage from "../components/ExportStage";

const STAGES: WorkflowStage[] = ["intake", "transcription", "rough-cut", "graphics", "captions", "music", "qc", "export"];

export default function Workspace() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [project, setProject] = useState<Project | null>(null);
  const [stage, setStage] = useState<WorkflowStage>("intake");
  const [selectedCutId, setSelectedCutId] = useState<string | undefined>();
  const [selectedGraphicId, setSelectedGraphicId] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!id) return;
    const p = await api.getProject(id);
    setProject(p);
    return p;
  }, [id]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // light polling while any stage/export job is running, so progress bars move
  useEffect(() => {
    const running = project?.stages.some((s) => s.status === "running") || project?.exportJobs.some((j) => j.status === "running" || j.status === "queued");
    if (!running) return;
    const t = setInterval(refresh, 2000);
    return () => clearInterval(t);
  }, [project, refresh]);

  async function withBusy<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e: any) {
      setError(e.message ?? String(e));
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  async function runStage(s: WorkflowStage) {
    if (!id) return;
    await withBusy(async () => setProject(await api.runStage(id, s)));
  }

  async function runAll() {
    if (!id) return;
    await withBusy(async () => setProject(await api.runAll(id)));
  }

  async function runCommand(instruction: string) {
    if (!id) return;
    return withBusy(async () => {
      const result = await api.command(id, instruction, selectedCutId, selectedGraphicId);
      setProject(result.project);
      return result.applied.join(" · ");
    });
  }

  if (!project || !id) {
    return (
      <div className="page">
        <div className="container">Loading project…</div>
      </div>
    );
  }

  const videoSource = project.sources.find((s) => s.kind === "video");
  const stageProps = { project, setProject, id, withBusy, busy, selectedCutId, setSelectedCutId, selectedGraphicId, setSelectedGraphicId };

  return (
    <div className="page">
      <div className="topbar">
        <div className="brand">
          <span className="dot" />
          {project.name}
        </div>
        <div className="row">
          {error && <span className="badge err">{error}</span>}
          <button className="primary" onClick={runAll} disabled={busy || !videoSource}>
            {busy ? <span className="spinner" /> : "Edit Everything"}
          </button>
          <button className="subtle" onClick={() => navigate("/")}>All projects</button>
        </div>
      </div>
      <div className="workspace">
        <StageNav stages={STAGES} current={stage} onSelect={setStage} statuses={project.stages} />
        <div className="main-panel">
          <div className="editor-body">
            {stage === "intake" && <IntakeStage {...stageProps} onContinue={() => setStage("rough-cut")} />}
            {(stage === "transcription" || stage === "rough-cut") && (
              <RoughCutStage {...stageProps} onRun={() => runStage("rough-cut")} videoSource={videoSource} />
            )}
            {stage === "graphics" && <GraphicsStage {...stageProps} onRun={() => runStage("graphics")} />}
            {stage === "captions" && <CaptionsStage {...stageProps} onRun={() => runStage("captions")} />}
            {stage === "music" && <MusicStage {...stageProps} />}
            {(stage === "qc" || stage === "export") && <ExportStage {...stageProps} />}
          </div>
          <CommandBar onSubmit={runCommand} busy={busy} />
        </div>
      </div>
    </div>
  );
}
