/**
 * Adapter around Premiere Pro's UXP scripting surface (the `premierepro` module).
 *
 * Why this file exists: Adobe's UXP API for Premiere is still young and moves fast
 * (method names have shifted across 24.x/25.x betas). Every call that touches the
 * `premierepro` module is funneled through here and wrapped in `safeCall`, so a
 * rename upstream breaks in one place with a readable error instead of failing
 * silently deep inside a feature. If something here throws "no such method",
 * open the Diagnostics tab in the panel (js/ui/diagnostics-panel.js) — it dumps
 * the live method names Premiere actually exposes on Project/Sequence/TrackItem
 * for the version installed, so the fix is a one-line rename.
 */

let ppro = null;
try {
  // eslint-disable-next-line global-require
  ppro = require('premierepro');
} catch (err) {
  // Running outside Premiere (e.g. plain browser preview during UI dev).
  ppro = null;
}

export const isInsidePremiere = () => !!ppro;

async function safeCall(label, fn) {
  try {
    return await fn();
  } catch (err) {
    const message = `[Premiere API] ${label} failed: ${err && err.message ? err.message : err}`;
    console.error(message, err);
    throw new Error(message);
  }
}

/** Convert seconds (float) to a Premiere TickTime. */
export function secondsToTickTime(seconds) {
  if (!ppro) return null;
  // TickTime.createWithSeconds is the documented constructor for time values
  // across the current Project/Sequence/TrackItem APIs.
  return ppro.TickTime.createWithSeconds(seconds);
}

/** Convert a Premiere TickTime (or anything with .seconds/.ticks) back to seconds. */
export function tickTimeToSeconds(tickTime) {
  if (!tickTime) return 0;
  if (typeof tickTime.seconds === 'number') return tickTime.seconds;
  if (typeof tickTime.getSeconds === 'function') return tickTime.getSeconds();
  // Fallback: 254016000000 ticks per second is Premiere's canonical tick rate.
  if (typeof tickTime.ticks === 'string' || typeof tickTime.ticks === 'number') {
    return Number(tickTime.ticks) / 254016000000;
  }
  return 0;
}

export async function getActiveProject() {
  if (!ppro) throw new Error('Not running inside Premiere Pro.');
  return safeCall('getActiveProject', async () => ppro.Project.getActiveProject());
}

export async function getActiveSequence() {
  const project = await getActiveProject();
  return safeCall('getActiveSequence', async () => project.getActiveSequence());
}

/** Read-only snapshot of the active sequence's tracks/items, used by every feature panel. */
export async function readSequenceSnapshot() {
  const project = await getActiveProject();
  const sequence = await project.getActiveSequence();
  if (!sequence) return null;

  return safeCall('readSequenceSnapshot', async () => {
    const snapshot = { name: sequence.name, videoTracks: [], audioTracks: [] };

    const readTracks = async (getTracks, bucket) => {
      const count = await getTracks.getTrackCount();
      for (let i = 0; i < count; i += 1) {
        const track = await getTracks.getTrackAt(i);
        const itemCount = await track.getTrackItemCount();
        const items = [];
        for (let j = 0; j < itemCount; j += 1) {
          const item = await track.getTrackItemAt(j);
          items.push({
            index: j,
            name: await item.getName(),
            start: tickTimeToSeconds(await item.getStartTime()),
            end: tickTimeToSeconds(await item.getEndTime()),
          });
        }
        bucket.push({ index: i, itemCount, items });
      }
    };

    await readTracks(await sequence.getVideoTrackCollection(), snapshot.videoTracks);
    await readTracks(await sequence.getAudioTrackCollection(), snapshot.audioTracks);
    return snapshot;
  });
}

/** Move the playhead / source viewer to a given time in seconds. */
export async function seekPlayhead(seconds) {
  const sequence = await getActiveSequence();
  if (!sequence) throw new Error('No active sequence.');
  return safeCall('seekPlayhead', async () => {
    const time = secondsToTickTime(seconds);
    await sequence.setPlayerPosition(time);
  });
}

/**
 * Every write to the project must go through project.lockedAccess (reads) or
 * project.executeTransaction (writes) in the current API model. This wraps
 * that so feature code just passes a builder function.
 */
export async function withEditTransaction(label, builder) {
  const project = await getActiveProject();
  return safeCall(`transaction:${label}`, async () =>
    project.executeTransaction((compoundAction) => builder(compoundAction, project, ppro), label)
  );
}

/**
 * Ripple-delete a list of [startSeconds, endSeconds] ranges from a track,
 * closing the resulting gaps. Ranges are removed back-to-front so earlier
 * timestamps stay valid while later ones are still being processed.
 */
