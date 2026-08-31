import type { Transcript } from "../types.js";

export interface TranscriptionProvider {
  id: string;
  transcribe(audioPath: string, sourceFileId: string): Promise<Transcript>;
}
