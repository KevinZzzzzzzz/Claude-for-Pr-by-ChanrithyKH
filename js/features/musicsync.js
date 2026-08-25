/**
 * Music Sync: real (if simple) energy-based onset/beat detection, run
 * locally in the UXP panel's Web Audio context on an exported/picked audio
 * file — no external service needed. This is a low-pass filtered energy
 * envelope with adaptive peak-picking, the same family of technique as
 * classic beat-detector algorithms; it's good enough for "cut roughly on the
 * beat", not broadcast-grade tempo tracking.
 */

async function decode(blob) {
  const arrayBuffer = await blob.arrayBuffer();
  const ctx = new (window.OfflineAudioContext ? window.AudioContext : window.webkitAudioContext)();
  const buffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
  ctx.close?.();
  return buffer;
}

function lowPassEnergyEnvelope(buffer, { windowSize = 1024, hop = 512 } = {}) {
  const data = buffer.getChannelData(0);
  const sampleRate = buffer.sampleRate;
  const envelope = [];
  for (let i = 0; i + windowSize < data.length; i += hop) {
    let sum = 0;
    for (let j = 0; j < windowSize; j += 1) sum += data[i + j] * data[i + j];
    envelope.push({ t: i / sampleRate, energy: Math.sqrt(sum / windowSize) });
  }
  return envelope;
}

/** Adaptive-threshold peak picking: a beat is a local energy peak that clears a rolling average by a margin. */
function pickPeaks(envelope, { historySeconds = 1.0, sensitivity = 1.3, minGapSeconds = 0.25 } = {}) {
  const peaks = [];
  let lastPeakT = -Infinity;

  for (let i = 0; i < envelope.length; i += 1) {
    const { t, energy } = envelope[i];
    const windowStart = t - historySeconds;
    let sum = 0;
    let count = 0;
    for (let j = i; j >= 0 && envelope[j].t >= windowStart; j -= 1) {
      sum += envelope[j].energy;
      count += 1;
    }
    const localAvg = count ? sum / count : 0;
    const isLocalMax =
      (i === 0 || envelope[i - 1].energy <= energy) && (i === envelope.length - 1 || envelope[i + 1].energy <= energy);

    if (isLocalMax && energy > localAvg * sensitivity && t - lastPeakT >= minGapSeconds) {
      peaks.push(t);
      lastPeakT = t;
    }
  }
  return peaks;
}

/** Estimate tempo (BPM) from inter-beat intervals via a simple histogram over plausible tempo range. */
function estimateTempo(beatTimes) {
  if (beatTimes.length < 4) return null;
  const intervals = [];
  for (let i = 1; i < beatTimes.length; i += 1) intervals.push(beatTimes[i] - beatTimes[i - 1]);

  const buckets = {};
  for (const interval of intervals) {
    const bpm = Math.round(60 / interval);
    if (bpm < 60 || bpm > 200) continue;
    buckets[bpm] = (buckets[bpm] || 0) + 1;
  }
  const best = Object.entries(buckets).sort((a, b) => b[1] - a[1])[0];
  return best ? Number(best[0]) : null;
}

/** blob: audio file for the music clip (exported track or a picked file). Returns { beats: [seconds], bpm }. */
export async function detectBeats(blob, options) {
  const buffer = await decode(blob);
  const envelope = lowPassEnergyEnvelope(buffer);
  const beats = pickPeaks(envelope, options);
  const bpm = estimateTempo(beats);
  return { beats, bpm, durationSeconds: buffer.duration };
}

export default { detectBeats };
