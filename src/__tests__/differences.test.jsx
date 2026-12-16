import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import App from '../App';
import { AGE_GROUPS } from '../ageGroups';
import { AuthProvider } from '../auth';
import {
  differenceBlockers, differenceBody, differenceErrors, differencePublishProblems, differenceSaveProblems, distance, emptyDifferencePuzzle,
  fromDifferencePuzzle, hitIndex, overlap, overlapsWith, pointFromClick, sameShape, scaleOf, shapeProblem,
} from '../differences';

// Milestone 3, Puzzles part 2: Guess the Difference list + editor (pictures, differences, Test mode), puzzle rule.

const json = (status, body) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
const ALL = AGE_GROUPS.map((g) => g.key);
const img = (side, width = 2000, height = 1000) => ({
  url: `http://localhost:3000/media/puzzles/${side}.png`, version: `v${side}${width}`, width, height, fileName: `${side}.png`,
  path: `puzzles/${side}.png`, sha256: 'x', size: 1000,
});
const DIFFS = [{ x: 0.2, y: 0.5, r: 0.05 }, { x: 0.5, y: 0.5, r: 0.05 }, { x: 0.8, y: 0.5, r: 0.05 }];
const puzzle = (o = {}) => ({
  id: 5, type: 'guess_difference', title: { en: 'Mandir', gu: 'મંદિર' }, status: 'draft', difficulty: 'easy', ageGroups: ALL, sortOrder: 1,
  content: { imageA: img('a'), imageB: img('b'), differences: DIFFS }, sample: false, publishProblems: [], ...o,
});
const CONFIG = {
  activities: ['puzzle'], ageGroups: [{ key: 'Shishu', label: 'Shishu' }],
  rewards: [{ activity: 'puzzle', ageGroup: 'Shishu', sparks: 5, defaultSparks: 5, isDefault: true, updatedAt: null }],
  puzzleRules: { minSecondsPerWord: 3, minSecondsPerDifference: 4, rewardsPerPuzzlePerDay: 1, featuredBonus: 10 },
};

// jsdom has no PointerEvent: without it fireEvent.pointer* sends plain Events with no clientX / clientY.
if (!window.PointerEvent) {
  window.PointerEvent = class PointerEvent extends MouseEvent {
    constructor(type, init = {}) { super(type, init); this.pointerId = init.pointerId ?? 1; }
  };
}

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

let role; let puzzles;
const calls = (re, method = 'GET') => global.fetch.mock.calls.filter(([u, o]) => re.test(u) && (o?.method || 'GET') === method);
const bodyOf = (re, method) => JSON.parse(calls(re, method).at(-1)[1].body);
const find = (id) => puzzles.find((p) => p.id === Number(id));
const realRect = SVGElement.prototype.getBoundingClientRect;

