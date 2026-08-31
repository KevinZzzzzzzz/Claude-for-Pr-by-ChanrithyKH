// Shells out to WhisperX (preferred, gives word-level timestamps + optional
// speaker diarization) or falls back to plain `whisper` with
// --word_timestamps True. Both write a .json file next to the audio which we
// parse into our Transcript shape.
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import type { Transcript, Word } from "../types.js";
import type { TranscriptionProvider } from "./provider.js";

function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: "inherit" });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited with code ${code}`))));
  });
}

async function which(cmd: string): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(cmd, ["--help"], { stdio: "ignore" });
    child.on("error", () => resolve(false));
    child.on("close", (code) => resolve(code === 0 || code === null));
  });
}

export const whisperXProvider: TranscriptionProvider = {
  id: "whisperx",
  async transcribe(audioPath, sourceFileId) {
    const hasWhisperX = await which("whisperx");
    const outDir = path.dirname(audioPath);
    const base = path.basename(audioPath, path.extname(audioPath));

    if (hasWhisperX) {
      await run("whisperx", [audioPath, "--output_dir", outDir, "--output_format", "json", "--model", "small"]);
      const raw = JSON.parse(await fs.readFile(path.join(outDir, `${base}.json`), "utf-8"));
      const words: Word[] = (raw.word_segments || []).map((w: any) => ({
        word: String(w.word ?? "").trim(),
        start: Number(w.start ?? 0),
        end: Number(w.end ?? 0),
        confidence: Number(w.score ?? 0.9),
        speaker: w.speaker,
      }));
      return {
        sourceFileId,
        engine: "whisperx",
        language: raw.language ?? "en",
        words,
        generatedAt: new Date().toISOString(),
      };
    }

    const hasWhisper = await which("whisper");
    if (!hasWhisper) {
      throw new Error("Neither whisperx nor whisper is installed.");
    }
    await run("whisper", [audioPath, "--output_dir", outDir, "--output_format", "json", "--word_timestamps", "True"]);
    const raw = JSON.parse(await fs.readFile(path.join(outDir, `${base}.json`), "utf-8"));
    const words: Word[] = [];
    for (const seg of raw.segments || []) {
      for (const w of seg.words || []) {
        words.push({
          word: String(w.word ?? "").trim(),
          start: Number(w.start ?? 0),
          end: Number(w.end ?? 0),
          confidence: Number(w.probability ?? 0.9),
        });
      }
    }
    return {
      sourceFileId,
      engine: "whisper",
      language: raw.language ?? "en",
      words,
      generatedAt: new Date().toISOString(),
    };
  },
};
