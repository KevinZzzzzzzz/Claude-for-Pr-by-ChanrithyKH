// Builds the video-side filter_complex that layers rendered graphics and
// burned-in captions onto the base cut, then scales/crops to the export
// preset's frame. This is deliberately a single ffmpeg pass over the video
// stream only (audio is mixed and muxed separately in exporter.ts).
import path from "node:path";
import { runFfmpeg } from "../media/ffmpeg.js";
import { canvasSizeForPosition } from "../graphics/canvas.js";
import type { ExportPreset, GraphicSpec } from "../types.js";

function overlayXY(position: GraphicSpec["position"], outW: number, outH: number, gW: number, gH: number) {
  const margin = Math.round(outW * 0.04);
  switch (position) {
    case "full":
      return { x: 0, y: 0 };
    case "top":
      return { x: `(${outW}-${gW})/2`, y: margin };
    case "bottom":
      return { x: `(${outW}-${gW})/2`, y: outH - gH - margin };
    case "center":
      return { x: `(${outW}-${gW})/2`, y: `(${outH}-${gH})/2` };
    case "top-left":
      return { x: margin, y: margin };
    case "top-right":
      return { x: outW - gW - margin, y: margin };
    case "bottom-left":
      return { x: margin, y: outH - gH - margin };
    case "bottom-right":
    default:
      return { x: outW - gW - margin, y: outH - gH - margin };
  }
}

export interface CompositeOptions {
  baseVideoPath: string;
  projectRoot: string;
  graphics: GraphicSpec[];
  assPath?: string;
  preset: ExportPreset;
  outputPath: string;
}

export async function renderComposite(opts: CompositeOptions): Promise<void> {
  const { baseVideoPath, projectRoot, graphics, assPath, preset, outputPath } = opts;
  const renderable = graphics.filter((g) => g.status === "generated" && g.renderPath);

  const inputs: string[] = ["-i", baseVideoPath];
  const filterParts: string[] = [];
  let current = "[0:v]scale=" + `${preset.width}:${preset.height}:force_original_aspect_ratio=increase,crop=${preset.width}:${preset.height},fps=${preset.fps}[base]`;
  filterParts.push(current);
  let lastLabel = "base";

  renderable.forEach((g, i) => {
    const inputIdx = i + 1;
    inputs.push("-i", path.join(projectRoot, g.renderPath!));
    const canvas = canvasSizeForPosition(g.position);
    const targetW = g.position === "full" ? preset.width : Math.round(preset.width * 0.44);
    const targetH = g.position === "full" ? preset.height : Math.round(targetW * (canvas.height / canvas.width));
    const scaledLabel = `gs${i}`;
    filterParts.push(`[${inputIdx}:v]scale=${targetW}:${targetH}[${scaledLabel}]`);
    const { x, y } = overlayXY(g.position, preset.width, preset.height, targetW, targetH);
    const nextLabel = `ov${i}`;
    filterParts.push(
      `[${lastLabel}][${scaledLabel}]overlay=x=${x}:y=${y}:enable='between(t,${g.start.toFixed(3)},${g.end.toFixed(3)})'[${nextLabel}]`
    );
    lastLabel = nextLabel;
  });

  if (assPath) {
    const escaped = assPath.replace(/:/g, "\\:").replace(/'/g, "\\'");
    filterParts.push(`[${lastLabel}]ass='${escaped}'[capped]`);
    lastLabel = "capped";
  }

  await runFfmpeg([
    "-y",
    ...inputs,
    "-filter_complex",
    filterParts.join(";"),
    "-map",
    `[${lastLabel}]`,
    "-an",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "16",
    outputPath,
  ]);
}
