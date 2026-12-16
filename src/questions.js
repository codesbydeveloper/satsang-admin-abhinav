// Helpers for the Question Bank pages (M3 chunk 3.1B; backend 3.1A /admin/questions, /admin/quiz-groups).
// The backend is the authority on every rule; the checks here only help the admin before sending.

import { AGE_GROUPS, currentAgeKeys, OLD_AGE_GROUPS, sortAgeKeys } from './ageGroups';

export const MODES = [{ key: 'satsang', label: 'Satsang' }, { key: 'sanatan', label: 'Sanatan' }];
export const TYPES = [
  { key: 'multiple_choice', label: 'Multiple choice', min: 2, max: 6 },
  { key: 'multi_select', label: 'Multi-select', min: 2, max: 6 },
  { key: 'true_false', label: 'True / False', min: 2, max: 2 },
  { key: 'arrange_order', label: 'Arrange in order', min: 2, max: 8 },
];
export const DIFFICULTIES = [{ key: 'easy', label: 'Easy' }, { key: 'medium', label: 'Medium' }, { key: 'hard', label: 'Hard' }];
export const USE_IN = [{ key: 'both', label: 'Quizzes + games' }, { key: 'quizzes', label: 'Quizzes' }, { key: 'games', label: 'Games' }];
export const STATUSES = [{ key: 'draft', label: 'Draft', tone: 'muted' }, { key: 'published', label: 'Published', tone: 'ok' }, { key: 'archived', label: 'Archived', tone: 'warn' }];
export const GROUP_TYPES = [{ key: 'sabha_range', label: 'Sabha range' }, { key: 'topic', label: 'Topic' }];
export const MIN_PUBLISHED = 20;   // the backend's warning threshold (counts send it as `threshold`)
export const LIMITS = { text: 1000, option: 500, explanation: 2000, groupName: 100, imageMb: 5, sheetMb: 5 };

// ---------------------------------------------------------------- text limits (the backend's questionLimits)
// Most characters of a question and of each option, English and Gujarati each. The server's GET /admin/questions/config
// decides; these are used until it answers, or when it fails.
export const DEFAULT_TEXT_LIMITS = { question: 120, option: 75 };
/** GET /admin/questions/config → { question, option }. */
export const textLimitsOf = (r) => {
  const n = (v, fallback) => (Number.isInteger(v) && v > 0 ? v : fallback);
  return { question: n(r?.limits?.questionMax, DEFAULT_TEXT_LIMITS.question), option: n(r?.limits?.optionMax, DEFAULT_TEXT_LIMITS.option) };
};
/** Characters as the server counts them: Unicode code points of the trimmed NFC text (સ્વામી = 6). */
export const textLength = (s) => [...(s || '').normalize('NFC').trim()].length;
/** '' up to 90 % of the limit, 'near' above it, 'over' past the limit. */
export const lengthTone = (n, max) => (n > max ? 'over' : n * 10 > max * 9 ? 'near' : '');
/** The texts over the limits, in the server's words: [{ field, message }]. q = the form, or anything with the same texts. */
export function lengthProblems(q, limits = DEFAULT_TEXT_LIMITS) {
  return [
    ['textEn', q.textEn, limits.question, 'English question'], ['textGu', q.textGu, limits.question, 'Gujarati question'],
    ...q.options.flatMap((o, i) => [[`options.${i}.textEn`, o.textEn, limits.option, `English option ${i + 1}`], [`options.${i}.textGu`, o.textGu, limits.option, `Gujarati option ${i + 1}`]]),
  ].map(([field, value, max, what]) => ({ field, n: textLength(value), max, what })).filter((p) => p.n > p.max)
    .map(({ field, n, max, what }) => ({ field, message: `${what} is ${n} characters (max ${max})` }));
}
/** The same for a question from the backend (the list). */
export const questionLengthProblems = (q, limits) => lengthProblems({
  textEn: q.text.en, textGu: q.text.gu, options: (q.options || []).map((o) => ({ textEn: o.text.en, textGu: o.text.gu })),
}, limits);

const labelOf = (list) => (key) => list.find((x) => x.key === key)?.label ?? key ?? '—';
export const modeLabel = labelOf(MODES);
export const typeLabel = labelOf(TYPES);
export const difficultyLabel = labelOf(DIFFICULTIES);
export const useInLabel = labelOf(USE_IN);
export const groupTypeLabel = labelOf(GROUP_TYPES);
export const statusOf = (key) => STATUSES.find((s) => s.key === key) || { key, label: key, tone: 'muted' };
export const typeLimits = (type) => TYPES.find((t) => t.key === type) || TYPES[0];

