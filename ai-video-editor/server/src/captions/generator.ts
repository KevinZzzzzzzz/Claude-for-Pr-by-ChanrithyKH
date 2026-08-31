// Groups the existing word-level transcript into caption cues (spec section
// 16: "Do NOT transcribe again"). Timestamps are remapped onto the final,
// cut-together timeline via buildTimeMapper so captions line up after the
// rough cut removes silence/fillers.
import { v4 as uuid } from "uuid";
import type { CaptionCue, CaptionPreset, Word } from "../types.js";
import { buildTimeMapper, type Segment } from "../editing/timelineMap.js";

export function generateCaptionCues(words: Word[], keepSegments: Segment[], preset: CaptionPreset): CaptionCue[] {
  const mapTime = buildTimeMapper(keepSegments);
  const cues: CaptionCue[] = [];
  let current: Array<{ word: string; start: number; end: number }> = [];
  let currentChars = 0;

  const flush = () => {
    if (current.length === 0) return;
    cues.push({
      id: uuid(),
      start: current[0].start,
      end: current[current.length - 1].end,
      words: current.map((w) => ({ word: w.word, start: w.start, end: w.end })),
      locked: false,
    });
    current = [];
    currentChars = 0;
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const start = mapTime(w.start);
    const end = mapTime(w.end);
    if (start === null || end === null) continue; // this word was cut out

    const wouldOverflow = currentChars + w.word.length + 1 > preset.maxCharsPerLine;
    const bigGap = current.length > 0 && start - current[current.length - 1].end > 0.5;
    if (wouldOverflow || bigGap) flush();

    current.push({ word: w.word, start, end });
    currentChars += w.word.length + 1;

    if (/[.!?]$/.test(w.word.trim()) && preset.animation !== "none") flush();
  }
  flush();

  return cues;
}
