import { getState, setState, setBusy, subscribe } from './state.js';
import { getSettings, updateSettings } from './settings.js';
import * as ppro from './ppro-api.js';
import { transcribe } from './transcription.js';
import { planEdits } from './claude-client.js';
import autocut from './features/autocut.js';
import highlightsFeature from './features/highlights.js';
import captionsFeature from './features/captions.js';
import dubbingFeature from './features/dubbing.js';
import musicsyncFeature from './features/musicsync.js';
import punchinFeature from './features/punchin.js';
import { textSimilarity, formatTimecode } from './utils.js';
import { runDiagnostics, pingProvider } from './diagnostics.js';

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------
document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
    tab.classList.add('active');
    $(`panel-${tab.dataset.tab}`).classList.add('active');
  });
});

// ---------------------------------------------------------------------------
// Status pill
// ---------------------------------------------------------------------------
subscribe((state) => {
  const pill = $('statusPill');
  pill.className = `status-pill ${state.status.busy ? 'busy' : state.status.error ? 'error' : 'idle'}`;
  pill.textContent = state.status.message || (state.status.busy ? 'Working…' : 'Idle');
});

async function withBusy(message, fn) {
  setBusy(true, message);
  try {
    return await fn();
  } catch (err) {
    console.error(err);
    setState({ status: { busy: false, error: true, message: err.message } });
    setTimeout(() => setBusy(false, ''), 4000);
    throw err;
  } finally {
    if (!getState().status.error) setBusy(false, '');
  }
}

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
    transcriptionProvider: $('setTranscriptionProvider').value,
    ttsProvider: $('setTtsProvider').value,
    minSilenceMs: Number($('setMinSilence').value) || 400,
    minPauseKeepMs: Number($('setMinPauseKeep').value) || 120,
    fillerWords: $('setFillerWords').value.split(',').map((s) => s.trim()).filter(Boolean),
  });
  setBusy(false, 'Settings saved');
  setTimeout(() => setBusy(false, ''), 1500);
});
loadSettingsIntoForm();

// ---------------------------------------------------------------------------
// Transcript acquisition
// ---------------------------------------------------------------------------
function renderTranscript(filter = '') {
  const { transcript } = getState();
  const list = $('transcriptList');
  if (!transcript) {
    list.innerHTML = '<p class="hint">No transcript yet. Choose an audio file (or auto-export) to transcribe the active sequence.</p>';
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
  $('deleteSelectedBtn').disabled = selected.length === 0;
  $('selectionSummary').textContent = selected.length ? `${selected.length} segment(s) selected` : '';
}

$('transcriptSearch').addEventListener('input', (e) => renderTranscript(e.target.value));

async function acquireAndTranscribe(getFile) {
  await withBusy('Getting audio…', async () => {
    const fileInfo = await getFile();
    if (!fileInfo) return;
    setBusy(true, 'Transcribing…');
    const result = await transcribe(fileInfo.blob, fileInfo.name);
    setState({ transcript: result });
    renderTranscript();
  });
}

$('pickAudioBtn').addEventListener('click', () => acquireAndTranscribe(() => ppro.pickLocalFile()));
$('autoExportBtn').addEventListener('click', () =>
  acquireAndTranscribe(async () => {
    throw new Error(
      'Automatic export needs a Media Encoder .epr preset path configured for your system — use "Choose audio file…" and pick an already-exported audio/video file instead (see README > Transcription).'
    );
  }).catch((err) => setState({ status: { busy: false, error: true, message: err.message } }))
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
  });
});

// ---------------------------------------------------------------------------
// Command box (Claude edit-plan)
// ---------------------------------------------------------------------------
document.querySelectorAll('#commandChips .chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    $('commandInput').value = chip.dataset.cmd;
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
    setState({ status: { busy: false, error: true, message: 'Get a transcript first (Transcript tab).' } });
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
    if (unsupported.length) {
      setState({
        status: {
          busy: false,
          error: false,
          message: `${unsupported.length} reorder/caption op(s) need manual review — see plan notes.`,
        },
      });
    }
    renderPlan(null);
    $('commandInput').value = '';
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
    div.innerHTML = `<span class="r-time">${formatTimecode(r.start)}</span> — ${r.text || r.afterWord + ' … ' + r.beforeWord || ''}`;
    box.appendChild(div);
  });
  const totalSeconds = all.reduce((sum, r) => sum + (r.end - r.start), 0);
  $('autocutSummary').textContent = all.length ? `${all.length} cut(s), ~${totalSeconds.toFixed(1)}s removed` : '';
  $('applyAutocutBtn').disabled = all.length === 0;
}