export async function rippleDeleteRanges(ranges, { trackType = 'video', trackIndex = 0 } = {}) {
  if (!ranges || !ranges.length) return;
  const sequence = await getActiveSequence();
  if (!sequence) throw new Error('No active sequence.');

  const sorted = [...ranges].sort((a, b) => b[0] - a[0]);

  await withEditTransaction('rippleDeleteRanges', async (compoundAction) => {
    const collection =
      trackType === 'audio'
        ? await sequence.getAudioTrackCollection()
        : await sequence.getVideoTrackCollection();
    const track = await collection.getTrackAt(trackIndex);

    for (const [startSec, endSec] of sorted) {
      const start = secondsToTickTime(startSec);
      const end = secondsToTickTime(endSec);
      // createRemoveItemAction(start, end, ripple) — ripple=true closes the gap
      // and shifts everything downstream on this track (and, when the track is
      // linked, its synced audio/video partner) left by (end - start).
      const action = await track.createRemoveItemAction(start, end, true);
      compoundAction.addAction(action);
    }
  });
}

/** Insert a marker at a given time with a name/comment/color. */
export async function addMarker(seconds, { name = '', comment = '', color = 'Red', duration = 0 } = {}) {
  const sequence = await getActiveSequence();
  if (!sequence) throw new Error('No active sequence.');

  return withEditTransaction('addMarker', async (compoundAction) => {
    const markers = await sequence.getMarkers();
    const start = secondsToTickTime(seconds);
    const action = await markers.createAddMarkerAction(start, name, comment, secondsToTickTime(duration));
    compoundAction.addAction(action);
    if (color) {
      // Best-effort: some API versions expose marker color as a separate
      // setter on the created marker object rather than the add-action.
      try {
        const created = await markers.getMarkerAt?.(0);
        if (created && created.setColorByName) await created.setColorByName(color);
      } catch (_) {
        /* color is cosmetic — never fail the whole marker add for this */
      }
    }
  });
}

/** Import one or more files (by absolute path) into the active project's root bin. */
export async function importFiles(paths) {
  const project = await getActiveProject();
  return safeCall('importFiles', async () => project.importFiles(paths));
}

/** List project items in the root bin with basic metadata, for the media browser / B-roll assistant. */
export async function listProjectItems() {
  const project = await getActiveProject();
  return safeCall('listProjectItems', async () => {
    const root = await project.getRootItem();
    const count = await root.getItemCount();
    const items = [];
    for (let i = 0; i < count; i += 1) {
      const item = await root.getItemAt(i);
      items.push({
        index: i,
        name: await item.getName(),
        type: await item.getType?.(),
      });
    }
    return items;
  });
}

/**
 * Best-effort export of the active sequence's audio to a temp WAV file, for
 * feeding to the transcription/music-sync providers. Premiere's export
 * surface has changed across UXP betas (Exporter / AME hand-off), so this is
 * the single most likely call in the file to need a rename — see the
 * Diagnostics tab, and note the manual fallback below which always works.
 */
export async function exportSequenceAudio(destPath, presetPath) {
  const sequence = await getActiveSequence();
  if (!sequence) throw new Error('No active sequence.');
  return safeCall('exportSequenceAudio', async () => {
    if (typeof sequence.exportAsFinalCutPro === 'function' || typeof ppro.Exporter === 'undefined') {
      throw new Error(
        'Automatic audio export is not available on this Premiere/UXP version. Use "Choose audio file manually" instead (File > Export > Media, or select an already-exported file).'
      );
    }
    const exporter = ppro.Exporter;
    // Uses a user-supplied Media Encoder preset (.epr) so output format is predictable (WAV/PCM).
    return exporter.exportSequence(sequence, destPath, presetPath);
  });
}

/**
 * Let the editor manually pick an audio/video file from disk when automatic
 * export isn't available or they'd rather use an existing render. This uses
 * UXP's file-system module directly (works regardless of premierepro API drift).
 */
export async function pickLocalFile(types = ['wav', 'mp3', 'm4a', 'mp4', 'mov']) {
  const uxp = require('uxp');
  const file = await uxp.storage.localFileSystem.getFileForOpening({ types });
  if (!file) return null;
  const arrayBuffer = await file.read({ format: uxp.storage.formats.binary });
  return { name: file.name, blob: new Blob([arrayBuffer]), nativePath: file.nativePath };
}

export default {
  isInsidePremiere,
  secondsToTickTime,
  tickTimeToSeconds,
  getActiveProject,
  getActiveSequence,
  readSequenceSnapshot,
  seekPlayhead,
  withEditTransaction,
  rippleDeleteRanges,
  addMarker,
  importFiles,
  listProjectItems,
  exportSequenceAudio,
  pickLocalFile,
};
