/**
 * Highlight detection, the "best N seconds" clip, and the short/Reel/TikTok
 * generator all reduce to the same primitive: ask Claude to rank transcript
 * spans against a goal, then either mark them or build a new sequence that
 * keeps only the selected spans (via ripple-delete of everything else, or by
 * duplicating the sequence first so the original is untouched).
 */

import { rankHighlights } from '../claude-client.js';
import { addMarker, getActiveSequence, withEditTransaction, secondsToTickTime, tickTimeToSeconds } from '../ppro-api.js';

export async function findHighlights({ transcript, goal, targetDurationSeconds }) {
  const highlights = await rankHighlights({ transcript: transcript.segments, goal, targetDurationSeconds });
  return highlights.sort((a, b) => b.score - a.score);
}

export async function markHighlights(highlights, { colorByCategory } = {}) {
  const colors = {
    strong: 'Yellow',
    funny: 'Green',
    emotional: 'Purple',
    controversial: 'Red',
    informative: 'Blue',
  };
  for (const h of highlights) {
    await addMarker(h.startSeconds, {
      name: `★ ${Math.round(h.score)} ${h.category || ''}`.trim(),
      comment: h.reason,
      color: (colorByCategory && colors[h.category]) || 'Yellow',
    });
  }
}

/**
 * Pick the top highlights that fit within targetDurationSeconds (greedy by
 * score, then re-sorted chronologically) — this is the selection used by
 * "find the best 60 seconds" and the Short/Reel generator.
 */
export function selectWithinDuration(highlights, targetDurationSeconds) {
  const byScore = [...highlights].sort((a, b) => b.score - a.score);
  const chosen = [];
  let total = 0;
  for (const h of byScore) {
    const dur = h.endSeconds - h.startSeconds;
    if (total + dur > targetDurationSeconds && chosen.length) continue;
    chosen.push(h);
    total += dur;
    if (total >= targetDurationSeconds) break;
  }
  return chosen.sort((a, b) => a.startSeconds - b.startSeconds);
}

/**
 * Build a new sequence containing only the given ranges, in order, leaving
 * the original sequence untouched. Uses Premiere's sequence-clone + trim
 * pattern: duplicate, then ripple-delete everything NOT in the keep list.
 */
export async function buildHighlightReel(ranges, { newSequenceName = 'Claude Highlight Reel' } = {}) {
  const sequence = await getActiveSequence();
  if (!sequence) throw new Error('No active sequence.');

  return withEditTransaction('buildHighlightReel', async (compoundAction, project, ppro) => {
    if (typeof sequence.clone !== 'function') {
      throw new Error(
        'Sequence duplication is not exposed on this Premiere/UXP version. As a fallback: duplicate the sequence yourself (right-click > Duplicate) and re-run this from the Highlights tab targeting the duplicate.'
      );
    }
    const clone = await sequence.clone();
    if (clone.setName) await clone.setName(newSequenceName);

    const sortedKeep = [...ranges].sort((a, b) => a.startSeconds - b.startSeconds);
    const gapsToRemove = [];
    let cursor = 0;
    for (const r of sortedKeep) {
      if (r.startSeconds > cursor) gapsToRemove.push([cursor, r.startSeconds]);
      cursor = Math.max(cursor, r.endSeconds);
    }
    const seqDurationSec =
      clone.getEndTime && (await clone.getEndTime()) ? tickTimeToSeconds(await clone.getEndTime()) : cursor;
    if (seqDurationSec > cursor) gapsToRemove.push([cursor, seqDurationSec]);

    const collection = await clone.getVideoTrackCollection();
    const track = await collection.getTrackAt(0);
    for (const [start, end] of gapsToRemove.sort((a, b) => b[0] - a[0])) {
      const action = await track.createRemoveItemAction(secondsToTickTime(start), secondsToTickTime(end), true);
      compoundAction.addAction(action);
    }
  });
}

export default { findHighlights, markHighlights, selectWithinDuration, buildHighlightReel };