beforeEach(() => {
  sessionStorage.clear(); localStorage.clear(); sessionStorage.setItem('ssa_admin_token', 'tok');
  role = 'content_editor';
  puzzles = [
    puzzle(),
    puzzle({ id: 6, title: { en: 'Garden', gu: 'બગીચો' }, status: 'published', sortOrder: 2 }),
    puzzle({ id: 7, title: { en: 'No pictures', gu: 'ચિત્ર નથી' }, sortOrder: 3, content: { imageA: null, imageB: null, differences: [] } }),
  ];
  xhrs = [];
  xhrHandler = (x) => {
    const [, id, side] = /\/admin\/puzzles\/(\d+)\/images\/(a|b)$/.exec(x.url);
    const p = find(id);
    p.content = { ...p.content, [side === 'a' ? 'imageA' : 'imageB']: img(`${side}2`, 1000, 1000) };
    x.reply(200, { puzzle: { ...p } });
  };
  global.XMLHttpRequest = FakeXHR;
  // The shown pictures are 200 × 100 px on screen (a 2:1 picture).
  SVGElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100 });
  global.fetch = vi.fn((url, opts = {}) => {
    const m = opts.method || 'GET';
    const body = opts.body ? JSON.parse(opts.body) : null;
    const u = new URL(url);
    const path = u.pathname.replace(/^.*\/api\/v1/, '');
    if (path === '/admin/auth/me') return json(200, { admin: { id: 1, email: 'e@x.org', name: 'Editor', role } });
    if (path.startsWith('/admin/deletion-requests')) return json(200, { counts: { pending: 0 }, rows: [], total: 0 });
    if (path === '/admin/sparks/config') {
      if (m === 'GET') return json(200, CONFIG);
      const changed = Object.entries(body.puzzleRules || {}).map(([rule, to]) => ({ rule, from: CONFIG.puzzleRules[rule], to }));
      return json(200, { ...CONFIG, changed: [], puzzleRulesChanged: changed, puzzleRules: { ...CONFIG.puzzleRules, ...body.puzzleRules } });
    }
    if (path === '/admin/puzzles' && m === 'GET') {
      const type = u.searchParams.get('type');
      const list = puzzles.filter((p) => p.type === type);
      return json(200, { puzzles: list, page: 1, pageSize: 25, total: list.length });
    }
    if (path === '/admin/puzzles' && m === 'POST') {
      const p = puzzle({ id: 9, title: { en: body.titleEn, gu: body.titleGu }, ageGroups: body.ageGroups, sortOrder: body.sortOrder ?? 5,
        content: { imageA: null, imageB: null, differences: body.content.differences } });
      puzzles.push(p); return json(201, { puzzle: p });
    }
    let mm = /^\/admin\/puzzles\/(\d+)\/images\/(a|b)$/.exec(path);
    if (mm && m === 'DELETE') {
      const p = find(mm[1]); p.content = { ...p.content, [mm[2] === 'a' ? 'imageA' : 'imageB']: null };
      return json(200, { puzzle: { ...p } });
    }
    mm = /^\/admin\/puzzles\/(\d+)(?:\/(publish|unpublish))?$/.exec(path);
    if (mm) {
      const p = find(mm[1]);
      if (m === 'DELETE') { puzzles = puzzles.filter((x) => x !== p); return json(200, { deleted: true, id: p.id }); }
      if (mm[2]) p.status = mm[2] === 'publish' ? 'published' : 'draft';
      if (m === 'PATCH' && body.content) p.content = { ...p.content, differences: body.content.differences };
      if (m === 'PATCH' && body.titleEn !== undefined) p.title = { ...p.title, en: body.titleEn };
      return json(200, { puzzle: { ...p } });
    }
    return json(404, { error: { code: 'NOT_FOUND', message: `unmocked ${m} ${path}` } });
  });
});
afterEach(() => { SVGElement.prototype.getBoundingClientRect = realRect; vi.restoreAllMocks(); });

const mount = (path = '/puzzles') => render(<MemoryRouter initialEntries={[path]}><AuthProvider><App /></AuthProvider></MemoryRouter>);
const openTab = async (user) => { await user.click(await screen.findByRole('button', { name: 'Guess the Difference' })); };
const rowOf = async (name) => (await screen.findByText(name)).closest('tr');
const openEditor = async (user, name = 'Mandir') => {
  mount(); await openTab(user);
  await user.click(within(await rowOf(name)).getByRole('button', { name: `Edit ${name}` }));
  return screen.getByRole('dialog');
};
const pictureB = () => screen.getByLabelText('Picture B: the differences');
const clickB = (x, y) => fireEvent.click(pictureB(), { clientX: x, clientY: y });
const count = () => screen.getByLabelText('Difference count').textContent;

// ---------------------------------------------------------------- maths

