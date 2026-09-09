/**
 * API keys and preferences. UXP does not ship a first-class secure-credential
 * store on every host app, so this uses localStorage (sandboxed per-plugin,
 * not synced anywhere) and is upfront about that in the Settings panel copy.
 * Nothing here is ever sent anywhere except the provider it belongs to.
 */

const STORAGE_KEY = 'claude-copilot:settings:v1';

const DEFAULTS = {
  anthropicApiKey: '',
  claudeModel: 'claude-sonnet-5',
  transcriptionProvider: 'openai', // 'openai' | 'assemblyai'
  openaiApiKey: '',
  assemblyaiApiKey: '',
  ttsProvider: 'openai', // 'openai' | 'elevenlabs' | 'voxcpm'
  elevenlabsApiKey: '',
  voxcpmBaseUrl: '',
  voxcpmPromptWav: '',
  voxcpmPromptText: '',
  fillerWords: ['um', 'uh', 'uhh', 'umm', 'like', 'you know', 'sort of', 'kind of', 'i mean', 'so yeah'],
  silenceThresholdDb: -40,
  minSilenceMs: 400,
  minPauseKeepMs: 120,
};

let cache = null;

function load() {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    cache = raw ? { ...DEFAULTS, ...JSON.parse(raw) } : { ...DEFAULTS };
  } catch (_) {
    cache = { ...DEFAULTS };
  }
  return cache;
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
  } catch (err) {
    console.error('Failed to persist settings', err);
  }
}

export function getSettings() {
  return { ...load() };
}

export function updateSettings(partial) {
  cache = { ...load(), ...partial };
  persist();
  return getSettings();
}

export function getSetting(key) {
  return load()[key];
}

export default { getSettings, updateSettings, getSetting };
