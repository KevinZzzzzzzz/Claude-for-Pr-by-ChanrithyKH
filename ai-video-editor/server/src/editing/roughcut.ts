// The AI rough-cut engine (spec section 6-7). Rule-based signal detection
// (silence, fillers, stutters, repeated phrases) that produces an editable
// cut list. An optional AI refinement hook can re-rank/adjust the list —
// wired in from editing/nlEditor.ts once an AI provider is configured — but
// the engine works fully offline without one.
import { v4 as uuid } from "uuid";
import { detectSilence } from "../media/ffmpeg.js";
import type { CutOp, RoughCutResult, Transcript, Word } from "../types.js";

const FILLER_WORDS = new Set([
  "um",
  "uh",
  "umm",
  "uhh",
  "erm",
  "hmm",
  "like",
  "youknow",
  "sort of",
  "kind of",
  "i mean",
  "you know",
  "basically",
  "actually",
  "literally",
  "so yeah",
]);

const LONG_PAUSE_THRESHOLD = 1.1; // seconds — anything shorter is a natural breath
const NATURAL_PAUSE_KEEP = 0.35; // seconds of pause we always leave behind
const REPEAT_WINDOW_SEC = 20; // look this far back for repeated phrasing
const NGRAM_SIZE = 4;

function norm(w: string): string {
  return w.toLowerCase().replace(/[^a-z0-9']/g, "");
}

function mkCut(start: number, end: number, reason: CutOp["reason"], source: CutOp["source"] = "ai"): CutOp {
  return { id: uuid(), start: Math.max(0, start), end: Math.max(start, end), action: "remove", reason, locked: false, source };
}

function detectFillerCuts(words: Word[]): CutOp[] {
  const cuts: CutOp[] = [];
  for (const w of words) {
    const n = norm(w.word);
    if (FILLER_WORDS.has(n)) {
      cuts.push(mkCut(w.start, w.end + 0.08, "filler word"));
    }
  }
  return cuts;
}

function detectStutterCuts(words: Word[]): CutOp[] {
  const cuts: CutOp[] = [];
  for (let i = 1; i < words.length; i++) {
    const prev = norm(words[i - 1].word);
    const cur = norm(words[i].word);
    if (prev && prev === cur && words[i].start - words[i - 1].end < 0.6) {
      // keep the *last* repetition (closest to how the speaker actually
      // finished the word), remove the earlier stutter.
      cuts.push(mkCut(words[i - 1].start, words[i - 1].end, "stutter"));
    }
  }
  return cuts;
}

function detectRepeatedPhraseCuts(words: Word[]): CutOp[] {
  const cuts: CutOp[] = [];
  const seen: Array<{ ngram: string; start: number; end: number; time: number }> = [];
  for (let i = 0; i + NGRAM_SIZE <= words.length; i++) {
    const slice = words.slice(i, i + NGRAM_SIZE);
    const ngram = slice.map((w) => norm(w.word)).join(" ");
    if (!ngram.trim()) continue;
    const time = slice[0].start;
    const match = [...seen].reverse().find((s) => s.ngram === ngram && time - s.time < REPEAT_WINDOW_SEC);
    if (match) {
      // an earlier, near-identical phrase exists shortly before this one —
      // the speaker likely restarted the sentence. Remove the *earlier*
      // attempt (a false start) and keep this cleaner retake.
      cuts.push(mkCut(match.start, match.end, "repeated sentence"));
    }
    seen.push({ ngram, start: slice[0].start, end: slice[slice.length - 1].end, time });
  }
  return cuts;
}

function dedupeCuts(cuts: CutOp[]): CutOp[] {
  const sorted = [...cuts].sort((a, b) => a.start - b.start);
  const merged: CutOp[] = [];
  for (const c of sorted) {
    const last = merged[merged.length - 1];
    if (last && c.start <= last.end + 0.02) {
      last.end = Math.max(last.end, c.end);
    } else {
      merged.push({ ...c });
    }
  }
  return merged;
}

export async function buildRoughCut(
  transcript: Transcript,
  audioPath: string,
  rawDurationSec: number
): Promise<RoughCutResult> {
  const words = transcript.words;
  const silenceGaps = await detectSilence(audioPath).catch(() => [] as Array<{ start: number; end: number }>);

  const cuts: CutOp[] = [
    ...detectFillerCuts(words),
    ...detectStutterCuts(words),
    ...detectRepeatedPhraseCuts(words),
  ];

  for (const gap of silenceGaps) {
    const duration = gap.end - gap.start;
    if (duration > LONG_PAUSE_THRESHOLD) {
      cuts.push(mkCut(gap.start + NATURAL_PAUSE_KEEP, gap.end, "long silence"));
    }
  }

  // also catch gaps between transcript words even if silencedetect (which
  // runs on the raw audio, and can be unavailable) missed them
  for (let i = 1; i < words.length; i++) {
    const gap = words[i].start - words[i - 1].end;
    if (gap > LONG_PAUSE_THRESHOLD) {
      cuts.push(mkCut(words[i - 1].end + NATURAL_PAUSE_KEEP, words[i].start, "awkward pause"));
    }
  }

  const merged = dedupeCuts(cuts);
  const removedDuration = merged.reduce((sum, c) => sum + (c.end - c.start), 0);

  return {
    sourceFileId: transcript.sourceFileId,
    rawDurationSec,
    cutDurationSec: Math.max(0, rawDurationSec - removedDuration),
    cuts: merged,
    generatedAt: new Date().toISOString(),
  };
}

export function recomputeCutDuration(result: RoughCutResult): RoughCutResult {
  const removed = result.cuts
    .filter((c) => c.action === "remove")
    .reduce((sum, c) => sum + (c.end - c.start), 0);
  result.cutDurationSec = Math.max(0, result.rawDurationSec - removed);
  return result;
}

/** The inverse of the cut list: contiguous spans of footage to actually keep. */
export function keepSegments(result: RoughCutResult): Array<{ start: number; end: number }> {
  const removes = result.cuts
    .filter((c) => c.action === "remove")
    .sort((a, b) => a.start - b.start);
  const segments: Array<{ start: number; end: number }> = [];
  let cursor = 0;
  for (const r of removes) {
    if (r.start > cursor) segments.push({ start: cursor, end: r.start });
    cursor = Math.max(cursor, r.end);
  }
  if (cursor < result.rawDurationSec) segments.push({ start: cursor, end: result.rawDurationSec });
  return segments.filter((s) => s.end - s.start > 0.01);
}
