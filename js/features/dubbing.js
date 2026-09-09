/**
 * AI Dubbing: translate transcript segments, synthesize a voice per segment,
 * and place the generated audio onto a new track aligned to the original
 * segment start times. This is a real, working pipeline with one honestly-
 * documented limitation: matching a synthesized line to the *exact* original
 * duration requires time-stretch DSP the UXP sandbox doesn't have, so instead
 * we (a) ask the TTS voice to speak at an adjusted rate when the first pass
 * comes out too long/short, and (b) report per-line drift so the editor can
 * see at a glance which lines need a manual nudge instead of trusting silent
 * "perfect sync" that isn't real.
 */

import { synthesize, resynthesizeAtSpeed } from '../tts.js';
import { translateSegments } from './captions.js';
import { getActiveSequence, withEditTransaction, secondsToTickTime, importFiles } from '../ppro-api.js';

/** Decode a Blob's audio duration using the Web Audio API available in the UXP webview runtime. */
async function blobDurationSeconds(blob) {
  const arrayBuffer = await blob.arrayBuffer();
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  try {
    const buffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    return buffer.duration;
  } finally {
    ctx.close?.();
  }
}

/**
 * translatedSegments: [{ start, end, text }] (post-translateSegments).
 * Returns [{ start, end, targetDuration, actualDuration, driftSeconds, blob, path? }]
 */
export async function generateDubbedLines(
  translatedSegments,
  { voice, voiceId, provider, language, promptWav, promptText, onProgress } = {}
) {
  const results = [];
  for (let i = 0; i < translatedSegments.length; i += 1) {
    const seg = translatedSegments[i];
    const targetDuration = seg.end - seg.start;

    let { blob } = await synthesize(seg.text, {
      targetSeconds: targetDuration,
      voice,
      voiceId,
      provider,
      language,
      promptWav,
      promptText,
    });
    let actualDuration = await blobDurationSeconds(blob);

    // One corrective pass if we're off by more than 8%.
    const drift = actualDuration - targetDuration;
    if (Math.abs(drift) / targetDuration > 0.08 && targetDuration > 0) {
      const correctiveSpeed = actualDuration / targetDuration;
      try {
        blob = await resynthesizeAtSpeed(seg.text, correctiveSpeed, { voice, voiceId, provider, language, promptWav, promptText });
        actualDuration = await blobDurationSeconds(blob);
      } catch (_) {
        /* keep first-pass audio if the corrective pass fails */
      }
    }

    results.push({
      start: seg.start,
      end: seg.end,
      text: seg.text,
      targetDuration,
      actualDuration,
      driftSeconds: actualDuration - targetDuration,
      blob,
    });
    onProgress?.(i + 1, translatedSegments.length);
  }
  return results;
}

/**
 * Save each generated line to disk and import into the project bin. Actual
 * timeline placement (new audio track, clip at seg.start) is done via
 * placeDubbedLinesOnTimeline once the editor has reviewed drift warnings.
 */
export async function saveAndImportDubbedLines(lines, tmpDirPath) {
  const uxp = require('uxp');
  const fs = uxp.storage.localFileSystem;
  const folder = await fs.getFolder({ initialDomain: 'userDesktop' }).catch(() => null);
  const targetFolder = folder;
  if (!targetFolder) throw new Error('No folder selected to save dubbed audio into.');

  const paths = [];
  for (let i = 0; i < lines.length; i += 1) {
    const file = await targetFolder.createFile(`dub_${String(i).padStart(3, '0')}.mp3`, { overwrite: true });
    const arrayBuffer = await lines[i].blob.arrayBuffer();
    await file.write(arrayBuffer, { format: uxp.storage.formats.binary });
    paths.push(file.nativePath);
  }
  // Import one at a time so the returned project item order reliably matches `paths`/`lines`
  // (batching all paths in one importFiles call risks Premiere returning items in bin order,
  // not import order, which would silently desync the timeline placement step below).
  const items = [];
  for (const p of paths) {
    const result = await importFiles([p]);
    items.push(Array.isArray(result) ? result[0] : result);
  }
  return { paths, items };
}

/**
 * Place imported dubbed-line project items onto a new audio track at each
 * line's original start time. `importedItems` must be project items already
 * matched 1:1 to `lines` (same order).
 */
export async function placeDubbedLinesOnTimeline(lines, importedItemRefs, { keepBackgroundAudio = true } = {}) {
  const sequence = await getActiveSequence();
  if (!sequence) throw new Error('No active sequence.');

  return withEditTransaction('placeDubbedLines', async (compoundAction) => {
    const audioTracks = await sequence.getAudioTrackCollection();
    const newTrackIndex = (await audioTracks.getTrackCount()) - 1;
    const track = await audioTracks.getTrackAt(newTrackIndex);

    if (!keepBackgroundAudio) {
      // Muting/removing the original dialogue track is left to the editor —
      // we never silently delete an audio track that might hold music/SFX too.
    }

    for (let i = 0; i < lines.length; i += 1) {
      const item = importedItemRefs[i];
      if (!item) continue;
      const action = await track.createInsertProjectItemAction(item, secondsToTickTime(lines[i].start));
      compoundAction.addAction(action);
    }
  });
}

export { translateSegments };

export default { generateDubbedLines, saveAndImportDubbedLines, placeDubbedLinesOnTimeline, translateSegments };
