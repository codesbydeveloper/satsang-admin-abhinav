import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import App from '../App';
import { AGE_GROUPS } from '../ageGroups';
import { AuthProvider } from '../auth';
import {
  cutFor, DEFAULT_JIGSAW_RULES, emptyJigsaw, fromJigsaw, gridLines, gridOf, JIGSAW_PIECES, jigsawBlockers, jigsawBody, jigsawChanges, jigsawPublishProblems,
  jigsawRulesBody, jigsawSaveProblems, piecesFor, smallPictureWarning,
} from '../jigsaw';

// Milestone 3, Puzzles part 3: Jigsaw list + editor (picture, Preview pieces), Jigsaw rules in Sparks settings.

const json = (status, body) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
const ALL = AGE_GROUPS.map((g) => g.key);
const img = (name = 'cows', width = 1200, height = 1200) => ({ url: `http://localhost:3000/media/puzzles/${name}.png`, version: `v${width}`, width, height, fileName: `${name}.png` });
const puzzle = (o = {}) => ({
  id: 5, type: 'jigsaw', title: { en: 'Cows', gu: 'ગાયો' }, status: 'draft', difficulty: 'medium', ageGroups: ['Bals/Balikas A', 'Vadil'], sortOrder: 1,
  content: { image: img() }, sample: false, publishProblems: [], ...o,
});
// Not the defaults, so the preview shows that it reads the settings (Bals/Balikas A: 20 instead of 12).
const rulesNow = () => ({
  minSecondsPerWord: 3, minSecondsPerDifference: 4, minSecondsPerPiece: 2, rewardsPerPuzzlePerDay: 1, featuredBonus: 10, jigsawSessionMinutes: 60,
  jigsawPieces: { ...DEFAULT_JIGSAW_RULES.jigsawPieces, 'Bals/Balikas A': 20 }, jigsawRotation: { ...DEFAULT_JIGSAW_RULES.jigsawRotation },
});

// XMLHttpRequest stand-in for uploads. xhrHandler(x) decides what happens; x.reply(status, body) answers.
let xhrs; let xhrHandler;
class FakeXHR {
  constructor() { this.headers = {}; this.upload = {}; xhrs.push(this); }
  open(method, url) { this.method = method; this.url = url; }
  setRequestHeader(k, v) { this.headers[k] = v; }
  send(form) { this.form = form; queueMicrotask(() => xhrHandler(this)); }
  abort() { this.onabort?.(); }
  reply(status, body) { this.status = status; this.responseText = JSON.stringify(body); this.onload?.(); }
}

let role; let puzzles; let rules; let configFails;
const calls = (re, method = 'GET') => global.fetch.mock.calls.filter(([u, o]) => re.test(u) && (o?.method || 'GET') === method);
const bodyOf = (re, method) => JSON.parse(calls(re, method).at(-1)[1].body);
const find = (id) => puzzles.find((p) => p.id === Number(id));
const config = () => ({ activities: ['puzzle'], ageGroups: AGE_GROUPS, rewards: [{ activity: 'puzzle', ageGroup: 'Shishu', sparks: 5, defaultSparks: 5, isDefault: true, updatedAt: null }], puzzleRules: rules });

