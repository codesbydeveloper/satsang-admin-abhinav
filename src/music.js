// Helpers for the Music page (M2 chunk 2.4C; backend 2.4A /admin/music).

// Used until the first GET /admin/music answers (the server's limits win after that).
export const DEFAULT_LIMITS = { maxBytes: 10 * 1024 * 1024, maxMb: 10, extensions: ['mp3', 'ogg', 'm4a'], featuredSlots: 3 };
export const TITLE_MAX = 100;
export const ACCEPT = '.mp3,.ogg,.m4a,audio/mpeg,audio/ogg,audio/mp4,audio/x-m4a';

// 183.4 → "3:03"; 3725 → "1:02:05".
export function fmtDuration(sec) {
  const s = Math.round(Number(sec));
  if (!Number.isFinite(s) || s < 0) return '—';
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

// Bytes → "820 KB" / "3.2 MB".
export function fmtSize(bytes) {
  const b = Number(bytes);
  if (!Number.isFinite(b) || b < 0) return '—';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}

const extOf = (name = '') => (/\.([^.]+)$/.exec(name)?.[1] || '').toLowerCase();
const typeList = (limits) => limits.extensions.map((e) => e.toUpperCase()).join(', ').replace(/, ([^,]+)$/, ' or $1');

// Checks a chosen file before uploading (the server checks it again, including the bytes). null = fine.
export function fileError(file, limits = DEFAULT_LIMITS) {
  if (!file) return 'Choose an audio file.';
  if (!limits.extensions.includes(extOf(file.name))) return `Only ${typeList(limits)} files can be uploaded.`;
  if (!file.size) return 'This file is empty.';
  if (file.size > limits.maxBytes) return `This file is ${fmtSize(file.size)}: the limit is ${limits.maxMb} MB.`;
  return null;
}

// A clear sentence for an upload error from the server.
export function uploadErrorMessage(e, limits = DEFAULT_LIMITS) {
  switch (e?.code) {
    case 'FILE_TOO_LARGE': return `This file is larger than ${limits.maxMb} MB. Choose a smaller file.`;
    case 'FILE_TYPE_NOT_ALLOWED': return `Only ${typeList(limits)} audio files can be uploaded.`;
    case 'AUDIO_INVALID': return `This file is not a playable ${typeList(limits)} file. It may be damaged, or renamed from another format.`;
    case 'FILE_REQUIRED': return 'Choose an audio file.';
    default: return e?.message || String(e);
  }
}

// The saved slots as the PUT /featured body: [slot 1, slot 2, slot 3] track ids or null.
export function slotsOf(tracks, count = DEFAULT_LIMITS.featuredSlots) {
  return Array.from({ length: count }, (_, i) => tracks.find((t) => t.slot === i + 1)?.id ?? null);
}

export const sameSlots = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
