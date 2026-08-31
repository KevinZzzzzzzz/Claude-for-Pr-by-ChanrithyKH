// Maps a timestamp in the *raw* source footage onto its position in the
// *final*, cut-together timeline. Every downstream consumer of word
// timestamps (captions, graphics sync) needs this, since the rough cut
// removes chunks of time and everything after a removed chunk shifts left.
export interface Segment {
  start: number;
  end: number;
}

export function buildTimeMapper(keepSegments: Segment[]) {
  const sorted = [...keepSegments].sort((a, b) => a.start - b.start);
  let cursor = 0;
  const table = sorted.map((seg) => {
    const entry = { rawStart: seg.start, rawEnd: seg.end, finalStart: cursor };
    cursor += seg.end - seg.start;
    return entry;
  });

  return function mapTime(rawT: number): number | null {
    for (const seg of table) {
      if (rawT >= seg.rawStart && rawT <= seg.rawEnd) {
        return seg.finalStart + (rawT - seg.rawStart);
      }
    }
    return null; // falls inside a removed section
  };
}
