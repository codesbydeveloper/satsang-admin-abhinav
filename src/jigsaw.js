// Jigsaw helpers (Milestone 3, Puzzles part 3; backend utils/puzzles.js + utils/appSettings.js, contract 6.6).
// One picture. The app cuts it into rows × cols pieces: the count of the age group (puzzleRules.jigsawPieces), one step
// smaller or bigger for an easy / hard puzzle. The backend is the authority; this only previews it and helps the admin.
import { AGE_GROUPS } from './ageGroups';
import { commonBody, commonPublishProblems, commonSaveProblems, emptyCommon, fromCommon } from './puzzles';

// ---------------------------------------------------------------- pieces (the same rule as the backend)

/** The allowed piece counts: grids of n × n or n × (n + 1), 4 (2 × 2) to 100 (10 × 10). */
export const JIGSAW_PIECES = [4, 6, 9, 12, 16, 20, 25, 30, 36, 42, 49, 56, 64, 72, 81, 90, 100];
/** The backend's defaults, used in the preview when the settings cannot be read (they are Full Admin only). */
export const DEFAULT_JIGSAW_RULES = {
  jigsawPieces: { Shishu: 9, 'Bals/Balikas A': 12, 'Bals/Balikas B': 16, 'Bals/Balikas C': 25, 'Kishors/Kishoris': 36, 'Yuvak/Yuvatis A': 49, 'Yuvaks/Yuvatis B': 49, Vadil: 25 },
  jigsawRotation: { Shishu: false, 'Bals/Balikas A': false, 'Bals/Balikas B': false, 'Bals/Balikas C': true, 'Kishors/Kishoris': true, 'Yuvak/Yuvatis A': true, 'Yuvaks/Yuvatis B': true, Vadil: true },
};

/** 12 → { rows: 3, cols: 4 }. Never more rows than columns, whatever the picture's shape. */
export function gridOf(pieces) {
  const rows = Math.floor(Math.sqrt(pieces));
  return { rows, cols: pieces / rows };
}
/** The age group's count (medium) for a difficulty: easy / hard = the next smaller / bigger allowed count, always 4 to 100. */
export function piecesFor(agePieces, difficulty) {
  const i = JIGSAW_PIECES.indexOf(agePieces) + ({ easy: -1, hard: 1 }[difficulty] || 0);
  return JIGSAW_PIECES[Math.min(Math.max(i, 0), JIGSAW_PIECES.length - 1)];
}
/** How a picture is cut for an age group and difficulty: { rows, cols, pieces, rotation }. rules = the server's puzzleRules. */
export function cutFor(rules, ageGroup, difficulty) {
  const of = (k) => rules?.[k]?.[ageGroup] ?? DEFAULT_JIGSAW_RULES[k][ageGroup];
  const pieces = piecesFor(of('jigsawPieces'), difficulty);
  return { ...gridOf(pieces), pieces, rotation: of('jigsawRotation') };
}
/** The cuts inside a width × height picture, in its pixels: { xs, ys } (the picture's edges are not cuts). */
export const gridLines = ({ rows, cols }, width, height) => ({
  xs: Array.from({ length: cols - 1 }, (_, i) => ((i + 1) * width) / cols),
  ys: Array.from({ length: rows - 1 }, (_, i) => ((i + 1) * height) / rows),
});

/** Below this many pixels a side, a piece looks blurred on a phone. The panel's own advice, not a backend rule. */
export const MIN_PIECE_PX = 60;
/** A warning when the picture is too small for the biggest puzzle (100 pieces, 10 × 10), else null. It never blocks. */
export function smallPictureWarning(img) {
  const { rows, cols } = gridOf(100);
  if (!img || (img.width >= cols * MIN_PIECE_PX && img.height >= rows * MIN_PIECE_PX)) return null;
  return `This picture is small (${img.width}×${img.height}). Cut into 100 pieces, each piece is only ${Math.floor(img.width / cols)}×${Math.floor(img.height / rows)} px and may look blurred. Use a picture of at least ${cols * MIN_PIECE_PX}×${rows * MIN_PIECE_PX} px.`;
}

// ---------------------------------------------------------------- the editor's form (titles optional; the picture is uploaded on its own)

export const emptyJigsaw = emptyCommon;
export const fromJigsaw = fromCommon;
export const jigsawBody = commonBody;
export const jigsawSaveProblems = (f, saved = false) => commonSaveProblems(f, saved, { titleOptional: true });
/** What else stops publishing: an age group and the picture. `content` = the saved puzzle's. */
export const jigsawPublishProblems = (f, content) => [...commonPublishProblems(f, { titleOptional: true }), ...(content?.image ? [] : ['Upload the picture'])];
/** Everything to fix before a saved puzzle can be published. */
export const jigsawBlockers = (p) => { const f = fromJigsaw(p); return [...jigsawSaveProblems(f, true), ...jigsawPublishProblems(f, p.content)]; };

// ---------------------------------------------------------------- Sparks settings: pieces and rotation per age group

/** The age groups the server sent rules for, in age order. */
export const jigsawAges = (rules) => AGE_GROUPS.filter((g) => rules?.jigsawPieces?.[g.key] != null);
/** Changed values: [{ key: 'jigsawPieces' | 'jigsawRotation', ageGroup, from, to }]. */
export const jigsawChanges = (before, after) => ['jigsawPieces', 'jigsawRotation'].flatMap((key) => Object.entries(after[key] || {})
  .filter(([ageGroup, to]) => before?.[key]?.[ageGroup] !== to).map(([ageGroup, to]) => ({ key, ageGroup, from: before?.[key]?.[ageGroup], to })));
/** Those changes as the PUT body's puzzleRules part: only the age groups that changed, no empty objects (the server refuses them). */
export const jigsawRulesBody = (changes) => changes.reduce((out, c) => ({ ...out, [c.key]: { ...out[c.key], [c.ageGroup]: c.to } }), {});
