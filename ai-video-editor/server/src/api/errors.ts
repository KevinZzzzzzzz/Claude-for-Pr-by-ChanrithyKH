// Spec section 34: never surface a raw stack trace or "exited with code 1"
// to the user. Every route handler funnels errors through this so the UI
// always gets a plain-language message plus the technical detail tucked
// away for "View Details".
import { FfmpegMissingError } from "../media/ffmpeg.js";

export function friendlyError(err: unknown): { message: string; details: string; retryable: boolean } {
  const raw = err instanceof Error ? err.message : String(err);
  if (err instanceof FfmpegMissingError) {
    return { message: err.message, details: raw, retryable: false };
  }
  if (/exited with code/i.test(raw)) {
    return {
      message: "We couldn't process this section — the underlying render step failed. You can retry, or check the details below.",
      details: raw,
      retryable: true,
    };
  }
  if (/ENOENT/.test(raw)) {
    return { message: "A required file is missing on disk. It may have been moved or deleted outside the app.", details: raw, retryable: false };
  }
  return { message: raw, details: raw, retryable: true };
}
