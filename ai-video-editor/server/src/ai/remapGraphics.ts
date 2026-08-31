import type { GraphicSpec } from "../types.js";
import { buildTimeMapper, type Segment } from "../editing/timelineMap.js";

/** Graphics are planned against the raw transcript's timestamps; once the
 * rough cut removes footage, every graphic after a cut needs to shift left
 * to stay in sync with its narration. Graphics that land inside a removed
 * chunk (the sentence that motivated them got cut) are dropped instead of
 * shown floating over unrelated footage. */
export function remapGraphicsToFinalTimeline(graphics: GraphicSpec[], keepSegments: Segment[]): GraphicSpec[] {
  const mapTime = buildTimeMapper(keepSegments);
  const remapped: GraphicSpec[] = [];
  for (const g of graphics) {
    const start = mapTime(g.start);
    const end = mapTime(g.end);
    if (start === null || end === null || end <= start) continue;
    remapped.push({ ...g, start, end });
  }
  return remapped;
}
