// Thin, dependency-free wrapper around the ffmpeg/ffprobe binaries. Every
// call shells out to the real tool — nothing here fakes video processing.
// If the binary is missing, callers get a clear FfmpegMissingError instead
// of a cryptic spawn ENOENT, matching the "explain the problem" mandate.
import { spawn } from "node:child_process";
import type { MediaProbe } from "../types.js";

export class FfmpegMissingError extends Error {
  constructor(tool: string) {
    super(
      `${tool} isn't installed, so this step can't run yet. Install FFmpeg (see the Setup screen) and try again.`
    );
    this.name = "FfmpegMissingError";
  }
}

function execTool(tool: "ffmpeg" | "ffprobe", args: string[], onProgress?: (line: string) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(tool, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => {
      const s = d.toString();
      stderr += s;
      if (onProgress) s.split("\n").forEach((l: string) => l.trim() && onProgress(l));
    });
    child.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") reject(new FfmpegMissingError(tool));
      else reject(err);
    });
    child.on("close", (code) => {
      if (code === 0) resolve(stdout || stderr);
      else reject(new Error(`${tool} exited with code ${code}:\n${stderr.slice(-2000)}`));
    });
  });
}

export async function isFfmpegAvailable(): Promise<boolean> {
  try {
    await execTool("ffmpeg", ["-version"]);
    return true;
  } catch {
    return false;
  }
}

export async function probeMedia(filePath: string): Promise<MediaProbe> {
  const out = await execTool("ffprobe", [
    "-v",
    "error",
    "-print_format",
    "json",
    "-show_format",
    "-show_streams",
    filePath,
  ]);
  const data = JSON.parse(out);
  const vStream = (data.streams || []).find((s: any) => s.codec_type === "video");
  const aStream = (data.streams || []).find((s: any) => s.codec_type === "audio");
  const duration = Number(data.format?.duration ?? vStream?.duration ?? 0);
  let fps = 30;
  if (vStream?.r_frame_rate) {
    const [n, d] = vStream.r_frame_rate.split("/").map(Number);
    if (d) fps = n / d;
  }
  return {
    durationSec: duration,
    width: vStream?.width ?? 0,
    height: vStream?.height ?? 0,
    fps: Math.round(fps * 100) / 100,
    hasAudio: Boolean(aStream),
    codec: vStream?.codec_name ?? aStream?.codec_name ?? "unknown",
    sizeBytes: Number(data.format?.size ?? 0),
  };
}

export async function extractAudio(inputPath: string, outputWavPath: string): Promise<void> {
  await execTool("ffmpeg", ["-y", "-i", inputPath, "-ac", "1", "-ar", "16000", "-vn", outputWavPath]);
}

export async function generateThumbnail(inputPath: string, outputPngPath: string, atSec = 1): Promise<void> {
  await execTool("ffmpeg", [
    "-y",
    "-ss",
    String(atSec),
    "-i",
    inputPath,
    "-frames:v",
    "1",
    "-vf",
    "scale=480:-1",
    outputPngPath,
  ]);
}

/** Detects silence intervals via the ffmpeg `silencedetect` filter. */
export async function detectSilence(
  inputPath: string,
  noiseDb = -30,
  minDurationSec = 0.4
): Promise<Array<{ start: number; end: number }>> {
  const lines: string[] = [];
  await execTool(
    "ffmpeg",
    ["-i", inputPath, "-af", `silencedetect=noise=${noiseDb}dB:d=${minDurationSec}`, "-f", "null", "-"],
    (l) => lines.push(l)
  ).catch((err) => {
    if (err instanceof FfmpegMissingError) throw err;
    // ffmpeg with -f null still exits 0 normally; if not, surface the error
    throw err;
  });
  const silences: Array<{ start: number; end: number }> = [];
  let pendingStart: number | null = null;
  for (const line of lines) {
    const startMatch = line.match(/silence_start:\s*(-?[\d.]+)/);
    const endMatch = line.match(/silence_end:\s*(-?[\d.]+)/);
    if (startMatch) pendingStart = Number(startMatch[1]);
    if (endMatch && pendingStart !== null) {
      silences.push({ start: pendingStart, end: Number(endMatch[1]) });
      pendingStart = null;
    }
  }
  return silences;
}

