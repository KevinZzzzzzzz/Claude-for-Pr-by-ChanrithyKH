import { whisperXProvider } from "./whisperProvider.js";
import { mockProvider } from "./mockProvider.js";
import type { Transcript } from "../types.js";

export async function transcribeWithBestAvailable(audioPath: string, sourceFileId: string): Promise<Transcript> {
  try {
    return await whisperXProvider.transcribe(audioPath, sourceFileId);
  } catch {
    return mockProvider.transcribe(audioPath, sourceFileId);
  }
}