describe('circle maths (the same as the backend)', () => {
  test('a click → 0..1 of the shown picture, rounded to 4 places and kept inside', () => {
    const rect = { left: 100, top: 50, width: 400, height: 200 };
    expect(pointFromClick({ clientX: 200, clientY: 100 }, rect)).toEqual({ x: 0.25, y: 0.25 });
    expect(pointFromClick({ clientX: 100 + 400 / 3, clientY: 250 }, rect)).toEqual({ x: 0.3333, y: 1 });
    expect(pointFromClick({ clientX: 50, clientY: 400 }, rect)).toEqual({ x: 0, y: 1 });
    expect(pointFromClick({ clientX: 1, clientY: 1 }, { left: 0, top: 0, width: 0, height: 0 })).toBeNull();
  });
  test('distances are in units of the shorter side: a wide picture stretches x', () => {
    const wide = scaleOf({ width: 2000, height: 1000 });
    expect(wide).toEqual({ sx: 2, sy: 1 });
    expect(scaleOf(null, { width: 500, height: 1000 })).toEqual({ sx: 1, sy: 2 });
    expect(scaleOf()).toEqual({ sx: 1, sy: 1 });
    expect(distance(wide, { x: 0.1, y: 0.5 }, { x: 0.2, y: 0.5 })).toBeCloseTo(0.2);
  });
  test('overlap: closer than the two radii; touching is fine; the shape counts', () => {
    const square = scaleOf(); const wide = scaleOf({ width: 2000, height: 1000 });
    const a = { x: 0.2, y: 0.5, r: 0.05 }; const b = { x: 0.29, y: 0.5, r: 0.05 };
    expect(overlap(square, a, b)).toBe(true);
    expect(overlap(wide, a, b)).toBe(false);                // 0.18 apart on a 2:1 picture
    expect(overlap(square, a, { x: 0.3, y: 0.5, r: 0.05 })).toBe(false);   // touching
    expect(overlapsWith(square, [a, { x: 0.8, y: 0.8, r: 0.05 }], b)).toBe(0);
    expect(overlapsWith(square, [a], { ...a, x: 0.21 }, 0)).toBe(-1);   // moving a circle ignores itself
  });
  test('a tap hits the circle it is in (edge included), else -1', () => {
    const s = scaleOf({ width: 2000, height: 1000 });
    expect(hitIndex(s, DIFFS, { x: 0.5, y: 0.5 })).toBe(1);
    expect(hitIndex(s, DIFFS, { x: 0.8, y: 0.55 })).toBe(2);
    expect(hitIndex(s, DIFFS, { x: 0.225, y: 0.5 })).toBe(0);   // 0.05 away after scaling = the edge
    expect(hitIndex(s, DIFFS, { x: 0.23, y: 0.5 })).toBe(-1);
  });
  test('same shape within 1 %', () => {
    expect(sameShape({ width: 2000, height: 1000 }, { width: 1000, height: 500 })).toBe(true);
    expect(sameShape({ width: 2000, height: 1000 }, { width: 1990, height: 1000 })).toBe(true);
    expect(sameShape({ width: 2000, height: 1000 }, { width: 1970, height: 1000 })).toBe(false);
    expect(shapeProblem(img('a'), img('b', 1000, 1000))).toMatch('A is 2000×1000, B is 1000×1000');
    expect(shapeProblem(img('a'), null)).toBeNull();
  });
});

// ---------------------------------------------------------------- validation

describe('validation (like the backend)', () => {
  const c = puzzle().content;
  test('a complete puzzle has nothing to fix', () => {
    expect(differenceBlockers(puzzle())).toEqual([]);
    expect(differenceBody(fromDifferencePuzzle(puzzle()))).toEqual({ titleEn: 'Mandir', titleGu: 'મંદિર', difficulty: 'easy', ageGroups: ALL, sortOrder: 1, content: { differences: DIFFS } });
  });
  test('publishing needs both titles, an age group, both pictures of one shape and 3 differences', () => {
    expect(differencePublishProblems(emptyDifferencePuzzle(), {})).toEqual([
      'Add the English title', 'Add the Gujarati title', 'Choose at least 1 age group',
      'Upload picture A (the original)', 'Upload picture B (with the differences)', 'Mark at least 3 differences (now 0)',
    ]);
    const f = { ...fromDifferencePuzzle(puzzle()), differences: DIFFS.slice(0, 2) };
    expect(differencePublishProblems(f, { imageA: c.imageA, imageB: img('b', 1000, 1000) })).toEqual([
      'Pictures A and B must have the same shape: A is 2000×1000, B is 1000×1000', 'Mark at least 3 differences (now 2)',
    ]);
  });
  test('even a draft: a title, no overlap, at most 10, sizes 0.02-0.2', () => {
    const f = { ...emptyDifferencePuzzle(), titleEn: 'x' };
    expect(differenceSaveProblems(f)).toEqual([]);
    expect(differenceSaveProblems({ ...f, titleEn: '' })).toEqual(['Write the title (English or Gujarati)']);
    const close = [{ x: 0.2, y: 0.5, r: 0.05 }, { x: 0.29, y: 0.5, r: 0.05 }];
    expect(differenceSaveProblems({ ...f, differences: close })).toEqual(['Difference 2 overlaps difference 1']);
    expect(differenceSaveProblems({ ...f, differences: close }, false, c)).toEqual([]);   // apart on the 2:1 picture
    const eleven = Array.from({ length: 11 }, (_, i) => ({ x: (i + 0.5) / 11, y: 0.5, r: 0.02 }));
    expect(differenceSaveProblems({ ...f, differences: eleven })).toEqual(['Use at most 10 differences (now 11)']);
    expect(Object.values(differenceErrors([{ x: 0.5, y: 0.5, r: 0.3 }, { x: 1.2, y: 0.1, r: 0.05 }], scaleOf()))).toEqual([
      'Difference 1: the size must be between 0.02 and 0.2', 'Difference 2 must be inside the picture',
    ]);
  });
});

