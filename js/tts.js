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
 * Generate speech for `text`, and best-effort fit it into `targetSeconds` by
 * adjusting playback speed (0.75x-1.5x). True time-stretch without pitch
 * shift needs a DSP step this panel doesn't run (no ffmpeg in the UXP
 * sandbox); speed adjustment is the honest approximation, and the caller
 * (features/dubbing.js) reports how far off it landed so the editor can
 * manually trim/pad rather than being silently lied to about sync.
 */
export async function synthesize(text, { targetSeconds, voice, voiceId, provider } = {}) {
  const settings = getSettings();
  const useProvider = provider || settings.ttsProvider;

  // First pass at normal speed to measure natural duration isn't possible
  // without decoding the audio, which the caller does; here we just expose
  // a speed knob the caller can re-invoke with once it knows the mismatch.
  const speed = 1.0;
  const blob =
    useProvider === 'elevenlabs'
      ? await speakWithElevenLabs(text, { voiceId })
      : await speakWithOpenAI(text, { voice, speed });

  return { blob, provider: useProvider, requestedSpeed: speed, targetSeconds };
}

export async function resynthesizeAtSpeed(text, speed, { voice, voiceId, provider } = {}) {
  const settings = getSettings();
  const useProvider = provider || settings.ttsProvider;
  if (useProvider === 'elevenlabs') {
    // ElevenLabs has no direct speed param in this endpoint; caller should
    // fall back to OpenAI for speed-adjusted lines, or accept the mismatch.
    return speakWithElevenLabs(text, { voiceId });
  }
  const clamped = Math.min(1.5, Math.max(0.7, speed));
  return speakWithOpenAI(text, { voice, speed: clamped });
}

export default { synthesize, resynthesizeAtSpeed };
