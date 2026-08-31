import type { StageStatus, WorkflowStage } from "../api/types";

const LABELS: Record<WorkflowStage, string> = {
  intake: "Intake",
  transcription: "Transcription",
  "rough-cut": "Rough Cut",
  graphics: "Graphics",
  captions: "Captions",
  music: "Music",
  qc: "Quality Check",
  export: "Export",
};

export default function StageNav({
  stages,
  current,
  onSelect,
  statuses,
}: {
  stages: WorkflowStage[];
  current: WorkflowStage;
  onSelect: (s: WorkflowStage) => void;
  statuses: StageStatus[];
}) {
  return (
    <div className="stage-nav">
      {stages.map((s) => {
        const st = statuses.find((x) => x.stage === s);
        return (
          <button key={s} className={`stage-btn ${current === s ? "active" : ""}`} onClick={() => onSelect(s)}>
            {LABELS[s]}
            <span className={`stage-status ${st?.status ?? "pending"}`} title={st?.message} />
          </button>
        );
      })}
    </div>
  );
}