// ---------------------------------------------------------------- list

describe('list', () => {
  test('the tab lists Guess the Difference puzzles; an incomplete one cannot be published', async () => {
    mount(); const user = userEvent.setup();
    await openTab(user);
    const row = await rowOf('No pictures');
    expect(new URL(calls(/\/admin\/puzzles\?/).at(-1)[0]).searchParams.get('type')).toBe('guess_difference');
    expect(row).toHaveTextContent('0 differences · pictures missing');
    expect(row).toHaveTextContent('3 to fix before publishing');
    expect(within(row).getByRole('button', { name: 'Publish No pictures' })).toBeDisabled();
    expect(await rowOf('Mandir')).toHaveTextContent('3 differences');
    expect(screen.getByRole('button', { name: 'New Guess the Difference' })).toBeInTheDocument();
    expect(screen.queryByText(/coming soon/i, { selector: 'p' })).toBeNull();

    await user.click(within(await rowOf('Mandir')).getByRole('button', { name: 'Publish Mandir' }));
    await waitFor(() => expect(calls(/\/admin\/puzzles\/5\/publish$/, 'POST')).toHaveLength(1));
    await user.click(within(await rowOf('Garden')).getByRole('button', { name: 'Unpublish Garden' }));
    await waitFor(() => expect(calls(/\/admin\/puzzles\/6\/unpublish$/, 'POST')).toHaveLength(1));
  });
  test('delete: Full Admin only, unpublished only', async () => {
    role = 'full_admin';
    mount(); const user = userEvent.setup();
    await openTab(user);
    expect(within(await rowOf('Garden')).queryByRole('button', { name: 'Delete Garden' })).toBeNull();
    await user.click(within(await rowOf('Mandir')).getByRole('button', { name: 'Delete Mandir' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete puzzle' }));
    await waitFor(() => expect(calls(/\/admin\/puzzles\/5$/, 'DELETE')).toHaveLength(1));
  });
});

// ---------------------------------------------------------------- editor

describe('editor', () => {
  test('a new one: pictures after the first save; the draft is created as guess_difference', async () => {
    mount(); const user = userEvent.setup();
    await openTab(user);
    await user.click(await screen.findByRole('button', { name: 'New Guess the Difference' }));
    const d = screen.getByRole('dialog');
    expect(d).toHaveTextContent('New Guess the Difference');
    expect(d).toHaveTextContent('Save the draft first, then upload the two pictures.');
    await user.click(within(d).getByRole('button', { name: 'Publish' }));
    expect(within(d).getByRole('alert')).toHaveTextContent('Write the title (English or Gujarati)');
    await user.type(within(d).getByLabelText('Title (English)'), 'Village');
    await user.click(within(d).getByRole('button', { name: 'Save draft' }));
    expect(await within(d).findByText('Draft #9 saved')).toBeInTheDocument();
    expect(bodyOf(/\/admin\/puzzles$/, 'POST')).toEqual({ type: 'guess_difference', titleEn: 'Village', titleGu: null, difficulty: 'medium', ageGroups: [], content: { differences: [] } });
    expect(within(d).getByRole('region', { name: 'Picture A' })).toBeInTheDocument();
  });

  test('upload picture A (multipart PUT), warn on another shape, remove picture B', async () => {
    const user = userEvent.setup();
    const d = await openEditor(user);
    expect(within(d).getByAltText('Picture A preview')).toHaveAttribute('src', 'http://localhost:3000/media/puzzles/a.png?v=va2000');
    const file = new File(['png'], 'temple.png', { type: 'image/png' });
    await user.upload(within(d).getByLabelText('Picture A file'), file);
    expect(await within(d).findByText('Picture A uploaded')).toBeInTheDocument();
    const x = xhrs.at(-1);
    expect(x.method).toBe('PUT');
    expect(x.url).toMatch(/\/admin\/puzzles\/5\/images\/a$/);
    expect(x.form.get('file')).toBe(file);
    expect(x.headers.Authorization).toBe('Bearer tok');
    expect(within(d).getByText(/Pictures A and B must have the same shape: A is 1000×1000, B is 2000×1000\. Upload/)).toBeInTheDocument();

    await user.click(within(d).getByRole('button', { name: 'Remove Picture B' }));
    expect(await within(d).findByText('Picture B removed')).toBeInTheDocument();
    expect(calls(/\/admin\/puzzles\/5\/images\/b$/, 'DELETE')).toHaveLength(1);
    expect(within(d).getByText('Upload picture B (with the differences) to mark them.')).toBeInTheDocument();
  });

  test('a wrong file is refused before uploading; a server error is shown', async () => {
    const user = userEvent.setup({ applyAccept: false });
    const d = await openEditor(user);
    await user.upload(within(d).getByLabelText('Picture B file'), new File(['x'], 'scene.gif', { type: 'image/gif' }));
    expect(within(d).getByText('Only PNG or JPEG pictures can be uploaded.')).toBeInTheDocument();
    expect(xhrs).toHaveLength(0);
    xhrHandler = (x) => x.reply(400, { error: { code: 'IMAGE_ASPECT_MISMATCH', message: 'Pictures A and B must have the same shape' } });
    await user.upload(within(d).getByLabelText('Picture B file'), new File(['x'], 'scene.png', { type: 'image/png' }));
    expect(await within(d).findByText('Pictures A and B must have the same shape')).toBeInTheDocument();
  });

  test('click on B adds a numbered circle on both pictures; overlapping is blocked; size, drag, delete; saved as 0..1', async () => {
    const user = userEvent.setup();
    const d = await openEditor(user);
    expect(count()).toBe('3 differences · needs 3 to 10');
    // Both pictures show circles 1-3.
    expect(within(screen.getByLabelText('Picture A: the differences')).getAllByText(/^[123]$/)).toHaveLength(3);

    clickB(100, 27);  // x 0.5, y 0.27: free (0.23 from difference 2)
    expect(count()).toBe('4 differences · needs 3 to 10');
    expect(within(screen.getByLabelText('Picture A: the differences')).getByText('4')).toBeInTheDocument();
    expect(within(pictureB()).getByText('4')).toBeInTheDocument();

    clickB(105, 50);  // x 0.525: inside difference 2's reach
    expect(within(d).getByText(/Too close to difference 2/)).toBeInTheDocument();
    expect(count()).toMatch(/^4 differences/);

    // Grow difference 4 into difference 2: refused; a size that fits is kept.
    fireEvent.change(within(d).getByLabelText('Size of difference 4'), { target: { value: '0.2' } });
    expect(within(d).getByText(/Too close to difference/)).toBeInTheDocument();
    fireEvent.change(within(d).getByLabelText('Size of difference 4'), { target: { value: '0.08' } });
    expect(within(d).getByLabelText('Size of difference 4')).toHaveValue('0.08');

    // Drag difference 1 from x 0.2 to x 0.1, y 0.3.
    const one = within(pictureB()).getByText('1').closest('g');
    fireEvent.pointerDown(one, { clientX: 40, clientY: 50, pointerId: 1 });
    fireEvent.pointerMove(pictureB(), { clientX: 20, clientY: 30, pointerId: 1 });
    fireEvent.pointerUp(pictureB(), { clientX: 20, clientY: 30, pointerId: 1 });
    fireEvent.click(pictureB(), { clientX: 20, clientY: 30 });   // the click ending the drag adds nothing
    expect(count()).toMatch(/^4 differences/);

    await user.click(within(d).getByRole('button', { name: 'Delete difference 3' }));
    expect(count()).toMatch(/^3 differences/);

    await user.click(within(d).getByRole('button', { name: 'Save draft' }));
    expect(await within(d).findByText('Changes saved')).toBeInTheDocument();
    expect(bodyOf(/\/admin\/puzzles\/5$/, 'PATCH')).toEqual({ content: { differences: [
      { x: 0.1, y: 0.3, r: 0.05 }, { x: 0.5, y: 0.5, r: 0.05 }, { x: 0.5, y: 0.27, r: 0.08 },
    ] } });
  });

  test('at most 10 differences', async () => {
    puzzles[0].content.differences = Array.from({ length: 10 }, (_, i) => ({ x: (i + 0.5) / 10, y: 0.5, r: 0.02 }));
    const user = userEvent.setup();
    const d = await openEditor(user);
    clickB(100, 90);
    expect(within(d).getByText('A puzzle has at most 10 differences.')).toBeInTheDocument();
    expect(count()).toMatch(/^10 differences/);
  });

  test('Test mode: circles hidden; a tap shows hit or miss like the app', async () => {
    const user = userEvent.setup();
    const d = await openEditor(user);
    await user.click(within(d).getByRole('button', { name: 'Test' }));
    expect(within(pictureB()).queryByText('1')).toBeNull();
    clickB(10, 10);
    expect(within(d).getByText('Miss: no difference there.')).toBeInTheDocument();
    expect(within(pictureB()).getByText('×')).toBeInTheDocument();
    clickB(100, 50);
    expect(within(d).getByText('Hit: difference 2.')).toBeInTheDocument();
    expect(within(pictureB()).getByText('2')).toBeInTheDocument();
    clickB(100, 52);
    expect(within(d).getByText('Difference 2 was already found.')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Picture A: the differences'), { clientX: 40, clientY: 50 });
    clickB(160, 50);
    expect(within(d).getByText('Hit: difference 3. All 3 found!')).toBeInTheDocument();
    expect(screen.getByLabelText('Test score')).toHaveTextContent('Found 3 of 3');
    expect(count()).toMatch(/^3 differences/);   // nothing was added
    await user.click(within(d).getByRole('button', { name: 'Edit' }));
    expect(within(pictureB()).getByText('1')).toBeInTheDocument();
  });

  test('publishing is refused with clear reasons; a complete one is saved then published', async () => {
    const user = userEvent.setup();
    const d = await openEditor(user);
    await user.click(within(d).getByRole('button', { name: 'Delete difference 3' }));
    await user.clear(within(d).getByLabelText('Title (Gujarati)'));
    await user.click(within(d).getByRole('button', { name: 'Publish' }));
    const alert = within(d).getByRole('alert');
    expect(alert).toHaveTextContent('Add the Gujarati title');
    expect(alert).toHaveTextContent('Mark at least 3 differences (now 2)');
    expect(calls(/\/publish$/, 'POST')).toHaveLength(0);

    await user.type(within(d).getByLabelText('Title (Gujarati)'), 'મંદિર');
    clickB(100, 20);
    await user.click(within(d).getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(calls(/\/admin\/puzzles\/5\/publish$/, 'POST')).toHaveLength(1));
    expect(bodyOf(/\/admin\/puzzles\/5$/, 'PATCH').content.differences).toHaveLength(3);
  });
});

test('Sparks settings: minimum seconds per difference', async () => {
  role = 'full_admin';
  mount('/sparks-settings'); const user = userEvent.setup();
  const field = await screen.findByLabelText('Minimum seconds per difference');
  expect(field).toHaveValue(4);
  await user.clear(field); await user.type(field, '61');
  expect(screen.getByText('Use a whole number from 0 to 60.')).toBeInTheDocument();
  await user.clear(field); await user.type(field, '6');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveTextContent('Minimum seconds per difference: 4 → 6');
  await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('Sparks settings saved · 1 change')).toBeInTheDocument();
  expect(bodyOf(/\/admin\/sparks\/config$/, 'PUT')).toEqual({ puzzleRules: { minSecondsPerDifference: 6 } });
});

test('difficulty: badge in the list, shown in the editor and saved on its own', async () => {
  const user = userEvent.setup();
  const d = within(await openEditor(user));
  expect(within(screen.getByRole('table', { name: 'Puzzles' })).getAllByText('Easy')[0]).toHaveClass('pill', 'ok');
  expect(d.getByLabelText('Difficulty')).toHaveValue('easy');
  await user.selectOptions(d.getByLabelText('Difficulty'), 'hard');
  await user.click(d.getByRole('button', { name: 'Save draft' }));
  await waitFor(() => expect(calls(/./, 'PATCH')).toHaveLength(1));
  expect(bodyOf(/\/admin\/puzzles\/5$/, 'PATCH')).toEqual({ difficulty: 'hard' });
});

test('difficulty: a new puzzle starts at Medium', () => {
  expect(differenceBody(emptyDifferencePuzzle()).difficulty).toBe('medium');
});
