// Deterministic fallback used only when no real transcription engine is
// installed. It lets the rest of the pipeline (rough-cut, graphics,
// captions) be exercised end-to-end, but every word carries confidence 0
// and the transcript is clearly labeled "mock" so the UI can warn the user
// this is a placeholder, not a real transcript of their footage.
import { probeMedia } from "../media/ffmpeg.js";
import type { Transcript, Word } from "../types.js";
import type { TranscriptionProvider } from "./provider.js";

const PLACEHOLDER_SENTENCES = [
  "This video that you're watching right now was edited automatically.",
  "The system removed the dead space and the filler words for you.",
  "Every graphic you will see is tied to a specific moment in this script.",
  "Install WhisperX to replace this placeholder with a real transcript.",
];

export const mockProvider: TranscriptionProvider = {
  id: "mock",
  async transcribe(audioPath, sourceFileId) {
    let durationSec = 30;
    try {
      const probe = await probeMedia(audioPath);
      durationSec = probe.durationSec || 30;
    } catch {
      // ffmpeg missing too — just use the default duration.
    }

    const wordsPerSecond = 2.3;
    const totalWords = Math.max(4, Math.round(durationSec * wordsPerSecond));
    const bank = PLACEHOLDER_SENTENCES.join(" ").split(" ");
    const words: Word[] = [];
    let t = 0;
    for (let i = 0; i < totalWords; i++) {
      const word = bank[i % bank.length];
      const wordDuration = word.length / 12 + 0.15; // rough speaking-rate model
      // sprinkle in short pauses so the rough-cut engine has silence to find
      if (i > 0 && i % 17 === 0) t += 0.9;
      words.push({ word, start: t, end: t + wordDuration, confidence: 0 });
      t += wordDuration + 0.06;
    }

    return {
      sourceFileId,
      engine: "mock",
      language: "en",
      words,
      generatedAt: new Date().toISOString(),
    };
  },
};
