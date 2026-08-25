/**
 * Silence / dead-air / filler-word detection and removal, all driven off the
 * word-level transcript timing rather than raw waveform analysis — that's
 * enough to implement "AI Auto Cut" faithfully without needing an audio DSP
 * pipeline the UXP sandbox doesn't have.
 */

import { getSettings } from '../settings.js';
import { rippleDeleteRanges } from '../ppro-api.js';

/** Gaps between consecutive words that are >= minSilenceMs, trimmed to keep minPauseKeepMs of natural pause. */
export function detectSilences(words, opts = {}) {
  const { minSilenceMs, minPauseKeepMs } = { ...getSettings(), ...opts };
  const minSilence = minSilenceMs / 1000;
  const keep = minPauseKeepMs / 1000;
  const silences = [];

  for (let i = 0; i < words.length - 1; i += 1) {
    const gap = words[i + 1].start - words[i].end;
    if (gap >= minSilence) {
      silences.push({
        start: words[i].end + keep / 2,
        end: words[i + 1].start - keep / 2,
        gapSeconds: gap,
        afterWord: words[i].word,
        beforeWord: words[i + 1].word,
      });
    }
  }
  return silences.filter((s) => s.end > s.start);
}

/** Leading/trailing silence at the very start/end of the sequence, if the transcript's first/last word isn't at t=0. */
export function detectHeadTailSilence(words, sequenceDurationSeconds, opts = {}) {
  const { minSilenceMs } = { ...getSettings(), ...opts };
  const minSilence = minSilenceMs / 1000;
  const out = [];
  if (words.length && words[0].start >= minSilence) {
    out.push({ start: 0, end: words[0].start, gapSeconds: words[0].start, afterWord: null, beforeWord: words[0].word });
  }
  if (words.length && sequenceDurationSeconds) {
    const tailGap = sequenceDurationSeconds - words[words.length - 1].end;
    if (tailGap >= minSilence) {
      out.push({
        start: words[words.length - 1].end,
        end: sequenceDurationSeconds,
        gapSeconds: tailGap,
        afterWord: words[words.length - 1].word,
        beforeWord: null,
      });
    }
  }
  return out;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Find filler words/phrases in the word list, matching multi-word phrases like "you know" too. */
export function detectFillerWords(words, opts = {}) {
  const { fillerWords } = { ...getSettings(), ...opts };
  const phrases = [...fillerWords].sort((a, b) => b.split(/\s+/).length - a.split(/\s+/).length);
  const matches = [];
  const normalized = words.map((w) => w.word.toLowerCase().replace(/[^a-z']/g, ''));

  let i = 0;
  while (i < words.length) {
    let matched = null;
    for (const phrase of phrases) {
      const tokens = phrase.toLowerCase().split(/\s+/);
      if (tokens.every((t, k) => normalized[i + k] === t)) {
        matched = tokens;
        break;
      }
    }
    if (matched) {
      matches.push({
        start: words[i].start,
        end: words[i + matched.length - 1].end,
        text: words.slice(i, i + matched.length).map((w) => w.word).join(' '),
      });
      i += matched.length;
    } else {
      i += 1;
    }
  }
  return matches;
}

/** Consecutive sentences/segments that are near-duplicates of each other (re-takes said back to back). */
export function detectRepeatedSentences(segments, similarityFn, threshold = 0.82) {
  const repeats = [];
  for (let i = 1; i < segments.length; i += 1) {
    const sim = similarityFn(segments[i - 1].text, segments[i].text);
    if (sim >= threshold) {
      // Keep the later (usually cleaner) take, flag the earlier one for removal.
      repeats.push({
        start: segments[i - 1].start,
        end: segments[i - 1].end,
        text: segments[i - 1].text,
        duplicateOf: segments[i].text,
        similarity: sim,
      });
    }
  }
  return repeats;
}

/** Merge overlapping/adjacent ranges from any combination of the detectors above into one clean cut list. */
export function mergeRanges(rangeGroups, mergeGapSeconds = 0.05) {
  const all = rangeGroups
    .flat()
    .map((r) => [r.start, r.end])
    .sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [start, end] of all) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1] + mergeGapSeconds) {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  }
  return merged;
}

/** Execute a ripple-delete auto-cut pass. `ranges` is an array of [startSeconds, endSeconds]. */
export async function applyAutoCut(ranges, options) {
  if (!ranges.length) return { cutCount: 0, secondsRemoved: 0 };
  const secondsRemoved = ranges.reduce((sum, [s, e]) => sum + (e - s), 0);
  await rippleDeleteRanges(ranges, options);
  return { cutCount: ranges.length, secondsRemoved };
}

export default {
  detectSilences,
  detectHeadTailSilence,
  detectFillerWords,
  detectRepeatedSentences,
  mergeRanges,
  applyAutoCut,
};
