import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import App from '../App';
import { AGE_GROUPS } from '../ageGroups';
import { AuthProvider } from '../auth';
import { addDays, dayLabel, emptyPuzzle, fromPuzzle, LANGS, lettersOf, newRow, publishProblems, puzzleBody, puzzlePatch, saveProblems, wordErrors } from '../puzzles';

// Milestone 3, Puzzles part 1: Word Search list + editor, Featured Today, puzzle Sparks rules.

const json = (status, body) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
const ALL = AGE_GROUPS.map((g) => g.key);
const EN = ['Diwali', 'Holi', 'Navratri', 'Janmashtami', 'Uttarayan'];
const GU = ['દિવાળી', 'હોળી', 'નવરાત્રી', 'જન્માષ્ટમી', 'ઉત્તરાયણ'];
const words = (list) => list.map((word) => ({ word, hint: null }));
const puzzle = (o = {}) => ({
  id: 1, type: 'word_search', title: { en: 'Festivals', gu: 'તહેવારો' }, status: 'published', difficulty: 'medium', ageGroups: ALL, sortOrder: 1,
  content: { wordsEn: words(EN), wordsGu: words(GU) }, sample: false, publishProblems: [], ...o,
});
const CONFIG = {
  activities: ['puzzle'], ageGroups: [{ key: 'Shishu', label: 'Shishu' }],
  rewards: [{ activity: 'puzzle', ageGroup: 'Shishu', sparks: 5, defaultSparks: 5, isDefault: true, updatedAt: null }],
  puzzleRules: { minSecondsPerWord: 3, rewardsPerPuzzlePerDay: 1, featuredBonus: 10 },
};
const TODAY = '2026-12-30';

let role; let puzzles; let featured;
const calls = (re, method = 'GET') => global.fetch.mock.calls.filter(([u, o]) => re.test(u) && (o?.method || 'GET') === method);
const bodyOf = (re, method) => JSON.parse(calls(re, method).at(-1)[1].body);

beforeEach(() => {
  sessionStorage.clear(); localStorage.clear(); sessionStorage.setItem('ssa_admin_token', 'tok');
  role = 'content_editor';
  puzzles = [
    puzzle(),
    puzzle({ id: 2, title: { en: 'Avatars', gu: 'અવતારો' }, difficulty: 'easy', ageGroups: ['Shishu'], sortOrder: 2 }),
    puzzle({ id: 3, title: { en: 'Mandir', gu: 'મંદિર' }, status: 'draft', difficulty: 'hard', sortOrder: 3 }),
    // Publishable for the backend (3 words, one language), not for the panel.
    puzzle({ id: 4, title: { en: 'Short', gu: 'ટૂંકું' }, status: 'draft', sortOrder: 4, content: { wordsEn: words(EN.slice(0, 3)), wordsGu: [] } }),
  ];
  featured = {};
  global.fetch = vi.fn((url, opts = {}) => {
    const m = opts.method || 'GET';
    const body = opts.body ? JSON.parse(opts.body) : null;
    const u = new URL(url);
    const path = u.pathname.replace(/^.*\/api\/v1/, '');
    const find = (id) => puzzles.find((p) => p.id === Number(id));
    if (path === '/admin/auth/me') return json(200, { admin: { id: 1, email: 'e@x.org', name: 'Editor', role } });
    if (path.startsWith('/admin/deletion-requests')) return json(200, { counts: { pending: 0 }, rows: [], total: 0 });
    if (path === '/admin/sparks/config') {
      if (m === 'GET') return json(200, CONFIG);
      const changed = Object.entries(body.puzzleRules || {}).map(([rule, to]) => ({ rule, from: CONFIG.puzzleRules[rule], to }));
      return json(200, { ...CONFIG, changed: [], puzzleRulesChanged: changed, puzzleRules: { ...CONFIG.puzzleRules, ...body.puzzleRules } });
    }
    if (path === '/admin/puzzles/featured') {
      return json(200, { today: TODAY, featured: Object.entries(featured).map(([date, id]) => { const p = find(id); return { date, puzzle: { id, type: p.type, title: p.title, status: p.status } }; }) });
    }
    let mm = /^\/admin\/puzzles\/featured\/([\d-]+)$/.exec(path);
    if (mm && m === 'PUT') { featured[mm[1]] = body.puzzleId; return json(200, { date: mm[1], puzzle: find(body.puzzleId) }); }
    if (mm && m === 'DELETE') { delete featured[mm[1]]; return json(200, { cleared: true, date: mm[1] }); }
    if (path === '/admin/puzzles' && m === 'GET') {
      const status = u.searchParams.get('status');
      const difficulty = u.searchParams.get('difficulty');
      const list = puzzles.filter((p) => (!status || p.status === status) && (!difficulty || p.difficulty === difficulty));
      return json(200, { puzzles: list, page: 1, pageSize: 25, total: list.length });
    }
    if (path === '/admin/puzzles' && m === 'POST') {
      const p = puzzle({ id: 9, status: 'draft', title: { en: body.titleEn, gu: body.titleGu }, difficulty: body.difficulty, ageGroups: body.ageGroups, sortOrder: body.sortOrder ?? 5, content: body.content });
      puzzles.push(p); return json(201, { puzzle: p });
    }
    mm = /^\/admin\/puzzles\/(\d+)(?:\/(publish|unpublish))?$/.exec(path);
    if (mm) {
      const p = find(mm[1]);
      if (m === 'DELETE') { puzzles = puzzles.filter((x) => x !== p); return json(200, { deleted: true, id: p.id }); }
      if (mm[2]) p.status = mm[2] === 'publish' ? 'published' : 'draft';
      if (m === 'PATCH' && body.content) p.content = body.content;
      if (m === 'PATCH' && body.difficulty) p.difficulty = body.difficulty;
      return json(200, { puzzle: { ...p } });
    }
    return json(404, { error: { code: 'NOT_FOUND', message: `unmocked ${m} ${path}` } });
  });
});
afterEach(() => vi.restoreAllMocks());

