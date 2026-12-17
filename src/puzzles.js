// Helpers for the Puzzles page (Milestone 3, Puzzles parts 1-3; backend /admin/puzzles, docs/postman-puzzles.md).
// Word Search here; Guess the Difference in differences.js, Jigsaw in jigsaw.js.
// The backend is the authority on every rule; the checks here only help the admin before sending.
import { AGE_GROUPS, currentAgeKeys } from './ageGroups';
import { DIFFICULTIES } from './questions';

export const PUZZLE_TYPES = [
  { key: 'word_search', label: 'Word Search' },
  { key: 'guess_difference', label: 'Guess the Difference' },
  { key: 'jigsaw', label: 'Jigsaw' },
];
export const PUZZLE_STATUSES = [{ key: 'draft', label: 'Draft', tone: 'muted' }, { key: 'published', label: 'Published', tone: 'ok' }];
export const puzzleStatus = (key) => PUZZLE_STATUSES.find((s) => s.key === key) || { key, label: key, tone: 'muted' };
// The same three levels as the questions, with their badge colour. The backend's default is medium.
const DIFFICULTY_TONES = { easy: 'ok', medium: 'amber', hard: 'err' };
export const PUZZLE_DIFFICULTIES = DIFFICULTIES.map((d) => ({ ...d, tone: DIFFICULTY_TONES[d.key] }));
export const DEFAULT_DIFFICULTY = 'medium';
export const puzzleDifficulty = (key = DEFAULT_DIFFICULTY) => PUZZLE_DIFFICULTIES.find((d) => d.key === key) || { key, label: key, tone: 'muted' };
export const LIMITS = { title: 100, word: 60, hint: 200, sortOrder: 10000 };
export const WORDS = { min: 5, max: 20 };      // per language
export const LETTERS = { min: 2, max: 12 };    // per word
export const LANGS = [
  { lang: 'en', list: 'wordsEn', title: 'titleEn', name: 'English', script: /^\p{Script=Latin}[\p{Script=Latin}\p{M}'’-]*$/u },
  { lang: 'gu', list: 'wordsGu', title: 'titleGu', name: 'Gujarati', script: /^(?=\p{L})[\p{Script=Gujarati}‌‍-]+$/u },
];

export const puzzleName = (p) => p.title.en || p.title.gu || `Puzzle #${p.id}`;
export const isAllAges = (ageGroups) => AGE_GROUPS.every((g) => ageGroups.includes(g.key));

// ---------------------------------------------------------------- letters (the same rule as the backend's utils/puzzles.js)

const segmenter = new Intl.Segmenter('gu', { granularity: 'grapheme' });
export const clean = (s) => (s || '').normalize('NFC').trim();

/** A word as grid letters, one per cell. A Gujarati conjunct or vowel sign stays in its letter (સ્વામી → સ્વા, મી). */
export function lettersOf(word) {
  const out = [];
  for (const { segment } of segmenter.segment(clean(word).replace(/[\s'’-]/g, ''))) {
    const last = out.length - 1;
    if (last >= 0 && /્‍?$/.test(out[last]) && /^[ક-હૹ]/.test(segment)) out[last] += segment;
    else out.push(segment);
  }
  return out.map((l) => l.toUpperCase());
}
const wordKey = (word) => lettersOf(word).join('');

// ---------------------------------------------------------------- the editor's form

let seq = 0;
export const newRow = (w = {}) => ({ key: `w${++seq}`, word: w.word || '', hint: w.hint || '' });
const blankRows = () => Array.from({ length: WORDS.min }, () => newRow());

/** The fields every type shares: a new puzzle's, and a saved one's (backend view → form). */
export const emptyCommon = () => ({ titleEn: '', titleGu: '', difficulty: DEFAULT_DIFFICULTY, ageGroups: [], sortOrder: '' });
export const fromCommon = (p) => ({
  titleEn: p.title.en || '', titleGu: p.title.gu || '', difficulty: p.difficulty || DEFAULT_DIFFICULTY,
  ageGroups: currentAgeKeys(p.ageGroups), sortOrder: String(p.sortOrder),
});
export const emptyPuzzle = () => ({ ...emptyCommon(), wordsEn: blankRows(), wordsGu: blankRows() });
export const fromPuzzle = (p) => ({
  ...fromCommon(p),
  wordsEn: p.content.wordsEn.map((w) => newRow(w)), wordsGu: p.content.wordsGu.map((w) => newRow(w)),
});

/** Rows with nothing in them are left out everywhere. */
const filled = (rows) => rows.filter((r) => clean(r.word) || clean(r.hint));
const toWords = (rows) => filled(rows).map((r) => ({ word: clean(r.word), hint: clean(r.hint) || null }));

/** The form → the POST body (without the type). An empty sort order is left out: the server puts the puzzle last. */
export function puzzleBody(f) {
  return { ...commonBody(f), content: { wordsEn: toWords(f.wordsEn), wordsGu: toWords(f.wordsGu) } };
}

/** The fields every type shares, as the start of the POST / PATCH body. */
export function commonBody(f) {
  const sort = String(f.sortOrder).trim();
  return { titleEn: clean(f.titleEn) || null, titleGu: clean(f.titleGu) || null, difficulty: f.difficulty, ageGroups: [...f.ageGroups], ...(sort ? { sortOrder: Number(sort) } : {}) };
}

/** Only the fields that changed; the content is always sent whole. `body` = the type's form → body. */
export function puzzlePatch(before, after, body = puzzleBody) {
  const a = body(before); const b = body(after);
  return Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((k) => [k, b[k]]));
}

/** What is wrong with each word of one list: { rowKey: message }. Empty rows are fine. */
export function wordErrors(rows, { name, script }) {
  const out = {};
  const seen = new Set();
  for (const r of filled(rows)) {
    const word = clean(r.word);
    const key = wordKey(word);
    const n = lettersOf(word).length;
    if (!word) out[r.key] = 'Write the word for this hint, or remove the row';
    else if (/\s/.test(word)) out[r.key] = `“${word}” has a space: use one word`;
    else if (!script.test(word)) out[r.key] = `“${word}” must be written in ${name} letters`;
    else if (n < LETTERS.min || n > LETTERS.max) out[r.key] = `“${word}” must have ${LETTERS.min} to ${LETTERS.max} letters (now ${n})`;
    else if (seen.has(key)) out[r.key] = `“${word}” is in the list twice`;
    seen.add(key);
  }
  return out;
}

/** The title (optional for a Jigsaw) and sort order checks every type shares (they stop even a draft). */
export function commonSaveProblems(f, saved = false, { titleOptional = false } = {}) {
  const out = [];
  if (!titleOptional && !clean(f.titleEn) && !clean(f.titleGu)) out.push('Write the title (English or Gujarati)');
  const sort = String(f.sortOrder).trim();
  if (sort ? !/^\d+$/.test(sort) || Number(sort) > LIMITS.sortOrder : saved) out.push(`Sort order must be a whole number from 0 to ${LIMITS.sortOrder}`);
  return out;
}
/** Both titles (optional for a Jigsaw) and an age group: what every type needs before publishing. */
export function commonPublishProblems(f, { titleOptional = false } = {}) {
  const out = [];
  if (!titleOptional) for (const l of LANGS) if (!clean(f[l.title])) out.push(`Add the ${l.name} title`);
  if (!f.ageGroups.length) out.push('Choose at least 1 age group');
  return out;
}

/** What stops saving, even a draft: messages. `saved` = the puzzle exists (its sort order cannot be emptied). */
export function saveProblems(f, saved = false) {
  const out = commonSaveProblems(f, saved);
  for (const l of LANGS) for (const m of Object.values(wordErrors(f[l.list], l))) out.push(`${l.name}: ${m}`);
  return out;
}

/** What else stops publishing (a draft may still be incomplete): messages. */
export function publishProblems(f) {
  const out = commonPublishProblems(f);
  for (const l of LANGS) {
    const n = f[l.list].filter((r) => clean(r.word)).length;
    if (n < WORDS.min) out.push(`Add at least ${WORDS.min} ${l.name} words (now ${n})`);
  }
  return out;
}

/** Everything to fix before a saved puzzle can be published. */
export function puzzleBlockers(p) { const f = fromPuzzle(p); return [...saveProblems(f, true), ...publishProblems(f)]; }

// ---------------------------------------------------------------- Featured Today (New York days, 'YYYY-MM-DD')

/** Calendar days only, so no time zone can shift them. */
export const addDays = (date, n) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const dayLabel = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

// ---------------------------------------------------------------- Sparks rules (the backend's appSettings.js PUZZLE_SETTINGS)

export const PUZZLE_RULES = [
  { key: 'minSecondsPerWord', label: 'Minimum seconds per word', min: 0, max: 60, hint: 'Word Search: the fastest believable time per word. A puzzle finished faster earns no Sparks.' },
  { key: 'minSecondsPerDifference', label: 'Minimum seconds per difference', min: 0, max: 60, hint: 'Guess the Difference: the fastest believable time per difference. A puzzle finished faster earns no Sparks.' },
  { key: 'minSecondsPerPiece', label: 'Minimum seconds per piece', min: 0, max: 60, hint: 'Jigsaw: the fastest believable time per piece. A puzzle finished faster earns no Sparks.' },
  { key: 'jigsawSessionMinutes', label: 'Jigsaw session minutes', min: 10, max: 1440, hint: 'How long a started Jigsaw stays valid, pauses included. After that the player starts again.' },
  { key: 'rewardsPerPuzzlePerDay', label: 'Rewards per puzzle per day', min: 1, max: 100, hint: 'How many times a player can earn Sparks from the same puzzle in one New York day.' },
  { key: 'featuredBonus', label: 'Featured bonus', min: 0, max: 10000, hint: 'Extra Sparks for the Featured Today puzzle.' },
];
