// Core domain model for the AI Video Editor.
// Everything here is serialized into project.json (or the edits/ subtree) and
// is the single source of truth the whole pipeline reads and writes.

export type ISODate = string;

export interface MediaProbe {
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  codec: string;
  sizeBytes: number;
}

export interface SourceFile {
  id: string;
  kind: "video" | "audio" | "image" | "logo" | "font" | "music";
  originalName: string;
  relativePath: string; // relative to project root, e.g. footage/raw/xyz.mp4
  importedAt: ISODate;
  probe?: MediaProbe;
}

export interface Word {
  word: string;
  start: number; // seconds
  end: number;
  confidence: number;
  speaker?: string;
}

export interface Transcript {
  sourceFileId: string;
  engine: string; // "whisperx" | "mock" | ...
  language: string;
  words: Word[];
  generatedAt: ISODate;
}

export type CutReason =
  | "long silence"
  | "filler word"
  | "stutter"
  | "repeated sentence"
  | "false start"
  | "bad take"
  | "awkward pause"
  | "manual";

export interface CutOp {
  id: string;
  start: number;
  end: number;
  action: "remove" | "keep";
  reason: CutReason;
  locked: boolean;
  source: "ai" | "user";
}

export interface RoughCutResult {
  sourceFileId: string;
  rawDurationSec: number;
  cutDurationSec: number;
  cuts: CutOp[];
  generatedAt: ISODate;
  lockedAt?: ISODate;
}

export type GraphicType =
  | "stat-card"
  | "number-counter"
  | "fact-card"
  | "quote-card"
  | "label"
  | "callout"
  | "comparison"
  | "pros-cons"
  | "spec-comparison"
  | "before-after"
  | "bar-chart"
  | "line-chart"
  | "pie-chart"
  | "timeline"
  | "progress"
  | "percentage"
  | "flowchart"
  | "process-diagram"
  | "hierarchy"
  | "tree-diagram"
  | "step-sequence"
  | "annotated-image"
  | "highlight-box"
  | "logo-reveal"
  | "logo-callout"
  | "brand-card"
  | "watermark"
  | "lower-third";

export type GraphicPosition =
  | "top"
  | "bottom"
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right"
  | "center"
  | "full";

export type AnimationStyle =
  | "fade"
  | "slide"
  | "scale"
  | "pop"
  | "bounce"
  | "overshoot"
  | "type-on"
  | "wipe"
  | "draw-on"
  | "count-up"
  | "none";

export interface GraphicSpec {
  id: string;
  start: number;
  end: number;
  narrationRef: string; // exact sentence/words that motivated this graphic
  type: GraphicType;
  content: Record<string, unknown>; // shape depends on `type`
  position: GraphicPosition;
  animation: AnimationStyle;
  style: string; // style preset id
  status: "planned" | "generated" | "error";
  renderPath?: string; // graphics/generated/<id>.mov (with alpha) once rendered
  contentHash?: string; // used to skip re-render when nothing changed
  locked: boolean;
}

export interface StylePreset {
  id: string;
  name: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  font: string;
  fontWeight: number;
  borderRadius: number;
  shadow: boolean;
  glow: boolean;
  blur: boolean;
  animationSpeed: "slow" | "normal" | "fast";
  transitionStyle: AnimationStyle;
  background: "transparent" | "glass" | "solid" | "gradient";
}

export interface CaptionWord {
  word: string;
  start: number;
  end: number;
  highlighted?: boolean;
}

export interface CaptionCue {
  id: string;
  start: number;
  end: number;
  words: CaptionWord[];
  locked: boolean;
}

export interface CaptionPreset {
  id: string;
  name: string;
  font: string;
  size: number;
  weight: number;
  position: GraphicPosition;
  background: boolean;
  outline: boolean;
  shadow: boolean;
  animation: "word-by-word" | "phrase" | "none";
  highlightColor: string;
  maxCharsPerLine: number;
  safeMarginPct: number;
}

export interface CaptionTrack {
  presetId: string;
  cues: CaptionCue[];
  enabled: boolean;
}

export interface MusicTrack {
  id: string;
  sourceFileId: string;
  startSec: number;
  volumeDb: number; // target ducked-under-speech volume
  peakVolumeDb: number; // volume when no speech
  fadeInSec: number;
  fadeOutSec: number;
  loop: boolean;
  duckEnabled: boolean;
  duckThresholdDb: number;
  duckRatio: number;
}

export type ExportAspect = "16:9" | "9:16" | "1:1" | "custom";

export interface ExportPreset {
  id: string;
  name: string;
  aspect: ExportAspect;
  width: number;
  height: number;
  fps: number;
  codec: "h264" | "h265";
  videoBitrateK: number;
  audioBitrateK: number;
}

export interface ExportJob {
  id: string;
  presetId: string;
  status: "queued" | "running" | "done" | "error";
  progressPct: number;
  outputPath?: string;
  error?: string;
  startedAt?: ISODate;
  finishedAt?: ISODate;
}

export type QualityMode = "fast" | "balanced" | "high" | "ultra";

export interface AIConfig {
  provider: "anthropic" | "openai" | "local";
  model?: string;
  apiKeyEnvVar?: string; // name of env var holding the key; never store raw keys in project.json
  quality: QualityMode;
  reasoningLevel: "low" | "medium" | "high";
}

export interface VersionSnapshot {
  version: number;
  label: string;
  createdAt: ISODate;
  stage: "intake" | "transcription" | "rough-cut" | "graphics" | "captions" | "music" | "export";
  snapshotPath: string; // edits/history/<version>.json
}

export type WorkflowStage =
  | "intake"
  | "transcription"
  | "rough-cut"
  | "graphics"
  | "captions"
  | "music"
  | "qc"
  | "export";

export interface StageStatus {
  stage: WorkflowStage;
  status: "pending" | "running" | "done" | "error";
  progressPct: number;
  message?: string;
  updatedAt: ISODate;
}

export interface AssetEntry {
  id: string;
  kind: "logo" | "png" | "svg" | "photo" | "video" | "music" | "font" | "icon" | "sfx" | "brand";
  name: string;
  relativePath: string;
  tags: string[];
}

export interface Project {
  id: string;
  name: string;
  rootPath: string; // absolute path on disk
  createdAt: ISODate;
  updatedAt: ISODate;
  formatPreset: "short-form-explainer" | "raw-social" | "long-form-youtube" | "custom";
  captionPresetId: string;
  stylePresetId: string;
  ai: AIConfig;
  sources: SourceFile[];
  assets: AssetEntry[];
  transcripts: Transcript[];
  roughCut?: RoughCutResult;
  graphics: GraphicSpec[];
  captions: CaptionTrack;
  music: MusicTrack[];
  exportPresetId: string;
  exportJobs: ExportJob[];
  stages: StageStatus[];
  currentVersion: number;
  history: VersionSnapshot[];
}