const mount = (path = '/puzzles') => render(<MemoryRouter initialEntries={[path]}><AuthProvider><App /></AuthProvider></MemoryRouter>);
const rowOf = async (name) => (await screen.findByText(name)).closest('tr');

describe('validation', () => {
  const errs = (list, lang = 'en') => Object.values(wordErrors(list.map((word) => newRow({ word })), LANGS.find((l) => l.lang === lang)));

  test('a good list has no errors, and empty rows are ignored', () => {
    expect(errs([...EN, '', '  '])).toEqual([]);
    expect(errs(GU, 'gu')).toEqual([]);
  });
  test('no spaces inside a word (outside ones are trimmed)', () => {
    expect(errs(['Ram Navami'])).toEqual(['“Ram Navami” has a space: use one word']);
    expect(errs(['ram navami'])).toHaveLength(1);
    expect(errs([' Holi '])).toEqual([]);
  });
  test('no duplicates: capitals and hyphens do not make a new word', () => {
    expect(errs(['Holi', 'HOLI'])).toEqual(['“HOLI” is in the list twice']);
    expect(errs(['Jaimata', 'Jai-mata'])).toHaveLength(1);
    expect(errs(['રામ', 'રામ'], 'gu')).toHaveLength(1);
  });
  test('the right script, 2 to 12 letters, and a hint needs a word', () => {
    expect(errs(['રામ'])[0]).toMatch('English letters');
    expect(errs(['Ram'], 'gu')[0]).toMatch('Gujarati letters');
    expect(errs(['A'])[0]).toMatch('2 to 12 letters (now 1)');
    expect(errs(['Abcdefghijklm'])[0]).toMatch('(now 13)');
    expect(Object.values(wordErrors([newRow({ hint: 'x' })], LANGS[0]))[0]).toMatch('Write the word');
  });
  test('Gujarati letters stay whole', () => {
    expect(lettersOf('સ્વામી')).toEqual(['સ્વા', 'મી']);
  });
  test('publishing needs 5 words in each language; a draft does not', () => {
    const f = { ...fromPuzzle(puzzle()), wordsGu: GU.slice(0, 4).map((word) => newRow({ word })) };
    expect(publishProblems(f)).toEqual(['Add at least 5 Gujarati words (now 4)']);
    expect(saveProblems(f, true)).toEqual([]);
    expect(publishProblems(fromPuzzle(puzzle()))).toEqual([]);
    expect(publishProblems(emptyPuzzle())).toHaveLength(5);
  });
  test('title and sort order', () => {
    expect(saveProblems(emptyPuzzle())).toEqual(['Write the title (English or Gujarati)']);
    const f = fromPuzzle(puzzle());
    for (const sortOrder of ['', '-1', '1.5', '10001']) expect(saveProblems({ ...f, sortOrder }, true)).toHaveLength(1);
    expect(puzzleBody({ ...f, sortOrder: '' })).not.toHaveProperty('sortOrder');
  });
  test('the patch holds only what changed', () => {
    const f = fromPuzzle(puzzle());
    expect(puzzlePatch(f, { ...f, wordsEn: [...f.wordsEn, newRow()] })).toEqual({});
    expect(puzzlePatch(f, { ...f, sortOrder: '7' })).toEqual({ sortOrder: 7 });
    expect(puzzlePatch(f, { ...f, sortOrder: '' })).toHaveProperty('sortOrder', undefined);   // counts as a change, so the error shows
  });
});

