import type { Word } from "../types.js";
import type { ScriptSentence } from "./types.js";

const SENTENCE_END = /[.!?]$/;
const GAP_BREAK_SEC = 0.7;

/** Groups word-level transcript timestamps into sentences — the unit the
 * graphics planner reasons about, since a single sentence is what "script-first"
 * (spec section 30) means in practice. */
export function segmentSentences(words: Word[]): ScriptSentence[] {
  const sentences: ScriptSentence[] = [];
  let current: Word[] = [];

  const flush = () => {
    if (current.length === 0) return;
    sentences.push({
      text: current.map((w) => w.word).join(" ").replace(/\s+([,.!?])/g, "$1"),
      start: current[0].start,
      end: current[current.length - 1].end,
      words: current,
    });
    current = [];
  };

  for (let i = 0; i < words.length; i++) {
    current.push(words[i]);
    const next = words[i + 1];
    const endsSentence = SENTENCE_END.test(words[i].word.trim());
    const bigGap = next && next.start - words[i].end > GAP_BREAK_SEC;
    if (endsSentence || bigGap || !next) flush();
  }
  flush();
  return sentences;
}