// True / False always has these two options (English + Gujarati), in this order.
export const TRUE_FALSE = [{ textEn: 'True', textGu: 'સાચું' }, { textEn: 'False', textGu: 'ખોટું' }];

let seq = 0;
const key = () => `o${++seq}`;
const opt = (o = {}) => ({ key: key(), textEn: o.textEn || '', textGu: o.textGu || '', isCorrect: !!o.isCorrect });

// Reading a question's modes, quiz groups and age groups. The backend has sent several shapes over time (modes /
// quizGroups / quizGroupIds since 19dbc46, mode / quizGroup / quizGroupId before), lists may arrive as comma strings,
// ids as strings: every reader takes the first non-empty form, so opening a question never shows "0 chosen" for values
// it has (and saving never erases them).
const listOf = (v) => {
  if (Array.isArray(v)) return v.filter((x) => x != null && x !== '');
  if (typeof v === 'string') return v.split(',').map((s) => s.trim()).filter(Boolean);
  return v != null && v !== '' ? [v] : [];
};
const firstList = (...candidates) => candidates.map(listOf).find((l) => l.length) || [];
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

/** Every mode of a question (`modes`, else `mode`), in the MODES order. */
export const modesOf = (q) => {
  const list = firstList(q?.modes, q?.mode).map((m) => (typeof m === 'object' ? m.key ?? m.mode : m)).map((m) => norm(m));
  return MODES.map((m) => m.key).filter((k) => list.includes(k));
};
/** Every quiz-group id of a question (`quizGroupIds`, else `quizGroups`, else `quizGroup` / `quizGroupId`), as numbers. */
export const groupIdsOf = (q) => {
  const ids = firstList(q?.quizGroupIds, q?.quizGroups, q?.quizGroup, q?.quizGroupId)
    .map((g) => Number(typeof g === 'object' ? g.id : g)).filter((n) => Number.isInteger(n) && n > 0);
  return [...new Set(ids)];
};
/** Every quiz group of a question as objects (for names); ids alone are looked up in `all` (the quiz-group list). */
export const groupsOf = (q, all = []) => {
  const objs = firstList(q?.quizGroups, q?.quizGroup).filter((g) => typeof g === 'object');
  if (objs.length) return objs;
  return groupIdsOf(q).map((id) => all.find((g) => Number(g.id) === id) || { id, name: { en: `#${id}`, gu: null } });
};
/** Every age-group key of a question, in age order: keys, labels ("Yuvak/Yuvati A") or { key } objects; `ageGroups`, else `ageGroup`.
 *  Old keys ("Kishors/Kishoris A"/"B") are kept, so the list can show them as "Kishor/Kishori (old)". */
export const ageGroupsOf = (q) => {
  const raw = firstList(q?.ageGroups, q?.ageGroup).map((a) => (typeof a === 'object' ? a.key ?? a.ageGroup : a)).map(norm);
  const known = [...AGE_GROUPS, ...Object.keys(OLD_AGE_GROUPS).map((key) => ({ key, label: key }))];
  return sortAgeKeys(known.filter((g) => raw.includes(norm(g.key)) || raw.includes(norm(g.label))).map((g) => g.key));
};

/** A new question's form. One question can be in both modes and in several quiz groups. */
export const emptyForm = (mode = 'satsang') => ({
  modes: [mode], quizGroupIds: [], ageGroups: [], difficulty: 'easy', type: 'multiple_choice', useIn: 'both',
  textEn: '', textGu: '', explanationEn: '', explanationGu: '',
  options: [opt({ isCorrect: true }), opt(), opt()],
});

/** A question from the backend → the form. Arrange items are listed in their correct order. */
export function fromQuestion(q) {
  let options = q.options.map((o) => opt({ textEn: o.text.en, textGu: o.text.gu, isCorrect: o.isCorrect }));
  if (q.type === 'arrange_order') {
    const pos = q.options.map((o, i) => o.correctPosition ?? i + 1);
    options = options.map((o, i) => ({ ...o, isCorrect: false, pos: pos[i] })).sort((a, b) => a.pos - b.pos).map(({ pos: _p, ...o }) => o);
  }
  return {
    modes: modesOf(q), quizGroupIds: groupIdsOf(q), ageGroups: currentAgeKeys(ageGroupsOf(q)), difficulty: q.difficulty,
    type: q.type, useIn: q.useIn || 'both', textEn: q.text.en || '', textGu: q.text.gu || '',
    explanationEn: q.explanation.en || '', explanationGu: q.explanation.gu || '', options,
  };
}

const t = (s) => (s || '').trim() || null;

