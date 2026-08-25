/**
 * Runtime introspection of the live `premierepro` module — the fastest way
 * to fix an API-drift break: instead of guessing a renamed method, dump what
 * the installed Premiere version actually exposes on Project/Sequence/Track/
 * TrackItem and diff it against what ppro-api.js expects.
 */

import { isInsidePremiere, getActiveProject, getActiveSequence } from './ppro-api.js';

function listMethods(obj) {
  if (!obj) return [];
  const names = new Set();
  let proto = obj;
  while (proto && proto !== Object.prototype) {
    Object.getOwnPropertyNames(proto).forEach((n) => {
      if (n !== 'constructor') names.add(n);
    });
    proto = Object.getPrototypeOf(proto);
  }
  return [...names].sort();
}

export async function runDiagnostics() {
  const report = {
    insidePremiere: isInsidePremiere(),
    timestamp: new Date().toISOString(),
    project: null,
    sequence: null,
    track: null,
    trackItem: null,
    errors: [],
  };

  if (!report.insidePremiere) {
    report.errors.push('Not running inside Premiere Pro — load this panel via UXP Developer Tools with Premiere Pro running.');
    return report;
  }

  try {
    const project = await getActiveProject();
    report.project = { methods: listMethods(project), name: await project.name?.() };
  } catch (err) {
    report.errors.push(`getActiveProject: ${err.message}`);
  }

  try {
    const sequence = await getActiveSequence();
    if (!sequence) {
      report.errors.push('No active sequence open — open a sequence in the timeline to inspect Sequence/Track/TrackItem.');
      return report;
    }
    report.sequence = { methods: listMethods(sequence) };

    const videoTracks = await sequence.getVideoTrackCollection();
    const trackCount = await videoTracks.getTrackCount();
    if (trackCount > 0) {
      const track = await videoTracks.getTrackAt(0);
      report.track = { methods: listMethods(track) };
      const itemCount = await track.getTrackItemCount();
      if (itemCount > 0) {
        const item = await track.getTrackItemAt(0);
        report.trackItem = { methods: listMethods(item) };
      }
    }
  } catch (err) {
    report.errors.push(`sequence introspection: ${err.message}`);
  }

  return report;
}

export async function pingProvider(name, fn) {
  const start = performance.now();
  try {
    await fn();
    return { name, ok: true, ms: Math.round(performance.now() - start) };
  } catch (err) {
    return { name, ok: false, ms: Math.round(performance.now() - start), error: err.message };
  }
}

export default { runDiagnostics, pingProvider };