const realXHR = global.XMLHttpRequest;
beforeEach(() => {
  sessionStorage.clear(); localStorage.clear(); sessionStorage.setItem('ssa_admin_token', 'tok');
  role = 'full_admin'; rules = rulesNow(); configFails = false;
  puzzles = [
    puzzle(),
    puzzle({ id: 6, title: { en: null, gu: null }, status: 'published', difficulty: 'hard' }),
    puzzle({ id: 7, title: { en: null, gu: 'મોર' }, difficulty: 'easy', content: { image: null } }),
  ];
  xhrs = [];
  xhrHandler = (x) => { const p = find(/\/admin\/puzzles\/(\d+)\/image$/.exec(x.url)[1]); p.content = { image: img('new', 500, 800) }; x.reply(200, { puzzle: { ...p } }); };
  global.XMLHttpRequest = FakeXHR;
  global.fetch = vi.fn((url, opts = {}) => {
    const m = opts.method || 'GET';
    const body = opts.body ? JSON.parse(opts.body) : null;
    const u = new URL(url);
    const path = u.pathname.replace(/^.*\/api\/v1/, '');
    if (path === '/admin/auth/me') return json(200, { admin: { id: 1, email: 'e@x.org', name: 'Editor', role } });
    if (path.startsWith('/admin/deletion-requests')) return json(200, { counts: { pending: 0 }, rows: [], total: 0 });
    if (path === '/admin/puzzles/config') {
      if (configFails) return json(500, { error: { code: 'INTERNAL', message: 'Server error' } });
      const { minSecondsPerPiece, jigsawPieces, jigsawRotation } = rules;
      return json(200, { puzzleRules: { minSecondsPerPiece, jigsawPieces, jigsawRotation } });
    }
    if (path === '/admin/sparks/config') {
      if (role !== 'full_admin') return json(403, { error: { code: 'ROLE_FORBIDDEN', message: 'Full Admin only' } });
      if (m === 'GET') return json(200, config());
      const b = body.puzzleRules;
      const changed = Object.entries(b).flatMap(([rule, to]) => (typeof to === 'object' ? Object.entries(to).map(([ageGroup, v]) => ({ rule, ageGroup, from: rules[rule][ageGroup], to: v })) : [{ rule, from: rules[rule], to }]));
      rules = { ...rules, ...b, jigsawPieces: { ...rules.jigsawPieces, ...b.jigsawPieces }, jigsawRotation: { ...rules.jigsawRotation, ...b.jigsawRotation } };
      return json(200, { ...config(), changed: [], puzzleRulesChanged: changed });
    }
    if (path === '/admin/puzzles' && m === 'GET') {
      const q = (k) => u.searchParams.get(k);
      const list = puzzles.filter((p) => p.type === q('type') && (!q('status') || p.status === q('status')) && (!q('difficulty') || p.difficulty === q('difficulty')));
      return json(200, { puzzles: list, page: 1, pageSize: 25, total: list.length });
    }
    if (path === '/admin/puzzles' && m === 'POST') {
      const p = puzzle({ id: 9, title: { en: body.titleEn, gu: body.titleGu }, difficulty: body.difficulty, ageGroups: body.ageGroups, sortOrder: body.sortOrder ?? 4, content: { image: null } });
      puzzles.push(p); return json(201, { puzzle: p });
    }
    if (/\/image$/.test(path) && m === 'DELETE') { const p = find(path.split('/')[3]); p.content = { image: null }; return json(200, { puzzle: { ...p } }); }
    const mm = /^\/admin\/puzzles\/(\d+)(?:\/(publish|unpublish))?$/.exec(path);
    if (mm) {
      const p = find(mm[1]);
      if (m === 'DELETE') { puzzles = puzzles.filter((x) => x !== p); return json(200, { deleted: true, id: p.id }); }
      if (mm[2]) p.status = mm[2] === 'publish' ? 'published' : 'draft';
      if (m === 'PATCH') Object.assign(p, body.difficulty && { difficulty: body.difficulty }, body.ageGroups && { ageGroups: body.ageGroups });
      return json(200, { puzzle: { ...p } });
    }
    return json(404, { error: { code: 'NOT_FOUND', message: `unmocked ${m} ${path}` } });
  });
});
afterEach(() => { global.XMLHttpRequest = realXHR; vi.restoreAllMocks(); });

const mount = (path = '/puzzles') => render(<MemoryRouter initialEntries={[path]}><AuthProvider><App /></AuthProvider></MemoryRouter>);
const openTab = async (user) => { mount(); await user.click(await screen.findByRole('button', { name: 'Jigsaw' })); await screen.findByText('Cows'); };
const openEditor = async (user, name = 'Cows') => { await openTab(user); await user.click(screen.getByRole('button', { name: `Edit ${name}` })); return within(screen.getByRole('dialog')); };

// ---------------------------------------------------------------- maths

