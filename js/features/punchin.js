/**
 * Auto Punch-In: for a set of "important statement" ranges (typically the
 * output of highlights.findHighlights), add Motion > Scale keyframes on the
 * covering clip so the shot punches in to 100-120% over the highlighted span
 * and eases back out, instead of a hard cut-in.
 */

import { getActiveSequence, withEditTransaction, secondsToTickTime, tickTimeToSeconds } from '../ppro-api.js';

const clampPercent = (p) => Math.min(140, Math.max(100, p));

async function findCoveringItem(track, atSeconds) {
  const count = await track.getTrackItemCount();
  for (let i = 0; i < count; i += 1) {
    const item = await track.getTrackItemAt(i);
    const start = tickTimeToSeconds(await item.getStartTime());
    const end = tickTimeToSeconds(await item.getEndTime());
    if (atSeconds >= start && atSeconds < end) return item;
  }
  return null;
}

/**
 * ranges: [{ startSeconds, endSeconds }]. intensity: target scale % (100-120 recommended).
 * easeSeconds: ramp in/out time so the punch-in isn't a jump cut.
 */
export async function applyPunchIns(ranges, { intensity = 112, easeSeconds = 0.35, trackIndex = 0 } = {}) {
  const sequence = await getActiveSequence();
  if (!sequence) throw new Error('No active sequence.');
  const scalePercent = clampPercent(intensity);

  const applied = [];
  const skipped = [];

  await withEditTransaction('applyPunchIns', async (compoundAction, project, ppro) => {
    const videoTracks = await sequence.getVideoTrackCollection();
    const track = await videoTracks.getTrackAt(trackIndex);

    for (const range of ranges) {
      const item = await findCoveringItem(track, range.startSeconds);
      if (!item || typeof item.getComponentChain !== 'function') {
        skipped.push({ range, reason: 'No clip found on this track covering that time (or effects API unavailable on this Premiere version).' });
        continue;
      }

      const chain = await item.getComponentChain();
      const motion = await chain.getComponentAtIndex?.(0); // Motion is conventionally the first built-in component.
      const scaleProperty = await motion?.findProperty?.('Scale');
      if (!scaleProperty) {
        skipped.push({ range, reason: 'Could not find the Motion > Scale property on this clip.' });
        continue;
      }

      const inStart = secondsToTickTime(Math.max(range.startSeconds - easeSeconds, 0));
      const inEnd = secondsToTickTime(range.startSeconds);
      const outStart = secondsToTickTime(range.endSeconds);
      const outEnd = secondsToTickTime(range.endSeconds + easeSeconds);

      const kf100a = await scaleProperty.createKeyframe(100, inStart);
      const kfPunch1 = await scaleProperty.createKeyframe(scalePercent, inEnd);
      const kfPunch2 = await scaleProperty.createKeyframe(scalePercent, outStart);
      const kf100b = await scaleProperty.createKeyframe(100, outEnd);

      for (const kf of [kf100a, kfPunch1, kfPunch2, kf100b]) {
        const action = await scaleProperty.createAddKeyframeAction(kf);
        compoundAction.addAction(action);
      }
      applied.push(range);
    }
  });

  return { applied, skipped };
}

export default { applyPunchIns };
