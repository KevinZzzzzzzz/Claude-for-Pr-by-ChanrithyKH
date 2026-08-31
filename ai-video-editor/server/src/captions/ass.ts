// Builds an .ass subtitle file from caption cues, styled per CaptionPreset,
// which ffmpeg then burns into the export via the `ass` filter. Word-by-word
// animation uses ASS karaoke (\k) tags; phrase mode fades the whole cue in.
import type { CaptionCue, CaptionPreset } from "../types.js";

function hexToAssColor(hex: string): string {
  const h = hex.replace("#", "");
  const r = h.slice(0, 2);
  const g = h.slice(2, 4);
  const b = h.slice(4, 6);
  return `&H00${b}${g}${r}`.toUpperCase();
}

function toAssTime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const cs = Math.round((sec - Math.floor(sec)) * 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function escapeAss(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/{/g, "(").replace(/}/g, ")");
}

const ALIGNMENT: Record<CaptionPreset["position"], number> = {
  top: 8,
  "top-left": 7,
  "top-right": 9,
  bottom: 2,
  "bottom-left": 1,
  "bottom-right": 3,
  center: 5,
  full: 5,
};

export function buildAssSubtitle(cues: CaptionCue[], preset: CaptionPreset, videoWidth: number, videoHeight: number): string {
  const marginV = Math.round((preset.safeMarginPct / 100) * videoHeight);
  const primary = hexToAssColor("#ffffff");
  const highlight = hexToAssColor(preset.highlightColor);
  const outline = preset.outline ? 3 : 0;
  const shadow = preset.shadow ? 2 : 0;
  const borderStyle = preset.background ? 3 : 1;
  const backColor = preset.background ? "&H99000000" : "&H00000000";

  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: ${videoWidth}
PlayResY: ${videoHeight}
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${preset.font.split(",")[0].replace(/['"]/g, "")},${preset.size},${primary},${highlight},&H00000000,${backColor},${preset.weight >= 700 ? -1 : 0},0,${borderStyle},${outline},${shadow},${ALIGNMENT[preset.position] ?? 2},60,60,${marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  const lines = cues.map((cue) => {
    let text: string;
    if (preset.animation === "word-by-word") {
      text = cue.words
        .map((w) => {
          const durCentiseconds = Math.max(1, Math.round((w.end - w.start) * 100));
          return `{\\k${durCentiseconds}}${escapeAss(w.word)} `;
        })
        .join("");
      text = `{\\kf1}${text}`.trim();
    } else {
      text = escapeAss(cue.words.map((w) => w.word).join(" "));
      if (preset.animation === "phrase") text = `{\\fad(120,80)}${text}`;
    }
    return `Dialogue: 0,${toAssTime(cue.start)},${toAssTime(cue.end)},Default,,0,0,0,,${text}`;
  });

  return header + lines.join("\n") + "\n";
}