describe('pieces (the same rule as the backend)', () => {
  test('the allowed counts are the nearly square grids from 2 × 2 to 10 × 10', () => {
    expect(JIGSAW_PIECES).toEqual([4, 6, 9, 12, 16, 20, 25, 30, 36, 42, 49, 56, 64, 72, 81, 90, 100]);
    for (const n of JIGSAW_PIECES) {
      const { rows, cols } = gridOf(n);
      expect(rows * cols).toBe(n);
      expect([0, 1]).toContain(cols - rows);
    }
    expect(gridOf(12)).toEqual({ rows: 3, cols: 4 });
  });
  // The table in the backend's docs/postman-puzzles.md.
  test.each([
    ['Shishu', 6, 9, 12], ['Bals/Balikas A', 9, 12, 16], ['Bals/Balikas B', 12, 16, 20], ['Bals/Balikas C', 20, 25, 30],
    ['Kishors/Kishoris', 30, 36, 42], ['Yuvak/Yuvatis A', 42, 49, 56], ['Yuvaks/Yuvatis B', 42, 49, 56], ['Vadil', 20, 25, 30],
  ])('%s: easy %i, medium %i, hard %i', (age, easy, medium, hard) => {
    expect(['easy', 'medium', 'hard'].map((d) => cutFor(null, age, d).pieces)).toEqual([easy, medium, hard]);
  });
  test('never below 4 or above 100', () => {
    expect(piecesFor(4, 'easy')).toBe(4); expect(piecesFor(100, 'hard')).toBe(100);
  });
  test('the server rules win over the defaults; rotation comes with them', () => {
    const r = { jigsawPieces: { Shishu: 100 }, jigsawRotation: { Shishu: true } };
    expect(cutFor(r, 'Shishu', 'easy')).toEqual({ rows: 9, cols: 10, pieces: 90, rotation: true });
    expect(cutFor(r, 'Bals/Balikas A', 'medium')).toEqual({ rows: 3, cols: 4, pieces: 12, rotation: false });
  });
  test('the cuts are inside the picture only, evenly spaced', () => {
    expect(gridLines({ rows: 3, cols: 4 }, 1200, 900)).toEqual({ xs: [300, 600, 900], ys: [300, 600] });
  });
  test('small picture: either side below 600 px warns', () => {
    expect(smallPictureWarning(img('a', 600, 600))).toBeNull();
    expect(smallPictureWarning(img('a', 2000, 599))).toMatch('each piece is only 200×59 px');
    expect(smallPictureWarning(null)).toBeNull();
  });
});

test('validation like the backend: titles optional; publishing needs an age group and the picture', () => {
  expect(jigsawSaveProblems(emptyJigsaw())).toEqual([]);
  expect(jigsawPublishProblems(emptyJigsaw(), undefined)).toEqual(['Choose at least 1 age group', 'Upload the picture']);
  expect(jigsawBlockers(puzzle({ title: { en: null, gu: null } }))).toEqual([]);
  expect(jigsawSaveProblems({ ...fromJigsaw(puzzle()), sortOrder: '10001' }, true)).toEqual(['Sort order must be a whole number from 0 to 10000']);
  expect(jigsawBody(emptyJigsaw())).toEqual({ titleEn: null, titleGu: null, difficulty: 'medium', ageGroups: [] });
});

test('rule changes: only the age groups that changed, never an empty object', () => {
  const r = rulesNow();
  const next = { jigsawPieces: { ...r.jigsawPieces, Vadil: 30 }, jigsawRotation: { ...r.jigsawRotation } };
  expect(jigsawRulesBody(jigsawChanges(r, next))).toEqual({ jigsawPieces: { Vadil: 30 } });
  expect(jigsawRulesBody(jigsawChanges(r, r))).toEqual({});
});

// ---------------------------------------------------------------- list

