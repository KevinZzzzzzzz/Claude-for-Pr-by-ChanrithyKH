/** Minimal pub-sub store shared across UI panels — no framework, no build step. */

const state = {
  transcript: null, // { words, segments, raw }
  sequenceSnapshot: null,
  pendingPlan: null, // { summary, operations } awaiting user approval
  highlights: [],
  status: { busy: false, message: '' },
};

const listeners = new Set();

export function getState() {
  return state;
}

export function setState(partial) {
  Object.assign(state, partial);
  listeners.forEach((fn) => fn(state));
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setBusy(busy, message = '') {
  setState({ status: { busy, message } });
}

export default { getState, setState, subscribe, setBusy };