/** The form → the POST / PATCH body. Arrange: the list order is the correct order (correctPosition 1..n). */
export function toBody(f) {
  return {
    modes: MODES.map((m) => m.key).filter((k) => f.modes.includes(k)),
    quizGroupIds: [...f.quizGroupIds].map(Number).sort((a, b) => a - b), type: f.type, difficulty: f.difficulty, useIn: f.useIn,
    ageGroups: [...f.ageGroups], textEn: t(f.textEn), textGu: t(f.textGu), explanationEn: t(f.explanationEn), explanationGu: t(f.explanationGu),
    options: f.options.map((o, i) => (f.type === 'arrange_order'
      ? { textEn: t(o.textEn), textGu: t(o.textGu), correctPosition: i + 1 }
      : { textEn: t(o.textEn), textGu: t(o.textGu), isCorrect: !!o.isCorrect })),
  };
}

/** Only the fields that changed (options are sent whole, and always when the type changes). */
export function patchOf(before, after) {
  const a = toBody(before); const b = toBody(after);
  const out = {};
  for (const k of Object.keys(b)) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out[k] = b[k];
  if (out.type && !out.options) out.options = b.options;
  return out;
}

/** Ticks / unticks a mode. At least one stays ticked; unticking a mode drops its quiz groups. */
export function toggleMode(f, mode, on, groups = []) {
  if (on) return f.modes.includes(mode) ? f : { ...f, modes: [...f.modes, mode] };
  const modes = f.modes.filter((m) => m !== mode);
  if (modes.length === 0) return f;
  const modeOfGroup = new Map(groups.map((g) => [Number(g.id), g.mode]));
  return { ...f, modes, quizGroupIds: f.quizGroupIds.filter((id) => modes.includes(modeOfGroup.get(Number(id)))) };
}
/** Ticks / unticks a quiz group. */
export const toggleGroup = (f, id, on) => ({
  ...f, quizGroupIds: on ? [...new Set([...f.quizGroupIds, Number(id)])] : f.quizGroupIds.filter((x) => x !== Number(id)),
});

/**
 * A warning, never a block: both modes are ticked but every chosen quiz group belongs to one mode, so in the other mode
 * the question is in no quiz group. null = nothing to say.
 */
export function modeGroupWarning(f, groups = []) {
  if (f.modes.length < 2 || f.quizGroupIds.length === 0) return null;
  const used = new Set(groups.filter((g) => f.quizGroupIds.includes(Number(g.id))).map((g) => g.mode));
  if (used.size !== 1) return null;
  const [only] = used;
  const other = f.modes.find((m) => m !== only);
  return `Both modes are ticked, but every quiz group chosen is ${modeLabel(only)}. In ${modeLabel(other)} this question is in no quiz group: add a ${modeLabel(other)} group too, or untick ${modeLabel(other)}.`;
}

/** Switching the type keeps what fits: True / False gets its two fixed options, the others keep the texts. */
export function changeType(f, type) {
  if (type === f.type) return f;
  const { max } = typeLimits(type);
  let options;
  if (type === 'true_false') {
    const was = f.type === 'true_false' ? f.options : null;
    options = TRUE_FALSE.map((x, i) => opt({ ...x, isCorrect: was ? was[i]?.isCorrect : i === 0 }));
  } else {
    const src = f.type === 'true_false' ? [opt(), opt()] : f.options;
    options = src.slice(0, max).map((o) => ({ ...o, isCorrect: type === 'arrange_order' ? false : o.isCorrect }));
    if (type === 'multiple_choice') {
      const first = options.findIndex((o) => o.isCorrect);
      options = options.map((o, i) => ({ ...o, isCorrect: i === (first < 0 ? 0 : first) }));
    }
  }
  return { ...f, type, options };
}

export const addOption = (f) => (f.options.length >= typeLimits(f.type).max ? f : { ...f, options: [...f.options, opt()] });
export function removeOption(f, i) {
  if (f.options.length <= typeLimits(f.type).min) return f;
  let options = f.options.filter((_o, j) => j !== i);
  if (f.type === 'multiple_choice' && !options.some((o) => o.isCorrect)) options = options.map((o, j) => ({ ...o, isCorrect: j === 0 }));
  return { ...f, options };
}
/** Marks option i correct: one only (multiple choice, true / false) or toggles it (multi-select). */
export function markCorrect(f, i, on = true) {
  if (f.type === 'multi_select') return { ...f, options: f.options.map((o, j) => (j === i ? { ...o, isCorrect: on } : o)) };
  return { ...f, options: f.options.map((o, j) => ({ ...o, isCorrect: j === i })) };
}
/** Moves option `from` to position `to` (drag and drop, or the up / down buttons). */
export function moveOption(f, from, to) {
  if (to < 0 || to >= f.options.length || from === to) return f;
  const options = [...f.options];
  const [o] = options.splice(from, 1);
  options.splice(to, 0, o);
  return { ...f, options };
}