/** Detects black frame intervals (for QC). */
export async function detectBlackFrames(inputPath: string): Promise<Array<{ start: number; end: number }>> {
  const lines: string[] = [];
  await execTool("ffmpeg", ["-i", inputPath, "-vf", "blackdetect=d=0.5:pic_th=0.98", "-an", "-f", "null", "-"], (l) =>
    lines.push(l)
  );
  const blocks: Array<{ start: number; end: number }> = [];
  for (const line of lines) {
    const m = line.match(/black_start:([\d.]+)\s+black_end:([\d.]+)/);
    if (m) blocks.push({ start: Number(m[1]), end: Number(m[2]) });
  }
  return blocks;
}

/** Runs astats to check for clipping / near-silent audio (for QC). */
export async function audioStats(inputPath: string): Promise<{ maxVolumeDb: number; meanVolumeDb: number }> {
  const lines: string[] = [];
  await execTool("ffmpeg", ["-i", inputPath, "-af", "volumedetect", "-vn", "-f", "null", "-"], (l) => lines.push(l));
  let maxVolumeDb = 0;
  let meanVolumeDb = -100;
  for (const line of lines) {
    const max = line.match(/max_volume:\s*(-?[\d.]+)/);
    const mean = line.match(/mean_volume:\s*(-?[\d.]+)/);
    if (max) maxVolumeDb = Number(max[1]);
    if (mean) meanVolumeDb = Number(mean[1]);
  }
  return { maxVolumeDb, meanVolumeDb };
}

/**
 * Cuts the given "keep" segments out of `inputPath` and concatenates them
 * into `outputPath`, re-encoding once at the boundaries (frame-accurate cuts
 * require re-encoding; we still avoid touching the original file at all).
 */
export async function renderKeepSegments(
  inputPath: string,
  keepSegments: Array<{ start: number; end: number }>,
  outputPath: string,
  onProgress?: (pct: number) => void
): Promise<void> {
  if (keepSegments.length === 0) throw new Error("No segments to render — everything was cut.");
  const filterParts: string[] = [];
  const pairLabels: string[] = [];
  keepSegments.forEach((seg, i) => {
    filterParts.push(
      `[0:v]trim=start=${seg.start}:end=${seg.end},setpts=PTS-STARTPTS[v${i}]`,
      `[0:a]atrim=start=${seg.start}:end=${seg.end},asetpts=PTS-STARTPTS[a${i}]`
    );
    // concat's inputs must be interleaved per-segment ([v0][a0][v1][a1]...),
    // not grouped by stream type — otherwise ffmpeg pairs a video pad with
    // an audio pad and errors out with a "media type mismatch".
    pairLabels.push(`[v${i}][a${i}]`);
  });
  const concatFilter = `${pairLabels.join("")}concat=n=${keepSegments.length}:v=1:a=1[outv][outa]`;
  const filterComplex = [...filterParts, concatFilter].join(";");

  const totalDuration = keepSegments.reduce((sum, s) => sum + (s.end - s.start), 0);

  await execTool(
    "ffmpeg",
    [
      "-y",
      "-i",
      inputPath,
      "-filter_complex",
      filterComplex,
      "-map",
      "[outv]",
      "-map",
      "[outa]",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "18",
      "-c:a",
      "aac",
      outputPath,
    ],
    onProgress
      ? (line) => {
          const m = line.match(/time=(\d+):(\d+):([\d.]+)/);
          if (m) {
            const sec = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
            onProgress(Math.min(100, Math.round((sec / Math.max(totalDuration, 0.01)) * 100)));
          }
        }
      : undefined
  );
}

export async function runFfmpeg(args: string[], onProgressLine?: (line: string) => void): Promise<void> {
  await execTool("ffmpeg", args, onProgressLine);
}
