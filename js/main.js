import { getState, setState, subscribe } from './state.js';
import { getSettings, updateSettings } from './settings.js';
import * as ppro from './ppro-api.js';
import { transcribe } from './transcription.js';
import { planEdits } from './claude-client.js';
import autocut from './features/autocut.js';
import highlightsFeature from './features/highlights.js';
import captionsFeature from './features/captions.js';
import dubbingFeature from './features/dubbing.js';
import { synthesize } from './tts.js';
import musicsyncFeature from './features/musicsync.js';
import punchinFeature from './features/punchin.js';
import { textSimilarity, formatTimecode } from './utils.js';
import { runDiagnostics, pingProvider } from './diagnostics.js';

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------------------
// Custom "buttons" are <div role="button">, not <button> — UXP applies its
// own fixed host chrome to native <button>/<select> elements that ordinary
// CSS cannot fully override, so shape/color-able controls are plain elements
// with click handlers. This restores keyboard activation (Enter/Space) and a
// disabled state for all of them, since divs don't get that for free.
// ---------------------------------------------------------------------------
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const el = document.activeElement;
  if (!el || el.getAttribute('role') !== 'button') return;
  if (el.classList.contains('is-disabled')) return;
  e.preventDefault();
  el.click();
});

function setDisabled(el, disabled) {
  el.classList.toggle('is-disabled', disabled);
  el.setAttribute('aria-disabled', disabled ? 'true' : 'false');
  el.tabIndex = disabled ? -1 : 0;
}

// ---------------------------------------------------------------------------
// Feedback: a dismissible banner (not a tiny status pill) + a status dot.
// ---------------------------------------------------------------------------
let bannerToken = 0;

function setDot(kind) {
  $('statusDot').className = `status-dot ${kind}`;
}

function notify(type, message, opts = {}) {
  const token = ++bannerToken;
  const host = $('bannerHost');
  host.innerHTML = '';
  setDot(type || 'idle');

  if (message) {
    const div = document.createElement('div');
    div.className = `banner ${type}`;
    const span = document.createElement('span');
    span.className = 'banner-msg';
    span.textContent = message;
    const close = document.createElement('span');
    close.className = 'banner-close';
    close.setAttribute('role', 'button');
    close.tabIndex = 0;
    close.textContent = '×';
    close.addEventListener('click', () => {
      if (bannerToken === token) {
        host.innerHTML = '';
        setDot('idle');
      }
    });
    div.appendChild(span);
    div.appendChild(close);
    host.appendChild(div);
  } else {
    setDot('idle');
  }

  if (opts.autoHideMs) {
    setTimeout(() => {
      if (bannerToken === token) {
        host.innerHTML = '';
        setDot('idle');
      }
    }, opts.autoHideMs);
  }
  return token;
}

/** Run an async action with a "busy" banner; on success either keep whatever
 * banner the action itself posted (via a fresh notify() call), or clear back
 * to idle; on failure, show a sticky error banner. */
async function withBusy(startMessage, fn) {
  const token = notify('busy', startMessage);
  try {
    const result = await fn();
    if (bannerToken === token) notify(null, null);
    return result;
  } catch (err) {
    console.error(err);
    notify('error', err.message);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------
function switchTab(name) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === `panel-${name}`));
}

document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => switchTab(tab.dataset.tab));
});

// ---------------------------------------------------------------------------
// Command-tab gating: keep the "no transcript yet" notice in sync
// ---------------------------------------------------------------------------
function syncCommandGate(state) {
  $('commandGate').classList.toggle('hidden', !!state.transcript);
}
subscribe(syncCommandGate);
syncCommandGate(getState());
$('gateGoTranscript').addEventListener('click', () => switchTab('transcript'));

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
function loadSettingsIntoForm() {
  const s = getSettings();
  $('setAnthropicKey').value = s.anthropicApiKey;
  $('setClaudeModel').value = s.claudeModel;
  $('setOpenaiKey').value = s.openaiApiKey;
  $('setAssemblyKey').value = s.assemblyaiApiKey;
  $('setElevenKey').value = s.elevenlabsApiKey;
  $('setVoxcpmUrl').value = s.voxcpmBaseUrl;
  $('setVoxcpmPromptWav').value = s.voxcpmPromptWav;
  $('setVoxcpmPromptText').value = s.voxcpmPromptText;
  $('setTranscriptionProvider').value = s.transcriptionProvider;
  $('setTtsProvider').value = s.ttsProvider;
  $('setMinSilence').value = s.minSilenceMs;
  $('setMinPauseKeep').value = s.minPauseKeepMs;
  $('setFillerWords').value = s.fillerWords.join(', ');
}

