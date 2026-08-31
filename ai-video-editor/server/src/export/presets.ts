import type { ExportPreset } from "../types.js";

// Spec section 19-20.
export const EXPORT_PRESETS: ExportPreset[] = [
  { id: "youtube-1080p", name: "YouTube 1080p", aspect: "16:9", width: 1920, height: 1080, fps: 30, codec: "h264", videoBitrateK: 12000, audioBitrateK: 192 },
  { id: "youtube-4k", name: "YouTube 4K", aspect: "16:9", width: 3840, height: 2160, fps: 30, codec: "h265", videoBitrateK: 40000, audioBitrateK: 192 },
  { id: "youtube-shorts", name: "YouTube Shorts", aspect: "9:16", width: 1080, height: 1920, fps: 30, codec: "h264", videoBitrateK: 10000, audioBitrateK: 192 },
  { id: "tiktok", name: "TikTok", aspect: "9:16", width: 1080, height: 1920, fps: 30, codec: "h264", videoBitrateK: 8000, audioBitrateK: 192 },
  { id: "instagram-reels", name: "Instagram Reels", aspect: "9:16", width: 1080, height: 1920, fps: 30, codec: "h264", videoBitrateK: 8000, audioBitrateK: 192 },
  { id: "custom", name: "Custom", aspect: "custom", width: 1920, height: 1080, fps: 30, codec: "h264", videoBitrateK: 12000, audioBitrateK: 192 },
];

export function getExportPreset(id: string): ExportPreset {
  return EXPORT_PRESETS.find((p) => p.id === id) ?? EXPORT_PRESETS[0];
}

export const FORMAT_PRESETS = {
  "short-form-explainer": {
    name: "Short-Form Explainer",
    layout: "graphics-top / captions-mid / speaker-bottom",
    exportPresetId: "youtube-shorts",
    captionPresetId: "short-form",
    stylePresetId: "explainer",
  },
  "raw-social": {
    name: "Raw Social",
    layout: "hook -> raw video -> dynamic captions -> light graphics",
    exportPresetId: "tiktok",
    captionPresetId: "tiktok-raw",
    stylePresetId: "social",
  },
  "long-form-youtube": {
    name: "Long-Form YouTube",
    layout: "full-screen video, motion graphics, occasional captions",
    exportPresetId: "youtube-1080p",
    captionPresetId: "clean",
    stylePresetId: "documentary",
  },
} as const;
