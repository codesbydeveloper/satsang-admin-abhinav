// Guess the Difference helpers (Milestone 3, Puzzles part 2; backend utils/puzzles.js, contract 6.6).
// Two pictures: A (the original) and B (with the differences). A difference is a circle { x, y, r }: x, y = its centre in
// 0..1 of the picture's width / height; r = its radius in 0..1 of the picture's SHORTER side, so it stays a circle on a
// wide picture. The backend is the authority on every rule; these checks only help the admin before sending.
import { currentAgeKeys } from './ageGroups';
import { commonBody, commonPublishProblems, commonSaveProblems } from './puzzles';

export const DIFFERENCES = { min: 3, max: 10 };
export const RADIUS = { min: 0.02, max: 0.2, step: 0.005, start: 0.06 };
export const ASPECT_TOLERANCE = 0.01;   // A and B: the same width / height ratio within 1 %
export const IMAGE_SIDES = [
  { side: 'a', key: 'imageA', label: 'Picture A', role: 'the original' },
  { side: 'b', key: 'imageB', label: 'Picture B', role: 'with the differences' },
];

export const round4 = (n) => Math.round(n * 10000) / 10000;
const clamp01 = (n) => Math.min(1, Math.max(0, n));

// ---------------------------------------------------------------- circle maths (the same as the backend)

/** Distances in units of the shorter side: x and y scaled by the picture's shape (picture A's, else B's, else square). */
export function scaleOf(imageA, imageB) {
  const img = imageA || imageB;
  const a = img ? img.width / img.height : 1;
  return { sx: Math.max(a, 1), sy: Math.max(1 / a, 1) };
}
export const distance = (s, p, q) => Math.hypot((p.x - q.x) * s.sx, (p.y - q.y) * s.sy);

/** A click on the shown picture → { x, y } in 0..1 (rounded as the backend stores them). rect = the picture's box on screen. */
export function pointFromClick({ clientX, clientY }, rect) {
  if (!rect.width || !rect.height || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
  return { x: round4(clamp01((clientX - rect.left) / rect.width)), y: round4(clamp01((clientY - rect.top) / rect.height)) };
}

/** Do two circles overlap? Touching is fine. */
export const overlap = (s, a, b) => distance(s, a, b) < a.r + b.r - 1e-9;

/** The first circle (index) that `circle` would overlap, ignoring index `skip` (the circle itself when moving it), or -1. */
export const overlapsWith = (s, list, circle, skip = -1) => list.findIndex((d, i) => i !== skip && overlap(s, d, circle));

/** The difference a tap { x, y } is in, or -1. Circles never overlap: at most one. (The server's hitIndex.) */
export const hitIndex = (s, list, point) => list.findIndex((d) => distance(s, point, d) <= d.r + 1e-9);

/** Same shape: the width / height ratios within 1 % of A's. */
export const sameShape = (a, b) => Math.abs(a.width / a.height - b.width / b.height) <= ASPECT_TOLERANCE * (a.width / a.height);
export const shapeProblem = (a, b) => (a && b && !sameShape(a, b)
  ? `Pictures A and B must have the same shape: A is ${a.width}×${a.height}, B is ${b.width}×${b.height}` : null);

/** The picture's URL with its version, so a replaced picture is not served from the cache. */
export const imageSrc = (img) => `${img.url}${img.url.includes('?') ? '&' : '?'}v=${img.version}`;

// ---------------------------------------------------------------- the editor's form

const toDiff = (d) => ({ x: round4(d.x), y: round4(d.y), r: round4(d.r) });

export const emptyDifferencePuzzle = () => ({ titleEn: '', titleGu: '', ageGroups: [], sortOrder: '', differences: [] });
export const fromDifferencePuzzle = (p) => ({
  titleEn: p.title.en || '', titleGu: p.title.gu || '', ageGroups: currentAgeKeys(p.ageGroups), sortOrder: String(p.sortOrder),
  differences: (p.content?.differences || []).map(toDiff),
});
/** The form → the POST / PATCH body (without the type). The pictures are uploaded on their own, never sent here. */
export const differenceBody = (f) => ({ ...commonBody(f), content: { differences: f.differences.map(toDiff) } });

/** What is wrong with each circle: { index: message }. The backend refuses these even in a draft. */
export function differenceErrors(list, s) {
  const out = {};
  list.forEach((d, i) => {
    const n = `Difference ${i + 1}`;
    if (!(d.x >= 0 && d.x <= 1 && d.y >= 0 && d.y <= 1)) out[i] = `${n} must be inside the picture`;
    else if (!(d.r >= RADIUS.min - 1e-9 && d.r <= RADIUS.max + 1e-9)) out[i] = `${n}: the size must be between ${RADIUS.min} and ${RADIUS.max}`;
    else {
      const j = list.findIndex((o, k) => k < i && overlap(s, d, o));
      if (j >= 0) out[i] = `${n} overlaps difference ${j + 1}`;
    }
  });
  return out;
}

/** What stops saving, even a draft. `images` = { imageA, imageB } of the saved puzzle (for the shape). */
export function differenceSaveProblems(f, saved = false, images = {}) {
  const out = commonSaveProblems(f, saved);
  if (f.differences.length > DIFFERENCES.max) out.push(`Use at most ${DIFFERENCES.max} differences (now ${f.differences.length})`);
  out.push(...Object.values(differenceErrors(f.differences, scaleOf(images.imageA, images.imageB))));
  return out;
}

/** What else stops publishing: both titles, an age group, both pictures of the same shape and at least 3 differences. */
export function differencePublishProblems(f, images = {}) {
  const out = commonPublishProblems(f);
  if (!images.imageA) out.push('Upload picture A (the original)');
  if (!images.imageB) out.push('Upload picture B (with the differences)');
  const shape = shapeProblem(images.imageA, images.imageB);
  if (shape) out.push(shape);
  if (f.differences.length < DIFFERENCES.min) out.push(`Mark at least ${DIFFERENCES.min} differences (now ${f.differences.length})`);
  return out;
}

/** Everything to fix before a saved puzzle can be published. */
export function differenceBlockers(p) {
  const f = fromDifferencePuzzle(p);
  return [...differenceSaveProblems(f, true, p.content || {}), ...differencePublishProblems(f, p.content || {})];
}