$('saveSettingsBtn').addEventListener('click', () => {
  updateSettings({
    anthropicApiKey: $('setAnthropicKey').value.trim(),
    claudeModel: $('setClaudeModel').value.trim() || 'claude-sonnet-5',
    openaiApiKey: $('setOpenaiKey').value.trim(),
    assemblyaiApiKey: $('setAssemblyKey').value.trim(),
    elevenlabsApiKey: $('setElevenKey').value.trim(),
    voxcpmBaseUrl: $('setVoxcpmUrl').value.trim(),
    voxcpmPromptWav: $('setVoxcpmPromptWav').value.trim(),
    voxcpmPromptText: $('setVoxcpmPromptText').value.trim(),
    transcriptionProvider: $('setTranscriptionProvider').value,
    ttsProvider: $('setTtsProvider').value,
    minSilenceMs: Number($('setMinSilence').value) || 400,
    minPauseKeepMs: Number($('setMinPauseKeep').value) || 120,
    fillerWords: $('setFillerWords').value.split(',').map((s) => s.trim()).filter(Boolean),
  });
  notify('success', 'Settings saved', { autoHideMs: 2000 });
});
loadSettingsIntoForm();

// ---------------------------------------------------------------------------
// Transcript acquisition
// ---------------------------------------------------------------------------
function renderTranscript(filter = '') {
  const { transcript } = getState();
  const list = $('transcriptList');
  if (!transcript) {
    list.innerHTML =
      '<div class="empty-state"><svg viewBox="0 0 24 24" class="icon-lg"><rect x="6" y="4" width="9" height="4" rx="1"/><path d="M14 4v4h4M9 12h7M9 15h7M9 18h4"/></svg><p>No transcript yet. Choose an audio file (or auto-export) to transcribe the active sequence.</p></div>';
    return;
  }
  const needle = filter.trim().toLowerCase();
  list.innerHTML = '';
  transcript.segments.forEach((seg, i) => {
    if (needle && !seg.text.toLowerCase().includes(needle)) return;
    const row = document.createElement('div');
    row.className = 'transcript-row';
    row.dataset.index = i;
    const highlighted = needle
      ? seg.text.replace(new RegExp(`(${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig'), '<mark>$1</mark>')
      : seg.text;
    row.innerHTML = `
      <input type="checkbox" class="seg-check" />
      <span class="tc">${formatTimecode(seg.start)}</span>
      <span class="speaker">${seg.speaker || ''}</span>
      <span class="txt">${highlighted}</span>
    `;
    row.querySelector('.txt').addEventListener('click', () => ppro.seekPlayhead(seg.start).catch(() => {}));
    row.querySelector('.seg-check').addEventListener('change', updateSelectionSummary);
    list.appendChild(row);
  });
}

function getSelectedSegments() {
  const { transcript } = getState();
  if (!transcript) return [];
  return [...document.querySelectorAll('.seg-check:checked')].map(
    (cb) => transcript.segments[Number(cb.closest('.transcript-row').dataset.index)]
  );
}

function updateSelectionSummary() {
  const selected = getSelectedSegments();
  setDisabled($('deleteSelectedBtn'), selected.length === 0);
  $('selectionSummary').textContent = selected.length ? `${selected.length} segment(s) selected` : '';
}
updateSelectionSummary();

$('transcriptSearch').addEventListener('input', (e) => renderTranscript(e.target.value));

async function acquireAndTranscribe(getFile) {
  await withBusy('Getting audio…', async () => {
    const fileInfo = await getFile();
    if (!fileInfo) return;
    notify('busy', 'Transcribing…');
    const result = await transcribe(fileInfo.blob, fileInfo.name);
    setState({ transcript: result });
    renderTranscript();
    notify('success', `Transcribed ${result.segments.length} segment(s)`, { autoHideMs: 3000 });
  });
}

$('pickAudioBtn').addEventListener('click', () => acquireAndTranscribe(() => ppro.pickLocalFile()));
$('autoExportBtn').addEventListener('click', () =>
  acquireAndTranscribe(async () => {
    throw new Error(
      'Automatic export needs a Media Encoder .epr preset path configured for your system — use "Choose audio file…" and pick an already-exported audio/video file instead (see README > Transcription).'
    );
  }).catch(() => {})
);

$('deleteSelectedBtn').addEventListener('click', async () => {
  const selected = getSelectedSegments();
  if (!selected.length) return;
  await withBusy('Ripple-deleting…', async () => {
    const ranges = selected.map((s) => [s.start, s.end]);
    await autocut.applyAutoCut(ranges);
    const { transcript } = getState();
    const removedTexts = new Set(selected.map((s) => s.text));
    setState({ transcript: { ...transcript, segments: transcript.segments.filter((s) => !removedTexts.has(s.text)) } });
    renderTranscript();
    updateSelectionSummary();
    notify('success', `Removed ${selected.length} segment(s)`, { autoHideMs: 2500 });
  });
});

// ---------------------------------------------------------------------------
// Command box (Claude edit-plan)
// ---------------------------------------------------------------------------
document.querySelectorAll('#commandChips .chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    $('commandInput').value = chip.dataset.cmd;
    $('commandInput').focus();
  });
});

function renderPlan(plan) {
  setState({ pendingPlan: plan });
  const container = $('planContainer');
  if (!plan || (!plan.operations.length && !plan.clarification)) {
    container.classList.add('hidden');
    return;
  }
  container.classList.remove('hidden');
  $('commandNote').textContent = plan.clarification || '';
  $('planSummary').textContent = plan.summary || '';
  const list = $('planOps');
  list.innerHTML = '';
  plan.operations.forEach((op, i) => {
    const li = document.createElement('li');
    li.className = 'plan-op';
    const timeLabel =
      op.startSeconds !== undefined ? `${formatTimecode(op.startSeconds)} → ${formatTimecode(op.endSeconds ?? op.startSeconds)}` : '';
    li.innerHTML = `
      <input type="checkbox" class="op-check" checked data-index="${i}" />
      <div class="op-body">
        <div class="op-time">${op.type.toUpperCase()} ${timeLabel}</div>
        ${op.reason ? `<div class="op-reason">${op.reason}</div>` : ''}
        ${op.transcriptExcerpt ? `<div class="op-excerpt">"${op.transcriptExcerpt}"</div>` : ''}
      </div>
    `;
    list.appendChild(li);
  });
}

$('sendCommand').addEventListener('click', async () => {
  const instruction = $('commandInput').value.trim();
  if (!instruction) return;
  const { transcript, sequenceSnapshot } = getState();
  if (!transcript) {
    notify('error', 'Get a transcript first (Transcript tab).');
    switchTab('transcript');
    return;
  }
  await withBusy('Asking Claude…', async () => {
    const plan = await planEdits({
      transcript: transcript.segments,
      instruction,
      sequenceContext: sequenceSnapshot,
    });
    renderPlan(plan);
  });
});

$('applyPlan').addEventListener('click', async () => {
  const { pendingPlan } = getState();
  if (!pendingPlan) return;
  const checked = [...document.querySelectorAll('.op-check:checked')].map((cb) => pendingPlan.operations[Number(cb.dataset.index)]);
  await withBusy('Applying edits…', async () => {
    const cutRanges = checked.filter((op) => op.type === 'cut_range').map((op) => [op.startSeconds, op.endSeconds]);
    if (cutRanges.length) await autocut.applyAutoCut(cutRanges);

    const markerOps = checked.filter((op) => op.type === 'add_marker');
    for (const op of markerOps) {
      await ppro.addMarker(op.startSeconds, { name: op.markerName || op.reason || 'Claude suggestion', comment: op.reason, color: op.markerColor });
    }

    const unsupported = checked.filter((op) => op.type === 'reorder' || op.type === 'caption_edit');
    renderPlan(null);
    $('commandInput').value = '';
    notify(
      'success',
      unsupported.length
        ? `Applied ${checked.length - unsupported.length} edit(s). ${unsupported.length} reorder/caption op(s) need manual review.`
        : `Applied ${checked.length} edit(s).`,
      unsupported.length ? {} : { autoHideMs: 3000 }
    );
  });
});

$('discardPlan').addEventListener('click', () => renderPlan(null));

// ---------------------------------------------------------------------------
// Auto-Cut tab
// ---------------------------------------------------------------------------
let detectedRanges = { silence: [], filler: [], repeat: [] };

function renderAutocutResults() {
  const box = $('autocutResults');
  const all = [...detectedRanges.silence, ...detectedRanges.filler, ...detectedRanges.repeat];
  box.innerHTML = '';
  all.forEach((r) => {
    const div = document.createElement('div');
    div.className = 'result-row';
    div.innerHTML = `<span class="r-time">${formatTimecode(r.start)}</span> — ${r.text || (r.afterWord + ' … ' + r.beforeWord) || ''}`;
    box.appendChild(div);
  });
  const totalSeconds = all.reduce((sum, r) => sum + (r.end - r.start), 0);
  $('autocutSummary').textContent = all.length ? `${all.length} cut(s), ~${totalSeconds.toFixed(1)}s removed` : '';
  setDisabled($('applyAutocutBtn'), all.length === 0);
}

function requireTranscript() {
  const { transcript } = getState();
  if (!transcript) {
    switchTab('transcript');
    throw new Error('Get a transcript first (Transcript tab).');
  }
  return transcript;
}

$('detectSilenceBtn').addEventListener('click', () =>
  withBusy('Detecting silences…', async () => {
    const t = requireTranscript();
    detectedRanges.silence = autocut.detectSilences(t.words);
    renderAutocutResults();
  })
);
$('detectFillerBtn').addEventListener('click', () =>
  withBusy('Detecting filler words…', async () => {
    const t = requireTranscript();
    detectedRanges.filler = autocut.detectFillerWords(t.words);
    renderAutocutResults();
  })
);
$('detectRepeatBtn').addEventListener('click', () =>
  withBusy('Detecting repeated sentences…', async () => {
    const t = requireTranscript();
    detectedRanges.repeat = autocut.detectRepeatedSentences(t.segments, textSimilarity);
    renderAutocutResults();
  })
);
$('applyAutocutBtn').addEventListener('click', () =>
  withBusy('Applying cuts…', async () => {
    const all = [...detectedRanges.silence, ...detectedRanges.filler, ...detectedRanges.repeat];
    const merged = autocut.mergeRanges([all]);
    const result = await autocut.applyAutoCut(merged);
    detectedRanges = { silence: [], filler: [], repeat: [] };
    renderAutocutResults();
    notify('success', `Removed ${result.cutCount} range(s), ${result.secondsRemoved.toFixed(1)}s`, { autoHideMs: 3000 });
  })
);

// ---------------------------------------------------------------------------
// Highlights tab
// ---------------------------------------------------------------------------
$('findHighlightsBtn').addEventListener('click', () =>
  withBusy('Finding highlights…', async () => {
    const t = requireTranscript();
    const goal = $('highlightGoal').value;
    const targetDurationSeconds = Number($('highlightDuration').value) || undefined;
    const highlights = await highlightsFeature.findHighlights({ transcript: t, goal, targetDurationSeconds });
    const selected = targetDurationSeconds ? highlightsFeature.selectWithinDuration(highlights, targetDurationSeconds) : highlights;
    setState({ highlights: selected });
    const box = $('highlightResults');
    box.innerHTML = '';
    selected.forEach((h) => {
      const div = document.createElement('div');
      div.className = 'result-row';
      div.innerHTML = `<span class="r-score">${Math.round(h.score)}</span><span class="r-time">${formatTimecode(h.startSeconds)}</span> ${h.category || ''} — ${h.reason}`;
      box.appendChild(div);
    });
    setDisabled($('markHighlightsBtn'), selected.length === 0);
    setDisabled($('buildReelBtn'), selected.length === 0);
    setDisabled($('applyPunchinBtn'), selected.length === 0);
  })
);
$('markHighlightsBtn').addEventListener('click', () =>
  withBusy('Adding markers…', async () => {
    await highlightsFeature.markHighlights(getState().highlights, { colorByCategory: true });
    notify('success', 'Markers added', { autoHideMs: 2000 });
  })
);
$('buildReelBtn').addEventListener('click', () =>
  withBusy('Building reel sequence…', async () => {
    await highlightsFeature.buildHighlightReel(getState().highlights);
    notify('success', 'Reel sequence created', { autoHideMs: 2000 });
  })
);

// ---------------------------------------------------------------------------
// Captions tab
// ---------------------------------------------------------------------------
let captionSegments = null;
let translatedSegments = null;

function currentCaptionSegments() {
  if (translatedSegments) return translatedSegments;
  if (captionSegments) return captionSegments;
  const t = requireTranscript();
  captionSegments = captionsFeature.segmentsFromTranscript(t);
  return captionSegments;
}

function renderCaptionPreview(segs) {
  const box = $('captionPreview');
  box.innerHTML = '';
  segs.slice(0, 30).forEach((s) => {
    const div = document.createElement('div');
    div.className = 'result-row';
    div.innerHTML = `<span class="r-time">${formatTimecode(s.start)}</span> ${s.text}`;
    box.appendChild(div);
  });
}

$('exportSrtBtn').addEventListener('click', () =>
  withBusy('Exporting SRT…', async () => {
    const segs = currentCaptionSegments();
    await captionsFeature.exportSrt(segs);
    renderCaptionPreview(segs);
    notify('success', 'SRT exported', { autoHideMs: 2000 });
  })
);
$('importSrtProjectBtn').addEventListener('click', () =>
  withBusy('Importing…', async () => {
    const segs = currentCaptionSegments();
    const { segmentsToSrt } = await import('./utils.js');
    await captionsFeature.importSrtAsProjectItem(segmentsToSrt(segs));
    notify('success', 'Imported into project', { autoHideMs: 2000 });
  })
);
$('createCaptionTrackBtn').addEventListener('click', () =>
  withBusy('Creating caption track…', async () => {
    await captionsFeature.createNativeCaptionTrack(currentCaptionSegments());
    notify('success', 'Caption track created', { autoHideMs: 2000 });
  })
);
$('translateCaptionsBtn').addEventListener('click', () =>
  withBusy('Translating…', async () => {
    const segs = currentCaptionSegments();
    translatedSegments = await captionsFeature.translateSegments(segs, $('captionLanguage').value);
    renderCaptionPreview(translatedSegments);
  })
);

// ---------------------------------------------------------------------------
// Dubbing tab
// ---------------------------------------------------------------------------
let dubbedLines = null;

$('generateDubBtn').addEventListener('click', () =>
  withBusy('Translating + generating voice…', async () => {
    const t = requireTranscript();
    const segs = captionsFeature.segmentsFromTranscript(t);
    const targetLanguage = $('dubLanguage').value;
    const translated = await dubbingFeature.translateSegments(segs, targetLanguage);
    dubbedLines = await dubbingFeature.generateDubbedLines(translated, {
      voice: $('dubVoice').value,
      language: targetLanguage,
      onProgress: (done, total) => notify('busy', `Generating voice ${done}/${total}…`),
    });
    const box = $('dubResults');
    box.innerHTML = '';
    dubbedLines.forEach((l) => {
      const div = document.createElement('div');
      div.className = 'result-row';
      const driftPct = ((l.driftSeconds / l.targetDuration) * 100).toFixed(0);
      const driftFlag = Math.abs(l.driftSeconds) > 0.2 ? ' ⚠' : '';
      div.innerHTML = `<span class="r-time">${formatTimecode(l.start)}</span> ${l.text} <em>(drift ${driftPct}%${driftFlag})</em>`;
      box.appendChild(div);
    });
    setDisabled($('importDubBtn'), false);
  })
);

let dubImportResult = null;
$('importDubBtn').addEventListener('click', () =>
  withBusy('Saving & importing…', async () => {
    dubImportResult = await dubbingFeature.saveAndImportDubbedLines(dubbedLines);
    setDisabled($('placeDubBtn'), false);
    notify('success', 'Lines saved and imported', { autoHideMs: 2000 });
  })
);
$('placeDubBtn').addEventListener('click', () =>
  withBusy('Placing on timeline…', async () => {
    await dubbingFeature.placeDubbedLinesOnTimeline(dubbedLines, dubImportResult.items);
    notify('success', 'Placed on new audio track', { autoHideMs: 2000 });
  })
);

// ---------------------------------------------------------------------------
// Music Sync tab
// ---------------------------------------------------------------------------
let musicFile = null;
let beatResult = null;

$('pickMusicBtn').addEventListener('click', () =>
  withBusy('Choosing file…', async () => {
    musicFile = await ppro.pickLocalFile(['mp3', 'wav', 'm4a', 'aac']);
    setDisabled($('detectBeatsBtn'), !musicFile);
  })
);
$('detectBeatsBtn').addEventListener('click', () =>
  withBusy('Analyzing beats…', async () => {
    beatResult = await musicsyncFeature.detectBeats(musicFile.blob);
    const box = $('beatResults');
    box.innerHTML = `<div class="result-row">BPM: ${beatResult.bpm ?? 'unknown'} — ${beatResult.beats.length} beats detected</div>`;
    setDisabled($('addBeatMarkersBtn'), beatResult.beats.length === 0);
  })
);
$('addBeatMarkersBtn').addEventListener('click', () =>
  withBusy('Adding beat markers…', async () => {
    for (const t of beatResult.beats) {
      await ppro.addMarker(t, { name: 'Beat', color: 'Cyan' });
    }
    notify('success', `Added ${beatResult.beats.length} beat marker(s)`, { autoHideMs: 2500 });
  })
);

// ---------------------------------------------------------------------------
// Punch-In tab
// ---------------------------------------------------------------------------
$('punchinIntensity').addEventListener('input', (e) => {
  $('punchinValue').textContent = `${e.target.value}%`;
});
$('applyPunchinBtn').addEventListener('click', () =>
  withBusy('Applying punch-ins…', async () => {
    const { highlights } = getState();
    const intensity = Number($('punchinIntensity').value);
    const result = await punchinFeature.applyPunchIns(highlights, { intensity });
    const box = $('punchinResults');
    box.innerHTML = `<div class="result-row">${result.applied.length} applied, ${result.skipped.length} skipped</div>`;
    result.skipped.forEach((s) => {
      const div = document.createElement('div');
      div.className = 'result-row';
      div.textContent = `${formatTimecode(s.range.startSeconds)} — ${s.reason}`;
      box.appendChild(div);
    });
  })
);

// ---------------------------------------------------------------------------
// Diagnostics tab
// ---------------------------------------------------------------------------
$('runDiagnosticsBtn').addEventListener('click', () =>
  withBusy('Introspecting Premiere API…', async () => {
    const report = await runDiagnostics();
    $('diagnosticsOutput').textContent = JSON.stringify(report, null, 2);
  })
);
$('pingClaudeBtn').addEventListener('click', () =>
  withBusy('Pinging Claude…', async () => {
    const { askClaude } = await import('./claude-client.js');
    const result = await pingProvider('claude', () => askClaude('Reply with the word "ok".'));
    $('diagnosticsOutput').textContent = JSON.stringify(result, null, 2);
  })
);
$('pingOpenaiBtn').addEventListener('click', () =>
  withBusy('Pinging OpenAI…', async () => {
    const { openaiApiKey } = getSettings();
    const result = await pingProvider('openai', async () => {
      const res = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${openaiApiKey}` } });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    });
    $('diagnosticsOutput').textContent = JSON.stringify(result, null, 2);
  })
);
$('pingVoxcpmBtn').addEventListener('click', () =>
  withBusy('Pinging VoxCPM…', async () => {
    const { voxcpmBaseUrl } = getSettings();
    const result = await pingProvider('voxcpm', async () => {
      if (!voxcpmBaseUrl) throw new Error('No VoxCPM server URL set in Settings.');
      const { blob } = await synthesize('ok', { provider: 'voxcpm' });
      if (!blob || blob.size === 0) throw new Error('Server returned an empty response.');
    });
    $('diagnosticsOutput').textContent = JSON.stringify(result, null, 2);
  })
);

// ---------------------------------------------------------------------------
// Initial sequence snapshot (best-effort; failures here shouldn't block the UI)
// ---------------------------------------------------------------------------
if (ppro.isInsidePremiere()) {
  ppro
    .readSequenceSnapshot()
    .then((snapshot) => setState({ sequenceSnapshot: snapshot }))
    .catch((err) => console.warn('No active sequence snapshot yet:', err.message));
} else {
  notify('info', 'Preview mode (not running inside Premiere Pro)');
}
