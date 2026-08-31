import type { CaptionPreset } from "../types.js";

// Spec section 17.
export const CAPTION_PRESETS: CaptionPreset[] = [
  {
    id: "short-form",
    name: "Short Form",
    font: "'Poppins', Arial, sans-serif",
    size: 64,
    weight: 800,
    position: "center",
    background: false,
    outline: true,
    shadow: true,
    animation: "word-by-word",
    highlightColor: "#ffe600",
    maxCharsPerLine: 18,
    safeMarginPct: 10,
  },
  {
    id: "tiktok-raw",
    name: "TikTok Raw",
    font: "'Arial Black', sans-serif",
    size: 72,
    weight: 900,
    position: "bottom",
    background: false,
    outline: true,
    shadow: false,
    animation: "word-by-word",
    highlightColor: "#39ff14",
    maxCharsPerLine: 14,
    safeMarginPct: 12,
  },
  {
    id: "explainer",
    name: "Explainer",
    font: "'Inter', sans-serif",
    size: 44,
    weight: 700,
    position: "bottom",
    background: true,
    outline: false,
    shadow: true,
    animation: "phrase",
    highlightColor: "#4f7cff",
    maxCharsPerLine: 34,
    safeMarginPct: 8,
  },
  {
    id: "clean",
    name: "Clean",
    font: "'Helvetica Neue', Arial, sans-serif",
    size: 38,
    weight: 500,
    position: "bottom",
    background: true,
    outline: false,
    shadow: false,
    animation: "none",
    highlightColor: "#ffffff",
    maxCharsPerLine: 42,
    safeMarginPct: 6,
  },
];

export function getCaptionPreset(id: string): CaptionPreset {
  return CAPTION_PRESETS.find((c) => c.id === id) ?? CAPTION_PRESETS[0];
}
