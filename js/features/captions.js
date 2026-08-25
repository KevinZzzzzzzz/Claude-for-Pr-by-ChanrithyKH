/**
 * Captions: SRT export/import always works (universal, no API-drift risk).
 * Native in-app caption track creation is attempted through ppro-api's
 * transaction pattern when the installed Premiere/UXP version exposes it,
 * and falls back to "export .srt, import via File > Import" which is a
 * guaranteed-to-work two-click path in current Premiere either way.
 */

import { segmentsToSrt, parseSrt, saveTextFile } from '../utils.js';
import { getActiveSequence, withEditTransaction, importFiles, isInsidePremiere } from '../ppro-api.js';
import { translateCaptions as translateWithClaude } from '../claude-client.js';

export function segmentsFromTranscript(transcript) {
  return transcript.segments.map((s) => ({ start: s.start, end: s.end, text: s.text }));
}

export async function exportSrt(segments, filename = 'captions.srt') {
  const srt = segmentsToSrt(segments);
  const path = await saveTextFile(filename, srt);
  return { srt, path };
}

export function importSrt(srtText) {
  return parseSrt(srtText);
}

/**
 * Attempt to create a native caption track from segments and import it as
 * open/closed captions. If the current premierepro API doesn't expose a
 * caption-track constructor (varies by version), this throws a clear error
 * telling the editor to use the SRT round-trip instead — it never silently
 * no-ops.
 */
export async function createNativeCaptionTrack(segments, { format = 'CC' } = {}) {
  if (!isInsidePremiere()) throw new Error('Not running inside Premiere Pro.');

  return withEditTransaction('createCaptionTrack', async (compoundAction, project, ppro) => {
    const sequence = await getActiveSequence();
    if (!sequence.createCaptionTrack && !sequence.getCaptionTrackCollection) {
      throw new Error(
        'This Premiere version does not expose caption-track scripting yet. Use "Export SRT" below, then File > Import the .srt and Premiere will build the caption track natively.'
      );
    }
    const captionTracks = await sequence.getCaptionTrackCollection();
    const track = await captionTracks.createCaptionTrack?.(format);
    for (const seg of segments) {
      const action = await track.createAddCaptionAction(
        ppro.TickTime.createWithSeconds(seg.start),
        ppro.TickTime.createWithSeconds(seg.end),
        seg.text,
        seg.speaker || ''
      );
      compoundAction.addAction(action);
    }
  });
}

/** Translate caption segments with Claude and return a new segments array (same timing, translated text). */
export async function translateSegments(segments, targetLanguage) {
  const translations = await translateWithClaude({ segments, targetLanguage });
  return segments.map((seg, i) => ({ ...seg, text: translations[i] ?? seg.text }));
}

/**
 * Import an .srt back into the project as a sidecar file the editor can drag
 * onto the timeline, when native caption creation isn't available. This is
 * the safe universal path: write the file, then hand it to Premiere's own
 * (well-tested) SRT importer via project.importFiles.
 */
export async function importSrtAsProjectItem(srtText, filenameHint = 'captions.srt') {
  const path = await saveTextFile(filenameHint, srtText);
  if (!path) throw new Error('No file was saved (save dialog cancelled).');
  await importFiles([path]);
  return path;
}

export default {
  segmentsFromTranscript,
  exportSrt,
  importSrt,
  createNativeCaptionTrack,
  translateSegments,
  importSrtAsProjectItem,
};
