import type { GraphicPosition } from "../types.js";

// Each graphic is rendered into its own transparent "card canvas" sized to
// its position, then composited (export/compositor.ts) onto the real frame
// at the right place and time. Keeping the render canvas small (vs. the
// full output frame) is what makes localized/incremental rendering fast.
export function canvasSizeForPosition(position: GraphicPosition): { width: number; height: number } {
  switch (position) {
    case "full":
      return { width: 1080, height: 1920 };
    case "center":
      return { width: 960, height: 600 };
    case "top":
    case "bottom":
      return { width: 1080, height: 420 };
    default:
      return { width: 720, height: 460 };
  }
}