/**
 * The same type rules the server checks on every save (drafts too). The server answers 400 QUESTION_INVALID anyway;
 * this only lets the panel explain it before sending. [{ field, message }].
 */
export function structureProblems(f) {
  const out = [];
  const add = (field, message) => out.push({ field, message });
  const lim = typeLimits(f.type);
  if (!f.modes?.length) add('modes', 'Tick at least one mode');
  if (!t(f.textEn) && !t(f.textGu)) add('text', 'Write the question (English or Gujarati)');
  if (f.options.length < lim.min || f.options.length > lim.max) add('options', `${lim.label} needs ${lim.min} to ${lim.max} options`);
  f.options.forEach((o, i) => { if (!t(o.textEn) && !t(o.textGu)) add(`options.${i}`, `Option ${i + 1} has no text`); });
  const correct = f.options.filter((o) => o.isCorrect).length;
  if ((f.type === 'multiple_choice' || f.type === 'true_false') && correct !== 1) add('options', 'Mark exactly 1 correct option');
  if (f.type === 'multi_select' && correct < 1) add('options', 'Mark at least 1 correct option');
  return out;
}

/** Fisher–Yates with an injectable random (tests). Never returns the given (correct) order, like the app. */
export function shuffleItems(items, random = Math.random) {
  if (items.length < 2) return [...items];
  const same = (x) => x.every((it, i) => it === items[i]);
  for (let tries = 0; tries < 20; tries++) {
    const x = [...items];
    for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; }
    if (!same(x)) return x;
  }
  return [...items.slice(1), items[0]];   // a rotation is never the given order
}

/** Correct answers as a % (backend correctRate 0..1), or null before anyone answered. */
export const correctPercent = (stats) => (stats && stats.correctRate != null ? Math.round(stats.correctRate * 100) : null);

/** List / export filters → query params (empty values are left out by api()). tooLong is not one: the server has no such filter. */
export const filterParams = (f) => ({
  mode: f.mode, ageGroup: f.ageGroup, quizGroupId: f.quizGroupId, type: f.type, difficulty: f.difficulty,
  status: f.status, useIn: f.useIn, search: (f.search || '').trim(),
});
export const EMPTY_FILTERS = { mode: '', ageGroup: '', quizGroupId: '', type: '', difficulty: '', status: '', useIn: '', tooLong: '', search: '' };

const ext = (name = '') => (/\.([^.]+)$/.exec(name)?.[1] || '').toLowerCase();

/** A picture for a question: PNG / JPEG, ≤ 5 MB (the server also checks the bytes and ≤ 4096 px). null = fine. */
export function imageError(file) {
  if (!file) return 'Choose a picture.';
  if (!['png', 'jpg', 'jpeg'].includes(ext(file.name))) return 'Only PNG or JPEG pictures can be uploaded.';
  if (!file.size) return 'This file is empty.';
  if (file.size > LIMITS.imageMb * 1024 * 1024) return `The picture can be at most ${LIMITS.imageMb} MB.`;
  return null;
}

/** The question sheet for an import: .xlsx or .csv, ≤ 5 MB. null = fine. */
export function sheetError(file) {
  if (!file) return 'Choose the question sheet.';
  if (!['xlsx', 'csv'].includes(ext(file.name))) return 'Upload the question sheet as .xlsx or .csv.';
  if (!file.size) return 'This file is empty.';
  if (file.size > LIMITS.sheetMb * 1024 * 1024) return `The sheet can be at most ${LIMITS.sheetMb} MB.`;
  return null;
}

/** A clear sentence for an upload error from the server (picture or sheet). */
export function uploadErrorMessage(e) {
  switch (e?.code) {
    case 'FILE_TOO_LARGE': return `The file is larger than ${LIMITS.imageMb} MB. Choose a smaller file.`;
    case 'FILE_TYPE_NOT_ALLOWED': return e.message || 'This type of file cannot be uploaded.';
    case 'IMAGE_INVALID': return 'This file is not a valid PNG or JPEG picture.';
    default: return e?.message || String(e);
  }
}

/** Why an import row was skipped, in words. */
export function skipReason(r) {
  if (r.reason === 'example') return 'Example row';
  if (r.reason === 'already_in_bank') return `Already in the bank${r.questionId ? ` (#${r.questionId})` : ''}`;
  if (r.reason === 'not_ready') return `Status is “${r.sheetStatus || 'empty'}”, not “Reviewed - ready to import”`;
  return 'Skipped';
}

/** Saves a Blob as a file in the browser. */
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
