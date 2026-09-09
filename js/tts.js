/**
 * Text-to-speech providers, used by the dubbing feature to generate a
 * translated voice track. Returns a Blob (audio/mpeg or audio/wav) per line.
 */

import { getSettings } from './settings.js';

async function speakWithOpenAI(text, { voice = 'alloy', speed = 1.0 } = {}) {
  const { openaiApiKey } = getSettings();
  if (!openaiApiKey) throw new Error('No OpenAI API key set (used for TTS). Add one in Settings.');

  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${openaiApiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ model: 'tts-1', voice, input: text, speed }),
  });
  if (!res.ok) throw new Error(`OpenAI TTS failed (${res.status}): ${await res.text()}`);
  return res.blob();
}

async function speakWithElevenLabs(text, { voiceId = '21m00Tcm4TlvDq8ikWAM' } = {}) {
  const { elevenlabsApiKey } = getSettings();
  if (!elevenlabsApiKey) throw new Error('No ElevenLabs API key set. Add one in Settings.');

  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
    method: 'POST',
    headers: {
      'xi-api-key': elevenlabsApiKey,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2' }),
  });
  if (!res.ok) throw new Error(`ElevenLabs TTS failed (${res.status}): ${await res.text()}`);
  return res.blob();
}

/**
 * VoxCPM (https://github.com/OpenBMB/VoxCPM) has no hosted cloud API — it's a
 * model you self-host, so this hits a server URL the user provides in
 * Settings rather than a fixed Anthropic-style endpoint. The request shape
 * below (`POST {baseUrl}/tts` with `text`/`prompt_wav_path`/`prompt_text`,
 * a WAV/MP3 blob back) matches a plain FastAPI wrapper around VoxCPM's
 * `generate()` call, which is the common way people front it (e.g. a
 * "VoxCPM Studio"-style local server). If your server exposes a different
 * route or body shape (for instance Gradio's auto-generated `/run/predict`),
 * this is the one place to adjust — same pattern as the Premiere API calls
 * in ppro-api.js.
 *
 * VoxCPM's released checkpoint is trained mainly on Chinese and English;
 * zero-shot cloning into other languages (Khmer included) works by feeding
 * a same-language reference clip via `promptWav`/`promptText`, but tonal
 * accuracy and pronunciation for low-resource languages isn't guaranteed —
 * listen to the output rather than trusting it blind.
 */
async function speakWithVoxCPM(text, { promptWav, promptText, language } = {}) {
  const { voxcpmBaseUrl, voxcpmPromptWav, voxcpmPromptText } = getSettings();
  if (!voxcpmBaseUrl) {
    throw new Error(
      'No VoxCPM server URL set. VoxCPM has no hosted cloud API — self-host it (https://github.com/OpenBMB/VoxCPM) and add its URL in Settings.'
    );
  }

  const res = await fetch(`${voxcpmBaseUrl.replace(/\/+$/, '')}/tts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      text,
      prompt_wav_path: promptWav || voxcpmPromptWav || undefined,
      prompt_text: promptText || voxcpmPromptText || undefined,
      language,
    }),
  });
  if (!res.ok) throw new Error(`VoxCPM TTS failed (${res.status}): ${await res.text()}`);
  return res.blob();
}

/**
 * Generate speech for `text`, and best-effort fit it into `targetSeconds` by
 * adjusting playback speed (0.75x-1.5x). True time-stretch without pitch
 * shift needs a DSP step this panel doesn't run (no ffmpeg in the UXP
 * sandbox); speed adjustment is the honest approximation, and the caller
 * (features/dubbing.js) reports how far off it landed so the editor can
 * manually trim/pad rather than being silently lied to about sync.
 */
export async function synthesize(text, { targetSeconds, voice, voiceId, provider, language, promptWav, promptText } = {}) {
  const settings = getSettings();
  const useProvider = provider || settings.ttsProvider;

  // First pass at normal speed to measure natural duration isn't possible
  // without decoding the audio, which the caller does; here we just expose
  // a speed knob the caller can re-invoke with once it knows the mismatch.
  const speed = 1.0;
  let blob;
  if (useProvider === 'voxcpm') {
    blob = await speakWithVoxCPM(text, { language, promptWav, promptText });
  } else if (useProvider === 'elevenlabs') {
    blob = await speakWithElevenLabs(text, { voiceId });
  } else {
    blob = await speakWithOpenAI(text, { voice, speed });
  }

  return { blob, provider: useProvider, requestedSpeed: speed, targetSeconds };
}

export async function resynthesizeAtSpeed(text, speed, { voice, voiceId, provider, language, promptWav, promptText } = {}) {
  const settings = getSettings();
  const useProvider = provider || settings.ttsProvider;
  if (useProvider === 'voxcpm') {
    // VoxCPM's server contract here has no speed param; caller should treat
    // the corrective pass as a no-op and fall back to reporting drift instead.
    return speakWithVoxCPM(text, { language, promptWav, promptText });
  }
  if (useProvider === 'elevenlabs') {
    // ElevenLabs has no direct speed param in this endpoint; caller should
    // fall back to OpenAI for speed-adjusted lines, or accept the mismatch.
    return speakWithElevenLabs(text, { voiceId });
  }
  const clamped = Math.min(1.5, Math.max(0.7, speed));
  return speakWithOpenAI(text, { voice, speed: clamped });
}

export default { synthesize, resynthesizeAtSpeed };
