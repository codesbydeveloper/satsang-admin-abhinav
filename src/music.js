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

// The single admin-uploaded sounds (backend /admin/music/{key}: GET / PUT upload-or-replace / DELETE; all the same
// file rules and shape as the jingle). Each one is shown as a card with a preview player on the Music page.
export const SOUNDS = [
  { key: 'jingle', title: 'Opening jingle', noun: 'jingle', the: 'the opening jingle',
    about: 'The short sound the app plays when it opens. None uploaded: the app plays no opening sound.',
    none: 'No opening jingle uploaded.', removed: 'The app will play no opening sound until a new jingle is uploaded.' },
  { key: 'onboarding', title: 'Setup background music', noun: 'setup music', the: 'the setup background music',
    about: 'The music the app loops on the Welcome, Sign up and profile setup screens. None uploaded: those screens play no music.',
    none: 'No setup background music uploaded.', removed: 'The Welcome, Sign up and profile setup screens will play no music until new setup music is uploaded.' },
  { key: 'congrats', title: 'Congratulations sound', noun: 'congrats sound', the: 'the congratulations sound',
    about: 'The sound the app plays once on the Congratulations page. None uploaded: that page plays no sound.',
    none: 'No congratulations sound uploaded.', removed: 'The Congratulations page will play no sound until a new congrats sound is uploaded.' },
];
export const soundOf = (key) => SOUNDS.find((s) => s.key === key);
// "setup music" → "Setup music" (toasts and the start of button labels).
export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
