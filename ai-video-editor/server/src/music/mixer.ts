// Audio engine (spec section 18): places music under the voice track,
// loops/trims it to the video's duration, fades it, and ducks it under
// speech via ffmpeg's sidechaincompress filter — a real ducking
// implementation, not a fixed volume drop.
import path from "node:path";
import { runFfmpeg } from "../media/ffmpeg.js";
import type { MusicTrack } from "../types.js";

function dbToAmplitude(db: number): number {
  return Math.pow(10, db / 20);
}

/**
 * Mixes the voice track with (optionally several) music tracks and writes a
 * single mixed-down WAV. If there are no music tracks, the voice audio is
 * returned untouched.
 */
export async function mixAudio(
  voiceAudioPath: string,
  musicTracks: Array<{ track: MusicTrack; filePath: string }>,
  videoDurationSec: number,
  outputPath: string
): Promise<string> {
  if (musicTracks.length === 0) return voiceAudioPath;

  const inputs: string[] = ["-i", voiceAudioPath];
  const filterParts: string[] = [];
  const duckedLabels: string[] = [];

  musicTracks.forEach(({ track, filePath }, i) => {
    if (track.loop) inputs.unshift("-stream_loop", "-1");
    inputs.push("-i", filePath);
    const inputIdx = i + 1; // 0 is voice

    const peakAmp = dbToAmplitude(track.peakVolumeDb).toFixed(4);
    const trimmed = `m${i}`;
    filterParts.push(
      `[${inputIdx}:a]atrim=0:${videoDurationSec},asetpts=PTS-STARTPTS,volume=${peakAmp},` +
        `afade=t=in:st=0:d=${track.fadeInSec},afade=t=out:st=${Math.max(0, videoDurationSec - track.fadeOutSec)}:d=${track.fadeOutSec}[${trimmed}]`
    );

    if (track.duckEnabled) {
      const duckThresholdAmp = dbToAmplitude(track.duckThresholdDb).toFixed(4);
      const ducked = `d${i}`;
      filterParts.push(
        `[${trimmed}][0:a]sidechaincompress=threshold=${duckThresholdAmp}:ratio=${track.duckRatio}:attack=5:release=400:makeup=1[${ducked}]`
      );
      duckedLabels.push(`[${ducked}]`);
    } else {
      duckedLabels.push(`[${trimmed}]`);
    }
  });

  const mixInputs = `[0:a]${duckedLabels.join("")}`;
  filterParts.push(`${mixInputs}amix=inputs=${duckedLabels.length + 1}:duration=first:normalize=0[aout]`);

  await runFfmpeg([
    "-y",
    ...inputs,
    "-filter_complex",
    filterParts.join(";"),
    "-map",
    "[aout]",
    outputPath,
  ]);

  return outputPath;
}

export function resolveMusicFilePath(projectRoot: string, relativePath: string): string {
  return path.join(projectRoot, relativePath);
}