describe('list', () => {
  test('columns, status filter, coming soon tabs', async () => {
    mount(); const user = userEvent.setup();
    const row = await rowOf('Avatars');
    expect(row).toHaveTextContent('અવતારો');
    expect(within(row).getByText('Shishu')).toBeInTheDocument();
    expect(within(row).getByText('Published')).toBeInTheDocument();
    expect(new URL(calls(/\/admin\/puzzles\?/)[0][0]).searchParams.get('type')).toBe('word_search');
    await user.click(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'Draft' }));
    await waitFor(() => expect(screen.queryByText('Avatars')).toBeNull());
    expect(screen.getByText('Mandir')).toBeInTheDocument();
    const before = global.fetch.mock.calls.length;
    await user.click(screen.getByRole('button', { name: /Jigsaw/ }));
    expect(screen.getByText('Jigsaw puzzles are coming soon.')).toBeInTheDocument();
    expect(global.fetch.mock.calls).toHaveLength(before);
  });

  test('a coloured difficulty badge per row, and the note about the order', async () => {
    mount();
    for (const [name, label, tone] of [['Avatars', 'Easy', 'ok'], ['Festivals', 'Medium', 'amber'], ['Mandir', 'Hard', 'err']]) {
      expect(within(await rowOf(name)).getByText(label)).toHaveClass('pill', tone);
    }
    expect(screen.getByText('The app shows puzzles in a mixed order every day; sort order only affects this list.')).toBeInTheDocument();
  });

  test('the difficulty filter asks the server, together with the status', async () => {
    mount(); const user = userEvent.setup();
    const lastQuery = () => new URL(calls(/\/admin\/puzzles\?/).at(-1)[0]).searchParams;
    await rowOf('Avatars');
    expect(lastQuery().has('difficulty')).toBe(false);
    await user.selectOptions(screen.getByLabelText('Difficulty'), 'hard');
    await waitFor(() => expect(screen.queryByText('Avatars')).toBeNull());
    expect(screen.getByText('Mandir')).toBeInTheDocument();
    expect(lastQuery().get('difficulty')).toBe('hard');
    await user.click(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'Published' }));
    expect(await screen.findByText('No puzzles match these filters.')).toBeInTheDocument();
    expect(lastQuery().get('difficulty')).toBe('hard');
    expect(lastQuery().get('status')).toBe('published');
    await user.selectOptions(screen.getByLabelText('Difficulty'), '');
    expect(await screen.findByText('Avatars')).toBeInTheDocument();
    expect(lastQuery().has('difficulty')).toBe(false);
  });

  test('publish and unpublish; a puzzle with too few words cannot be published', async () => {
    mount(); const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Publish Mandir' }));
    expect(await screen.findByRole('button', { name: 'Unpublish Mandir' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Unpublish Festivals' }));
    expect(await screen.findByRole('button', { name: 'Publish Festivals' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Publish Short' })).toBeDisabled();
  });

  test('delete: never for a Content Editor', async () => {
    mount();
    await rowOf('Mandir');
    expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull();
  });

  test('delete: Full Admin, unpublished only, after a confirm', async () => {
    role = 'full_admin';
    mount(); const user = userEvent.setup();
    await rowOf('Mandir');
    expect(screen.queryByRole('button', { name: 'Delete Festivals' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Delete Mandir' }));
    expect(calls(/./, 'DELETE')).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Delete puzzle' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Edit Mandir' })).toBeNull());
    expect(calls(/\/admin\/puzzles\/3$/, 'DELETE')).toHaveLength(1);
  });
});

describe('editor', () => {
  const openNew = async () => {
    const user = userEvent.setup({ delay: null });
    await user.click(await screen.findByRole('button', { name: 'New Word Search' }));
    return { user, d: within(screen.getByRole('dialog', { name: 'New Word Search' })) };
  };

  test('an incomplete draft saves with its hints; publishing it is refused with the reasons', async () => {
    mount(); const { user, d } = await openNew();
    await user.type(d.getByLabelText('Title (English)'), 'Rivers');
    await user.type(d.getByLabelText('English word 1'), 'Ganga');
    await user.type(d.getByLabelText('English hint 1'), 'Holy river');
    await user.click(d.getByRole('button', { name: 'Publish' }));
    expect(d.getByRole('alert')).toHaveTextContent('Add at least 5 English words (now 1)');
    expect(d.getByRole('alert')).toHaveTextContent('Add at least 5 Gujarati words (now 0)');
    expect(calls(/\/admin\/puzzles$/, 'POST')).toHaveLength(0);
    expect(within(d.getByRole('region', { name: 'English preview' })).getByText('Ganga')).toBeInTheDocument();
    await user.click(d.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(calls(/\/admin\/puzzles$/, 'POST')).toHaveLength(1));
    expect(bodyOf(/\/admin\/puzzles$/, 'POST')).toEqual({ type: 'word_search', titleEn: 'Rivers', titleGu: null, difficulty: 'medium', ageGroups: [],
      content: { wordsEn: [{ word: 'Ganga', hint: 'Holy river' }], wordsGu: [] } });
  });

  test('difficulty: Medium for a new puzzle, and the chosen one is saved', async () => {
    mount(); const { user, d } = await openNew();
    const select = d.getByLabelText('Difficulty');
    expect(select).toHaveValue('medium');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Easy', 'Medium', 'Hard']);
    await user.type(d.getByLabelText('Title (English)'), 'Rivers');
    await user.selectOptions(select, 'hard');
    await user.click(d.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(calls(/\/admin\/puzzles$/, 'POST')).toHaveLength(1));
    expect(bodyOf(/\/admin\/puzzles$/, 'POST')).toMatchObject({ type: 'word_search', difficulty: 'hard' });
  });

  test('difficulty of a saved puzzle: shown, changed on its own, and the badge follows', async () => {
    mount(); const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit Avatars' }));
    const d = within(screen.getByRole('dialog'));
    expect(d.getByLabelText('Difficulty')).toHaveValue('easy');
    await user.selectOptions(d.getByLabelText('Difficulty'), 'hard');
    await user.click(d.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(calls(/./, 'PATCH')).toHaveLength(1));
    expect(bodyOf(/\/admin\/puzzles\/2$/, 'PATCH')).toEqual({ difficulty: 'hard' });
    const row = screen.getByRole('button', { name: 'Edit Avatars' }).closest('tr');
    expect(await within(row).findByText('Hard')).toHaveClass('pill', 'err');
  });

  test('a space or a duplicate shows at the word and blocks even a draft', async () => {
    mount(); const { user, d } = await openNew();
    await user.type(d.getByLabelText('Title (English)'), 'Rivers');
    await user.type(d.getByLabelText('English word 1'), 'Ganga');
    await user.type(d.getByLabelText('English word 2'), 'ganga');
    await user.type(d.getByLabelText('English word 3'), 'Maa Yamuna');
    expect(d.getByLabelText('English word 2')).toHaveAttribute('aria-invalid', 'true');
    await user.click(d.getByRole('button', { name: 'Save draft' }));
    expect(d.getByRole('alert')).toHaveTextContent('English: “ganga” is in the list twice');
    expect(d.getByRole('alert')).toHaveTextContent('English: “Maa Yamuna” has a space');
    expect(calls(/./, 'POST')).toHaveLength(0);
    await user.click(d.getByRole('button', { name: 'Remove English word 3' }));
    await user.click(d.getByRole('button', { name: 'Remove English word 2' }));
    await user.click(d.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(calls(/\/admin\/puzzles$/, 'POST')).toHaveLength(1));
  });

  test('a complete puzzle is saved, then published', async () => {
    mount(); const { user, d } = await openNew();
    await user.type(d.getByLabelText('Title (English)'), 'Rivers');
    await user.type(d.getByLabelText('Title (Gujarati)'), 'નદીઓ');
    await user.click(d.getByRole('button', { name: 'All' }));
    for (let i = 0; i < 5; i++) {
      await user.type(d.getByLabelText(`English word ${i + 1}`), EN[i]);
      await user.type(d.getByLabelText(`Gujarati word ${i + 1}`), GU[i]);
    }
    await user.click(d.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bodyOf(/\/admin\/puzzles$/, 'POST')).toMatchObject({ ageGroups: ALL, content: { wordsEn: words(EN), wordsGu: words(GU) } });
    expect(calls(/\/admin\/puzzles\/9\/publish$/, 'POST')).toHaveLength(1);
  }, 20000);

  test('a published puzzle cannot be saved with fewer than 5 words', async () => {
    mount(); const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit Festivals' }));
    const d = within(screen.getByRole('dialog'));
    await user.click(d.getByRole('button', { name: 'Remove English word 5' }));
    await user.click(d.getByRole('button', { name: 'Save changes' }));
    expect(d.getByRole('alert')).toHaveTextContent('Add at least 5 English words (now 4)');
    expect(calls(/./, 'PATCH')).toHaveLength(0);
    await user.click(d.getByRole('button', { name: 'Add English word' }));
    await user.type(d.getByLabelText('English word 5'), 'Pongal');
    await user.click(d.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(calls(/./, 'PATCH')).toHaveLength(1));
    expect(Object.keys(bodyOf(/\/admin\/puzzles\/1$/, 'PATCH'))).toEqual(['content']);
  });
});

describe('Featured Today', () => {
  const open = async () => {
    mount(); const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Featured Today' }));
    return { user, table: await screen.findByRole('table', { name: 'Featured Today' }) };
  };

  test('days are plain dates: no time zone shift, across a new year and the clock change', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2027-03-13', 2)).toBe('2027-03-15');
    expect(dayLabel('2026-12-30')).toMatch(/Wed.*30 Dec 2026/);
  });

  test('14 days from the server’s New York today; Later and Earlier move on', async () => {
    const { user, table } = await open();
    const today = await rowOf(dayLabel(TODAY));
    expect(today).toHaveTextContent('Today');
    expect(within(table).getAllByRole('button', { name: /^Choose puzzle for/ })).toHaveLength(14);
    expect(screen.getByRole('button', { name: 'Earlier' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Later' }));
    expect(within(table).getByText(dayLabel('2027-01-13'))).toBeInTheDocument();
    expect(within(table).queryByText(dayLabel(TODAY))).toBeNull();
  });

  test('choose: published puzzles only, warns when it is not for all ages, saves for that date; then remove', async () => {
    const { user } = await open();
    const day = '2027-01-01';
    await user.click(await screen.findByRole('button', { name: `Choose puzzle for ${dayLabel(day)}` }));
    const d = within(screen.getByRole('dialog'));
    expect(d.getAllByRole('option').map((o) => o.textContent)).toEqual(['Choose a puzzle', 'Festivals', 'Avatars (not all ages)']);
    expect(d.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.selectOptions(d.getByLabelText('Puzzle'), '1');
    expect(d.queryByRole('alert')).toBeNull();
    await user.selectOptions(d.getByLabelText('Puzzle'), '2');
    expect(d.getByRole('alert')).toHaveTextContent('not for all age groups');
    await user.click(d.getByRole('button', { name: 'Save' }));
    expect(await rowOf('Avatars')).toHaveTextContent('Not for all age groups');
    expect(bodyOf(/\/featured\/2027-01-01$/, 'PUT')).toEqual({ puzzleId: 2 });
    await user.click(await screen.findByRole('button', { name: `Remove puzzle for ${dayLabel(day)}` }));
    await waitFor(() => expect(screen.queryByText('Avatars')).toBeNull());
    expect(calls(/\/featured\/2027-01-01$/, 'DELETE')).toHaveLength(1);
  });

  test('a featured puzzle that was unpublished is marked', async () => {
    featured[TODAY] = 3;
    await open();
    expect(await rowOf('Mandir')).toHaveTextContent('Unpublished: not shown in the app');
  });
});

test('Sparks settings: puzzle rules are checked, confirmed and sent on their own', async () => {
  role = 'full_admin';
  mount('/sparks-settings'); const user = userEvent.setup();
  const bonus = await screen.findByLabelText('Featured bonus');
  expect(screen.getByLabelText('Minimum seconds per word')).toHaveValue(3);
  const perDay = screen.getByLabelText('Rewards per puzzle per day');
  await user.clear(perDay); await user.type(perDay, '0');
  expect(screen.getByText('Use a whole number from 1 to 100.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  await user.clear(perDay); await user.type(perDay, '1');
  await user.clear(bonus); await user.type(bonus, '25');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveTextContent('Featured bonus: 10 → 25');
  await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('Sparks settings saved · 1 change')).toBeInTheDocument();
  expect(bodyOf(/\/admin\/sparks\/config$/, 'PUT')).toEqual({ puzzleRules: { featuredBonus: 25 } });
});
