/**
 * Speech-to-text providers. Both return a normalized shape:
 *   { words: [{ word, start, end, speaker? }], segments: [{ text, start, end, speaker? }] }
 * `segments` are sentence-level (built from word timings via punctuation/pause
 * splitting for OpenAI, or taken directly from AssemblyAI's utterances) and are
 * what the transcript panel, auto-cut, and Claude edit-plan calls all key off.
 */

import { getSettings } from './settings.js';

const SENTENCE_END = /[.!?]["')\]]?$/;
const SEGMENT_GAP_SECONDS = 0.6; // gap in speech long enough to force a new segment even mid-sentence

function wordsToSegments(words) {
  const segments = [];
  let current = null;
  for (const w of words) {
    if (!current) {
      current = { text: w.word, start: w.start, end: w.end, speaker: w.speaker, words: [w] };
      segments.push(current);
      continue;
    }
    const gap = w.start - current.end;
    const endsSentence = SENTENCE_END.test(current.text.trim());
    const speakerChanged = w.speaker && current.speaker && w.speaker !== current.speaker;
    if (gap > SEGMENT_GAP_SECONDS || (endsSentence && gap > 0.15) || speakerChanged) {
      current = { text: w.word, start: w.start, end: w.end, speaker: w.speaker, words: [w] };
      segments.push(current);
    } else {
      current.text += (/^[,.!?;:]/.test(w.word) ? '' : ' ') + w.word;
      current.end = w.end;
      current.words.push(w);
    }
  }
  return segments;
}

async function transcribeWithOpenAI(fileBlob, filename) {
  const { openaiApiKey } = getSettings();
  if (!openaiApiKey) throw new Error('No OpenAI API key set (used for transcription). Add one in Settings.');

  const form = new FormData();
  form.append('file', fileBlob, filename || 'audio.wav');
  form.append('model', 'whisper-1');
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');

  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${openaiApiKey}` },
    body: form,
  });
  if (!res.ok) throw new Error(`OpenAI transcription failed (${res.status}): ${await res.text()}`);
  const data = await res.json();

  const words = (data.words || []).map((w) => ({ word: w.word, start: w.start, end: w.end }));
  return { words, segments: wordsToSegments(words), raw: data };
}

async function transcribeWithAssemblyAI(fileBlob, filename) {
  const { assemblyaiApiKey } = getSettings();
  if (!assemblyaiApiKey) throw new Error('No AssemblyAI API key set. Add one in Settings.');

  const uploadRes = await fetch('https://api.assemblyai.com/v2/upload', {
    method: 'POST',
    headers: { authorization: assemblyaiApiKey },
    body: fileBlob,
  });
  if (!uploadRes.ok) throw new Error(`AssemblyAI upload failed (${uploadRes.status}): ${await uploadRes.text()}`);
  const { upload_url: uploadUrl } = await uploadRes.json();

  const submitRes = await fetch('https://api.assemblyai.com/v2/transcript', {
    method: 'POST',
    headers: { authorization: assemblyaiApiKey, 'content-type': 'application/json' },
    body: JSON.stringify({ audio_url: uploadUrl, speaker_labels: true, punctuate: true, format_text: true }),
  });
  if (!submitRes.ok) throw new Error(`AssemblyAI submit failed (${submitRes.status}): ${await submitRes.text()}`);
  const { id } = await submitRes.json();

  let data;
  for (;;) {
    await new Promise((r) => setTimeout(r, 2500));
    const pollRes = await fetch(`https://api.assemblyai.com/v2/transcript/${id}`, {
      headers: { authorization: assemblyaiApiKey },
    });
    data = await pollRes.json();
    if (data.status === 'completed') break;
    if (data.status === 'error') throw new Error(`AssemblyAI transcription error: ${data.error}`);
  }

  const words = (data.words || []).map((w) => ({
    word: w.text,
    start: w.start / 1000,
    end: w.end / 1000,
    speaker: w.speaker,
  }));
  const segments =
    data.utterances && data.utterances.length
      ? data.utterances.map((u) => ({
          text: u.text,
          start: u.start / 1000,
          end: u.end / 1000,
          speaker: u.speaker,
        }))
      : wordsToSegments(words);

  return { words, segments, raw: data };
}

/** fileBlob: a Blob/File of the exported/rendered audio track. filename: for content-type hints. */
export async function transcribe(fileBlob, filename) {
  const { transcriptionProvider } = getSettings();
  if (transcriptionProvider === 'assemblyai') return transcribeWithAssemblyAI(fileBlob, filename);
  return transcribeWithOpenAI(fileBlob, filename);
}

export default { transcribe, wordsToSegments };
