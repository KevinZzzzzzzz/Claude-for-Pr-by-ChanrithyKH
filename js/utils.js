export function formatTimecode(seconds) {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const ms = Math.floor((s - Math.floor(s)) * 1000);
  const pad = (n, len = 2) => String(n).padStart(len, '0');
  return `${pad(h)}:${pad(m)}:${pad(sec)}.${pad(ms, 3)}`;
}

export function srtTimecode(seconds) {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const ms = Math.round((s - Math.floor(s)) * 1000);
  const pad = (n, len = 2) => String(n).padStart(len, '0');
  return `${pad(h)}:${pad(m)}:${pad(sec)},${pad(ms, 3)}`;
}

export function segmentsToSrt(segments) {
  return segments
    .map((seg, i) => `${i + 1}\n${srtTimecode(seg.start)} --> ${srtTimecode(seg.end)}\n${seg.text.trim()}\n`)
    .join('\n');
}

export function parseSrt(srtText) {
  const blocks = srtText.replace(/\r/g, '').trim().split(/\n\n+/);
  const toSeconds = (tc) => {
    const [h, m, rest] = tc.split(':');
    const [s, ms] = rest.split(',');
    return Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms) / 1000;
  };
  return blocks
    .map((block) => {
      const lines = block.split('\n');
      const timeLine = lines.find((l) => l.includes('-->'));
      if (!timeLine) return null;
      const [startTc, endTc] = timeLine.split('-->').map((t) => t.trim());
      const textLines = lines.slice(lines.indexOf(timeLine) + 1);
      return { start: toSeconds(startTc), end: toSeconds(endTc), text: textLines.join('\n').trim() };
    })
    .filter(Boolean);
}

/** Cheap normalized Levenshtein similarity (0-1) for duplicate-take / repeated-sentence detection. */
export function textSimilarity(a, b) {
  const s1 = a.trim().toLowerCase();
  const s2 = b.trim().toLowerCase();
  if (!s1.length && !s2.length) return 1;
  if (!s1.length || !s2.length) return 0;

  const dp = Array.from({ length: s1.length + 1 }, (_, i) => [i, ...Array(s2.length).fill(0)]);
  for (let j = 0; j <= s2.length; j += 1) dp[0][j] = j;
  for (let i = 1; i <= s1.length; i += 1) {
    for (let j = 1; j <= s2.length; j += 1) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  const distance = dp[s1.length][s2.length];
  return 1 - distance / Math.max(s1.length, s2.length);
}

export function debounce(fn, ms) {
  let handle;
  return (...args) => {
    clearTimeout(handle);
    handle = setTimeout(() => fn(...args), ms);
  };
}

/** Save text to a file the editor picks via a native save dialog (UXP), or trigger a browser download outside Premiere. */
export async function saveTextFile(filename, text) {
  try {
    // eslint-disable-next-line global-require
    const uxp = require('uxp');
    const file = await uxp.storage.localFileSystem.getFileForSaving(filename, { types: ['srt', 'txt'] });
    if (!file) return null;
    await file.write(text);
    return file.nativePath;
  } catch (_) {
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    return null;
  }
}

export default { formatTimecode, srtTimecode, segmentsToSrt, parseSrt, textSimilarity, debounce, saveTextFile };