function requireTranscript() {
  const { transcript } = getState();
  if (!transcript) throw new Error('Get a transcript first (Transcript tab).');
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
    setState({ status: { busy: false, message: `Removed ${result.cutCount} range(s), ${result.secondsRemoved.toFixed(1)}s` } });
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
    $('markHighlightsBtn').disabled = selected.length === 0;
    $('buildReelBtn').disabled = selected.length === 0;
    $('applyPunchinBtn').disabled = selected.length === 0;
  })
);
$('markHighlightsBtn').addEventListener('click', () =>
  withBusy('Adding markers…', async () => highlightsFeature.markHighlights(getState().highlights, { colorByCategory: true }))
);
$('buildReelBtn').addEventListener('click', () =>
  withBusy('Building reel sequence…', async () => highlightsFeature.buildHighlightReel(getState().highlights))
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
  })
);
$('importSrtProjectBtn').addEventListener('click', () =>
  withBusy('Importing…', async () => {
    const segs = currentCaptionSegments();
    const { segmentsToSrt } = await import('./utils.js');
    await captionsFeature.importSrtAsProjectItem(segmentsToSrt(segs));
  })
);
$('createCaptionTrackBtn').addEventListener('click', () =>
  withBusy('Creating caption track…', async () => captionsFeature.createNativeCaptionTrack(currentCaptionSegments()))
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
    const translated = await dubbingFeature.translateSegments(segs, $('dubLanguage').value);
    dubbedLines = await dubbingFeature.generateDubbedLines(translated, {
      voice: $('dubVoice').value,
      onProgress: (done, total) => setBusy(true, `Generating voice ${done}/${total}…`),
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
    $('importDubBtn').disabled = false;
  })
);

let dubImportResult = null;
$('importDubBtn').addEventListener('click', () =>
  withBusy('Saving & importing…', async () => {
    dubImportResult = await dubbingFeature.saveAndImportDubbedLines(dubbedLines);
    $('placeDubBtn').disabled = false;
  })
);
$('placeDubBtn').addEventListener('click', () =>
  withBusy('Placing on timeline…', async () => {
    await dubbingFeature.placeDubbedLinesOnTimeline(dubbedLines, dubImportResult.items);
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
    $('detectBeatsBtn').disabled = !musicFile;
  })
);
$('detectBeatsBtn').addEventListener('click', () =>
  withBusy('Analyzing beats…', async () => {
    beatResult = await musicsyncFeature.detectBeats(musicFile.blob);
    const box = $('beatResults');
    box.innerHTML = `<div class="result-row">BPM: ${beatResult.bpm ?? 'unknown'} — ${beatResult.beats.length} beats detected</div>`;
    $('addBeatMarkersBtn').disabled = beatResult.beats.length === 0;
  })
);
$('addBeatMarkersBtn').addEventListener('click', () =>
  withBusy('Adding beat markers…', async () => {
    for (const t of beatResult.beats) {
      await ppro.addMarker(t, { name: 'Beat', color: 'Cyan' });
    }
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

// ---------------------------------------------------------------------------
// Initial sequence snapshot (best-effort; failures here shouldn't block the UI)
// ---------------------------------------------------------------------------
if (ppro.isInsidePremiere()) {
  ppro
    .readSequenceSnapshot()
    .then((snapshot) => setState({ sequenceSnapshot: snapshot }))
    .catch((err) => console.warn('No active sequence snapshot yet:', err.message));
} else {
  setState({ status: { busy: false, message: 'Preview mode (not running inside Premiere Pro)' } });
}