describe('list', () => {
  test('thumbnail, title or "(no title)", difficulty, age groups, status; a missing picture blocks publishing', async () => {
    const user = userEvent.setup(); await openTab(user);
    const cows = screen.getByText('Cows').closest('tr');
    expect(within(cows).getByAltText('Picture of Cows')).toHaveAttribute('src', 'http://localhost:3000/media/puzzles/cows.png?v=v1200');
    expect(within(cows).getByText('Medium')).toHaveClass('amber');
    expect(within(cows).getByText('Vadil')).toBeInTheDocument();
    expect(within(cows).getByText('Draft')).toBeInTheDocument();
    const none = screen.getByText('(no title)').closest('tr');
    expect(none).toHaveTextContent('#6');
    expect(within(none).getByText('Published')).toBeInTheDocument();
    const peacock = screen.getByText('મોર').closest('tr');
    expect(peacock).toHaveTextContent('Picture missing');
    expect(within(peacock).getByRole('button', { name: 'Publish મોર' })).toBeDisabled();
    expect(screen.queryByText(/coming soon/i)).toBeNull();
  });
  test('filters ask the server for Jigsaws', async () => {
    const user = userEvent.setup(); await openTab(user);
    await user.selectOptions(screen.getByLabelText('Difficulty'), 'hard');
    await waitFor(() => expect(screen.queryByText('Cows')).toBeNull());
    await user.click(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'Published' }));
    await waitFor(() => expect(Object.fromEntries(new URL(calls(/\/admin\/puzzles\?/).at(-1)[0]).searchParams)).toMatchObject({ type: 'jigsaw', difficulty: 'hard', status: 'published' }));
  });
  test('publish, unpublish, and delete (unpublished only)', async () => {
    const user = userEvent.setup(); await openTab(user);
    expect(screen.queryByRole('button', { name: 'Delete Puzzle #6' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Publish Cows' }));
    expect(await screen.findByRole('button', { name: 'Unpublish Cows' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Unpublish Puzzle #6' }));
    await user.click(await screen.findByRole('button', { name: 'Delete Puzzle #6' }));
    await user.click(screen.getByRole('button', { name: 'Delete puzzle' }));
    await waitFor(() => expect(screen.queryByText('(no title)')).toBeNull());
    expect(calls(/\/admin\/puzzles\/6$/, 'DELETE')).toHaveLength(1);
  });
  test('a Content Editor never sees Delete', async () => {
    role = 'content_editor';
    const user = userEvent.setup(); await openTab(user);
    expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull();
  });
});

// ---------------------------------------------------------------- editor

describe('editor', () => {
  test('new: saved without a title, then the picture is uploaded (multipart PUT), then published', async () => {
    const user = userEvent.setup(); await openTab(user);
    await user.click(screen.getByRole('button', { name: 'New Jigsaw' }));
    const d = within(screen.getByRole('dialog', { name: 'New Jigsaw' }));
    expect(d.getByText('Save the draft first, then upload the picture.')).toBeInTheDocument();
    expect(d.queryByLabelText('Picture file')).toBeNull();
    await user.click(d.getByRole('button', { name: 'All' }));
    await user.selectOptions(d.getByLabelText('Difficulty'), 'hard');
    await user.click(d.getByRole('button', { name: 'Publish' }));
    expect(d.getByRole('alert')).toHaveTextContent('Upload the picture');
    expect(calls(/./, 'POST')).toHaveLength(0);
    await user.click(d.getByRole('button', { name: 'Save draft' }));
    const file = new File(['png'], 'new.png', { type: 'image/png' });
    await user.upload(await d.findByLabelText('Picture file'), file);
    expect(await d.findByText('Picture uploaded')).toBeInTheDocument();
    expect(bodyOf(/\/admin\/puzzles$/, 'POST')).toEqual({ type: 'jigsaw', titleEn: null, titleGu: null, difficulty: 'hard', ageGroups: ALL });
    expect([xhrs[0].method, new URL(xhrs[0].url).pathname]).toEqual(['PUT', expect.stringMatching(/\/admin\/puzzles\/9\/image$/)]);
    expect(xhrs[0].form.get('file').name).toBe('new.png');
    expect(d.getByRole('alert')).toHaveTextContent('This picture is small (500×800)');   // a warning only
    await user.click(d.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(calls(/\/admin\/puzzles\/9\/publish$/, 'POST')).toHaveLength(1));
  });

  test('a wrong file is refused here; a server error is shown; the picture can be removed', async () => {
    const user = userEvent.setup({ applyAccept: false }); const d = await openEditor(user);
    await user.upload(d.getByLabelText('Picture file'), new File(['x'], 'a.gif', { type: 'image/gif' }));
    expect(d.getByText('Only PNG or JPEG pictures can be uploaded.')).toBeInTheDocument();
    expect(xhrs).toHaveLength(0);
    xhrHandler = (x) => x.reply(400, { error: { code: 'IMAGE_INVALID', message: 'bad' } });
    await user.upload(d.getByLabelText('Picture file'), new File(['x'], 'a.png', { type: 'image/png' }));
    expect(await d.findByText('This file is not a valid PNG or JPEG picture.')).toBeInTheDocument();
    await user.click(d.getByRole('button', { name: 'Remove Picture' }));
    expect(await d.findByText('No picture yet')).toBeInTheDocument();
    expect(calls(/\/admin\/puzzles\/5\/image$/, 'DELETE')).toHaveLength(1);
    expect(d.queryByRole('button', { name: 'Preview pieces' })).toBeNull();
  });

  test('a published one keeps its picture', async () => {
    const user = userEvent.setup(); const d = await openEditor(user, 'Puzzle #6');
    expect(d.getByRole('button', { name: 'Remove Picture' })).toBeDisabled();
  });

  test('Preview pieces: the cuts for the age group and difficulty, with the current settings', async () => {
    const user = userEvent.setup(); const d = await openEditor(user);
    const cuts = () => (document.querySelector('.jig-cut').getAttribute('d').match(/M/g) || []).length;
    expect(calls(/puzzles\/config/)).toHaveLength(0);
    await user.click(d.getByRole('button', { name: 'Preview pieces' }));
    expect(await d.findByText('20 pieces')).toBeInTheDocument();   // the puzzle's first age group, from the settings
    expect(cuts()).toBe(3 + 4);
    expect(d.getByText(/4 rows × 5 columns · each 240×300 px · rotation off/)).toBeInTheDocument();
    await user.selectOptions(d.getByLabelText('Difficulty'), 'easy');   // the puzzle's own difficulty
    expect(d.getByText('16 pieces')).toBeInTheDocument();
    await user.selectOptions(d.getByLabelText('Preview age group'), 'Yuvak/Yuvatis A');
    await user.selectOptions(d.getByLabelText('Preview difficulty'), 'hard');
    expect(d.getByText('56 pieces')).toBeInTheDocument();
    expect(cuts()).toBe(6 + 7);
    expect(d.getByText(/rotation on/)).toBeInTheDocument();
    expect(d.getByLabelText('Difficulty')).toHaveValue('easy');   // trying another one does not change the puzzle
    await user.click(d.getByRole('button', { name: 'Hide pieces' }));
    expect(document.querySelector('.jig-cut')).toBeNull();
    expect(calls(/puzzles\/config/)).toHaveLength(1);
  });

  test('Preview pieces: a Content Editor sees the current counts too, without a forbidden call', async () => {
    role = 'content_editor';
    const user = userEvent.setup(); const d = await openEditor(user);
    await user.click(d.getByRole('button', { name: 'Preview pieces' }));
    expect(await d.findByText('20 pieces')).toBeInTheDocument();
    expect(d.queryByText(/could not be read/)).toBeNull();
    expect(calls(/sparks\/config/)).toHaveLength(0);
  });

  test('Preview pieces: the settings fail to load', async () => {
    configFails = true;
    const user = userEvent.setup(); const d = await openEditor(user);
    await user.click(d.getByRole('button', { name: 'Preview pieces' }));
    expect(await d.findByText(/could not be read/)).toBeInTheDocument();
    expect(d.getByText('12 pieces')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------- Sparks settings

describe('Sparks settings', () => {
  test('seconds per piece, session minutes, pieces and rotation: confirmed, and only the changes are sent', async () => {
    mount('/sparks-settings'); const user = userEvent.setup();
    const pieces = await screen.findByLabelText('Jigsaw pieces for Vadil');
    expect(within(pieces).getAllByRole('option').map((o) => Number(o.value))).toEqual(JIGSAW_PIECES);
    expect(pieces).toHaveValue('25');
    expect(screen.getAllByLabelText(/^Jigsaw pieces for/)).toHaveLength(8);
    const minutes = screen.getByLabelText('Jigsaw session minutes');
    await user.clear(minutes); await user.type(minutes, '9');
    expect(screen.getByText('Use a whole number from 10 to 1,440.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.clear(minutes); await user.type(minutes, '90');
    const secs = screen.getByLabelText('Minimum seconds per piece');
    await user.clear(secs); await user.type(secs, '3');
    await user.selectOptions(pieces, '36');
    expect(pieces.closest('tr')).toHaveTextContent(/30\s*42/);   // easy and hard follow
    const rotation = screen.getByRole('switch', { name: 'Jigsaw rotation for Shishu' });
    expect(rotation).not.toBeChecked();
    await user.click(rotation);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Jigsaw pieces · Vadil: 25 → 36');
    expect(dialog).toHaveTextContent('Jigsaw rotation · Shishu: Off → On');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Sparks settings saved · 4 changes')).toBeInTheDocument();
    expect(bodyOf(/\/admin\/sparks\/config$/, 'PUT')).toEqual({ puzzleRules: { minSecondsPerPiece: 3, jigsawSessionMinutes: 90, jigsawPieces: { Vadil: 36 }, jigsawRotation: { Shishu: true } } });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
  test('Undo changes puts the pieces back', async () => {
    mount('/sparks-settings'); const user = userEvent.setup();
    const pieces = await screen.findByLabelText('Jigsaw pieces for Shishu');
    await user.selectOptions(pieces, '4');
    await user.click(screen.getByRole('button', { name: 'Undo changes' }));
    expect(pieces).toHaveValue('9');
  });
});
