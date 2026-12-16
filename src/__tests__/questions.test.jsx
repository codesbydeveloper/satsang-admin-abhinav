import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import App from '../App';
import { AuthProvider } from '../auth';
import {
  addOption, ageGroupsOf, changeType, emptyForm, filterParams, fromQuestion, groupIdsOf, groupsOf, imageError, lengthProblems, lengthTone, markCorrect, modeGroupWarning, modesOf,
  moveOption, patchOf, questionLengthProblems, removeOption, sheetError, shuffleItems, skipReason, structureProblems, textLength, textLimitsOf, toBody, toggleGroup, toggleMode,
} from '../questions';

// M3 chunk 3.1B: Question Bank in the Admin Panel (backend 3.1A /admin/questions, /admin/quiz-groups).

const json = (status, body) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
const fileReply = (name) => Promise.resolve({ ok: true, status: 200, headers: { get: () => `attachment; filename="${name}"` }, blob: () => Promise.resolve(new Blob(['x'])) });
const GROUPS = [
  { id: 1, mode: 'satsang', name: { en: 'Sabha 1-10', gu: 'સભા ૧-૧૦' }, type: 'sabha_range', active: true, sortOrder: 1, questions: 3, published: 2 },
  { id: 2, mode: 'satsang', name: { en: 'Sabha 11-20', gu: null }, type: 'sabha_range', active: true, sortOrder: 2, questions: 0, published: 0 },
  { id: 6, mode: 'sanatan', name: { en: 'Bhagavad Gita', gu: 'ભગવદ્ ગીતા' }, type: 'topic', active: true, sortOrder: 1, questions: 1, published: 1 },
];
const opt = (id, en, gu, extra = {}) => ({ id, text: { en, gu }, isCorrect: false, correctPosition: null, ...extra });
// The backend view carries both forms: modes / quizGroups (every value) and the older mode / quizGroup (the first one).
const question = (o = {}) => {
  const q = base(o);
  return { modes: [q.mode], quizGroups: q.quizGroup ? [q.quizGroup] : [], ...q };
};
const base = (o) => ({
  id: 11, mode: 'satsang', quizGroup: { id: 1, mode: 'satsang', name: GROUPS[0].name, type: 'sabha_range' }, type: 'multiple_choice', status: 'draft',
  text: { en: 'Who founded the Sampraday?', gu: 'સંપ્રદાયની સ્થાપના કોણે કરી?' }, explanation: { en: null, gu: null }, difficulty: 'easy', useIn: 'both',
  ageGroups: ['Bals/Balikas A', 'Bals/Balikas B'],
  options: [opt(1, 'Bhagwan Swaminarayan', 'ભગવાન સ્વામિનારાયણ', { isCorrect: true }), opt(2, 'Gunatitanand Swami', 'ગુણાતીતાનંદ સ્વામી')],
  languages: { en: true, gu: true }, image: null, imageFileName: null, sample: false, publishProblems: [],
  stats: { timesAnswered: 40, timesCorrect: 30, correctRate: 0.75 }, ...o,
});

let role; let state; let xhrs; let xhrHandler;
const calls = (re, method = 'GET') => global.fetch.mock.calls.filter(([u, o]) => re.test(u) && (o?.method || 'GET') === method);
const bodyOf = (re, method) => JSON.parse(calls(re, method).at(-1)[1].body);

class FakeXHR {
  constructor() { this.headers = {}; this.upload = {}; xhrs.push(this); }
  open(method, url) { this.method = method; this.url = url; }
  setRequestHeader(k, v) { this.headers[k] = v; }
  send(form) { this.form = form; queueMicrotask(() => xhrHandler(this)); }
  abort() { this.onabort?.(); }
  reply(status, body) { this.status = status; this.responseText = JSON.stringify(body); this.onload?.(); }
}

beforeEach(() => {
  role = 'content_editor';
  state = {
    questions: [
      question(),
      question({ id: 12, status: 'published', text: { en: 'Arrange the Yugas', gu: null }, type: 'arrange_order', quizGroup: null, ageGroups: [],
        stats: { timesAnswered: 0, timesCorrect: 0, correctRate: null }, publishProblems: [{ field: 'textGu', message: 'Add the Gujarati question' }],
        options: [opt(21, 'Treta', 'ત્રેતા', { correctPosition: 2 }), opt(22, 'Satya', 'સત્ય', { correctPosition: 1 }), opt(23, 'Kali', 'કળિ', { correctPosition: 3 })] }),
    ],
    groups: GROUPS.map((g) => ({ ...g })),
    config: { limits: { questionMax: 120, optionMax: 75, explanationMax: 2000 } },
  };
  xhrs = [];
  xhrHandler = (x) => x.reply(200, {});
  global.XMLHttpRequest = FakeXHR;
  global.URL.createObjectURL = vi.fn(() => 'blob:x');
  global.URL.revokeObjectURL = vi.fn();
  sessionStorage.setItem('ssa_admin_token', 'tok');
  global.fetch = vi.fn((url, opts = {}) => {
    const m = opts.method || 'GET';
    const body = opts.body ? JSON.parse(opts.body) : null;
    const path = url.replace(/^.*\/api\/v1/, '').split('?')[0];
    if (path === '/admin/auth/me') return json(200, { admin: { id: 1, email: 'e@x.org', name: 'Editor', role } });
    if (path.startsWith('/admin/dashboard')) return json(503, { error: { code: 'UNAVAILABLE', message: 'not needed' } });
    if (path.startsWith('/admin/deletion-requests')) return json(200, { counts: { pending: 0 }, rows: [], total: 0 });
    if (path === '/admin/quiz-groups' && m === 'GET') {
      const mode = new URL(url).searchParams.get('mode');
      return json(200, { quizGroups: state.groups.filter((g) => !mode || g.mode === mode) });
    }
    if (path === '/admin/quiz-groups/order' && m === 'PUT') return json(200, body);
    if (path === '/admin/quiz-groups' && m === 'POST') {
      const g = { id: 30, mode: body.mode, name: { en: body.nameEn, gu: body.nameGu }, type: body.type, active: body.active, questions: 0, published: 0 };
      state.groups.push(g); return json(201, { quizGroup: g });
    }
    let mm = /^\/admin\/quiz-groups\/(\d+)$/.exec(path);
    if (mm && m === 'PATCH') {
      const g = state.groups.find((x) => x.id === Number(mm[1]));
      Object.assign(g, 'active' in body ? { active: body.active } : {});
      return json(200, { quizGroup: g });
    }
    if (mm && m === 'DELETE') {
      const g = state.groups.find((x) => x.id === Number(mm[1]));
      if (g.questions) return json(409, { error: { code: 'QUIZ_GROUP_IN_USE', message: `${g.questions} question(s) use this quiz group: move them or deactivate the group instead` } });
      state.groups = state.groups.filter((x) => x !== g); return json(200, { deleted: true, id: g.id });
    }
    if (path === '/admin/questions' && m === 'GET') { const qs = state.listRows || state.questions; return json(200, { questions: qs, page: 1, pageSize: 25, total: qs.length }); }
    if (path === '/admin/questions' && m === 'POST') {
      const qgs = body.quizGroupIds.map((id) => state.groups.find((g) => g.id === id));
      const q = question({ id: 50, modes: body.modes, mode: body.modes[0], quizGroups: qgs, quizGroup: qgs[0] || null, type: body.type, text: { en: body.textEn, gu: body.textGu }, ageGroups: body.ageGroups,
        options: body.options.map((o, i) => opt(100 + i, o.textEn, o.textGu, { isCorrect: !!o.isCorrect, correctPosition: o.correctPosition ?? null })),
        publishProblems: body.textGu ? [] : [{ field: 'textGu', message: 'Add the Gujarati question' }], stats: { timesAnswered: 0, timesCorrect: 0, correctRate: null } });
      state.questions.push(q); return json(201, { question: q });
    }
    if (path === '/admin/questions/config') return state.config ? json(200, state.config) : json(500, { error: { code: 'SERVER', message: 'down' } });
    if (path === '/admin/questions/counts') {
      const cell = (n) => ({ published: n, warning: n < 20 });
      return json(200, { threshold: 20, useIn: 'all', modes: [
        { mode: 'satsang', ...cell(25), withoutGroup: 0, ageGroups: [{ key: 'Shishu', label: 'Shishu', ...cell(25) }, { key: 'Vadil', label: 'Vadil', ...cell(3) }],
          quizGroups: [{ id: 1, name: GROUPS[0].name, active: true, ...cell(25), ageGroups: [{ key: 'Shishu', ...cell(25) }, { key: 'Vadil', ...cell(3) }] }] },
        { mode: 'sanatan', ...cell(0), withoutGroup: 0, ageGroups: [{ key: 'Shishu', label: 'Shishu', ...cell(0) }, { key: 'Vadil', label: 'Vadil', ...cell(0) }], quizGroups: [] },
      ] });
    }
    if (path === '/admin/questions/export.csv') return fileReply('satsang-spark-questions-2026-12-05.csv');
    if (path === '/admin/questions/template') return fileReply('Satsang-Spark-Question-Template.xlsx');
    mm = /^\/admin\/questions\/import\/(\w+)\/confirm$/.exec(path);
    if (mm) return json(201, { imported: 1, questionIds: [60], createdQuizGroups: [{ id: 31, mode: 'sanatan', name: 'Puranas' }], summary: { rows: 3, ready: 1, errors: 1, skipped: 1, newQuizGroups: [] }, rows: [] });
    mm = /^\/admin\/questions\/(\d+)(?:\/(publish|unpublish|archive|duplicate))?$/.exec(path);
    if (mm) {
      const q = state.questions.find((x) => x.id === Number(mm[1]));
      const action = mm[2];
      if (action === 'duplicate') { const c = { ...q, id: 70, status: 'draft' }; state.questions.push(c); return json(201, { question: c }); }
      if (action) {
        const to = { publish: 'published', unpublish: 'draft', archive: 'archived' }[action];
        if (q.status === to) return json(409, { error: { code: 'STATUS_CONFLICT', message: 'already' } });
        if (action === 'publish' && q.publishProblems.length) return json(400, { error: { code: 'QUESTION_NOT_PUBLISHABLE', message: q.publishProblems[0].message, details: q.publishProblems } });
        q.status = to; return json(200, { question: q });
      }
      if (m === 'PATCH') {
        if (body.textGu) { q.text = { ...q.text, gu: body.textGu }; q.publishProblems = []; }
        if (body.difficulty) q.difficulty = body.difficulty;
        return json(200, { question: q });
      }
      if (m === 'DELETE') return json(200, q.status === 'draft' ? { deleted: true, archived: false, id: q.id } : { deleted: false, archived: true, id: q.id });
      return json(200, { question: q });
    }
    return json(404, { error: { code: 'NOT_FOUND', message: `unmocked ${m} ${path}` } });
  });
});
afterEach(() => { vi.clearAllMocks(); sessionStorage.clear(); });

const mount = (path = '/questions') => render(<MemoryRouter initialEntries={[path]}><AuthProvider><App /></AuthProvider></MemoryRouter>);
const table = async () => screen.findByRole('table', { name: 'Questions' });

describe('helpers', () => {
  test('arrange: the list order is the correct order; loading sorts by correctPosition', () => {
    const f = fromQuestion(question({ type: 'arrange_order', options: [opt(1, 'B', 'બ', { correctPosition: 2 }), opt(2, 'A', 'અ', { correctPosition: 1 })] }));
    expect(f.options.map((o) => o.textEn)).toEqual(['A', 'B']);
    const moved = moveOption(f, 0, 1);
    expect(toBody(moved).options).toEqual([{ textEn: 'B', textGu: 'બ', correctPosition: 1 }, { textEn: 'A', textGu: 'અ', correctPosition: 2 }]);
  });

  test('type changes: True / False gets its fixed options; multiple choice keeps one correct', () => {
    let f = emptyForm();
    f = changeType(f, 'true_false');
    expect(f.options.map((o) => [o.textEn, o.textGu, o.isCorrect])).toEqual([['True', 'સાચું', true], ['False', 'ખોટું', false]]);
    expect(addOption(f)).toBe(f);
    expect(removeOption(f, 0)).toBe(f);
    f = changeType(changeType(emptyForm(), 'multi_select'), 'multiple_choice');
    expect(f.options.filter((o) => o.isCorrect)).toHaveLength(1);
    expect(changeType(emptyForm(), 'arrange_order').options.every((o) => !o.isCorrect)).toBe(true);
  });

  test('correct marking: radio for one, checkboxes for multi-select', () => {
    const f = emptyForm();
    expect(markCorrect(f, 2).options.map((o) => o.isCorrect)).toEqual([false, false, true]);
    const m = { ...f, type: 'multi_select' };
    expect(markCorrect(markCorrect(m, 1, true), 2, true).options.map((o) => o.isCorrect)).toEqual([true, true, true]);
  });

  test('option limits per type', () => {
    let f = emptyForm();
    for (let i = 0; i < 5; i++) f = addOption(f);
    expect(f.options).toHaveLength(6);
    f = removeOption(removeOption(removeOption(removeOption(f, 0), 0), 0), 0);
    expect(f.options).toHaveLength(2);
    expect(removeOption(f, 0).options).toHaveLength(2);
    expect(f.options.some((o) => o.isCorrect)).toBe(true);   // removing the correct one marks the first
  });

  test('patch sends only changed fields, and the options when the type changes', () => {
    const a = fromQuestion(question());
    expect(patchOf(a, { ...a, difficulty: 'hard' })).toEqual({ difficulty: 'hard' });
    const b = changeType(a, 'multi_select');
    expect(Object.keys(patchOf(a, b)).sort()).toEqual(['options', 'type']);
  });

  test('structure problems mirror the server type rules', () => {
    const f = emptyForm();
    expect(structureProblems(f).map((p) => p.message)).toEqual(expect.arrayContaining(['Write the question (English or Gujarati)', 'Option 1 has no text']));
    const ok = { ...f, textEn: 'Q', options: f.options.map((o, i) => ({ ...o, textEn: `O${i}` })) };
    expect(structureProblems(ok)).toEqual([]);
    expect(structureProblems({ ...ok, type: 'multi_select', options: ok.options.map((o) => ({ ...o, isCorrect: false })) })[0].message).toBe('Mark at least 1 correct option');
  });

  test('modes and quiz groups: read both backend forms, save { modes, quizGroupIds }', () => {
    const both = question({ modes: ['sanatan', 'satsang'], quizGroups: [GROUPS[2], GROUPS[0]] });
    expect(modesOf(both)).toEqual(['satsang', 'sanatan']);
    expect(groupsOf(both).map((g) => g.id)).toEqual([6, 1]);
    // an older view with only mode / quizGroup
    expect(modesOf({ mode: 'sanatan' })).toEqual(['sanatan']);
    expect(groupsOf({ quizGroup: GROUPS[1] }).map((g) => g.id)).toEqual([2]);
    expect(groupsOf({ quizGroup: null })).toEqual([]);
    const f = fromQuestion(both);
    expect(toBody(f)).toMatchObject({ modes: ['satsang', 'sanatan'], quizGroupIds: [1, 6] });
    expect(toBody(f)).not.toHaveProperty('mode');
    expect(toBody(f)).not.toHaveProperty('quizGroupId');
    expect(toBody(emptyForm('sanatan'))).toMatchObject({ modes: ['sanatan'], quizGroupIds: [] });
    // the order of ticking does not make a change
    expect(patchOf(f, { ...f, quizGroupIds: [6, 1] })).toEqual({});
    expect(patchOf(f, toggleGroup(f, 2, true))).toEqual({ quizGroupIds: [1, 2, 6] });
  });

  test('loading reads every backend shape of modes, quiz groups and age groups', () => {
    // quizGroupIds only (no quizGroups objects), modes as a list
    expect(groupIdsOf({ quizGroupIds: [6, 1], quizGroups: [] })).toEqual([6, 1]);
    // empty quizGroups but the older quizGroup set
    expect(groupIdsOf({ quizGroups: [], quizGroup: { id: 2 } })).toEqual([2]);
    expect(groupIdsOf({ quizGroupId: '6' })).toEqual([6]);
    expect(groupIdsOf({ quizGroupIds: '1, 2' })).toEqual([1, 2]);
    expect(groupIdsOf({ quizGroups: null, quizGroup: null })).toEqual([]);
    expect(groupsOf({ quizGroupIds: [6] }, GROUPS)[0].name.en).toBe('Bhagavad Gita');
    expect(modesOf({ modes: 'sanatan,satsang' })).toEqual(['satsang', 'sanatan']);
    expect(modesOf({ modes: [], mode: 'Sanatan' })).toEqual(['sanatan']);
    // age groups: keys, labels, { key } objects, a comma string, or the older single ageGroup
    expect(ageGroupsOf({ ageGroups: ['Vadil', 'Shishu'] })).toEqual(['Shishu', 'Vadil']);
    expect(ageGroupsOf({ ageGroups: [{ key: 'Bals/Balikas A' }, { ageGroup: 'Vadil' }] })).toEqual(['Bals/Balikas A', 'Vadil']);
    expect(ageGroupsOf({ ageGroups: 'Shishu, Yuvak/Yuvati A' })).toEqual(['Shishu', 'Yuvak/Yuvatis A']);
    expect(ageGroupsOf({ ageGroups: 'Kishor/Kishori, Vadil' })).toEqual(['Kishors/Kishoris', 'Vadil']);
    // old keys stay (shown as "(old)") in the list; the editor ticks the group that replaced them
    expect(ageGroupsOf({ ageGroups: ['Vadil', 'Kishors/Kishoris B', 'Kishors/Kishoris A'] })).toEqual(['Kishors/Kishoris A', 'Kishors/Kishoris B', 'Vadil']);
    expect(fromQuestion(question({ ageGroups: ['Kishors/Kishoris A', 'Kishors/Kishoris B', 'Shishu'] })).ageGroups).toEqual(['Shishu', 'Kishors/Kishoris']);
    expect(ageGroupsOf({ ageGroups: [], ageGroup: 'Vadil' })).toEqual(['Vadil']);
    expect(ageGroupsOf({})).toEqual([]);
    const f = fromQuestion(question({ modes: undefined, mode: 'satsang', quizGroups: undefined, quizGroup: null, quizGroupIds: [1, 2], ageGroups: 'Vadil' }));
    expect(f).toMatchObject({ modes: ['satsang'], quizGroupIds: [1, 2], ageGroups: ['Vadil'] });
  });

  test('toggleMode keeps at least one mode and drops the groups of an unticked mode', () => {
    let f = { ...emptyForm('satsang'), quizGroupIds: [1] };
    expect(toggleMode(f, 'satsang', false, GROUPS)).toBe(f);   // the last mode stays
    f = toggleMode(f, 'sanatan', true, GROUPS);
    expect(f.modes).toEqual(['satsang', 'sanatan']);
    f = toggleGroup(f, 6, true);
    expect(f.quizGroupIds).toEqual([1, 6]);
    f = toggleMode(f, 'satsang', false, GROUPS);
    expect(f).toMatchObject({ modes: ['sanatan'], quizGroupIds: [6] });
    expect(toggleGroup(toggleGroup(f, 6, true), 6, false).quizGroupIds).toEqual([]);
    expect(structureProblems({ ...f, modes: [] }).map((p) => p.message)).toContain('Tick at least one mode');
  });

  test('warning when both modes are ticked but the groups are of one mode only', () => {
    const f = { ...emptyForm(), modes: ['satsang', 'sanatan'], quizGroupIds: [1, 2] };
    expect(modeGroupWarning(f, GROUPS)).toMatch(/every quiz group chosen is Satsang\. In Sanatan this question is in no quiz group/);
    expect(modeGroupWarning({ ...f, quizGroupIds: [1, 6] }, GROUPS)).toBeNull();
    expect(modeGroupWarning({ ...f, quizGroupIds: [] }, GROUPS)).toBeNull();
    expect(modeGroupWarning({ ...f, modes: ['satsang'] }, GROUPS)).toBeNull();
    expect(modeGroupWarning({ ...f, quizGroupIds: [6] }, GROUPS)).toMatch(/is Sanatan\. In Satsang/);
  });

  test('arrange preview shuffle never shows the correct order', () => {
    const items = ['a', 'b', 'c'];
    expect(shuffleItems(items, () => 0.99)).not.toEqual(items);   // this random alone gives the same order
    for (let i = 0; i < 50; i++) expect(shuffleItems(items)).not.toEqual(items);
    expect(shuffleItems(['a'])).toEqual(['a']);
  });

  test('file checks and labels', () => {
    expect(imageError(new File(['x'], 'a.gif'))).toMatch(/PNG or JPEG/);
    expect(imageError(new File(['x'], 'a.png'))).toBeNull();
    expect(sheetError(new File(['x'], 'q.pdf'))).toMatch(/\.xlsx or \.csv/);
    expect(sheetError(new File(['x'], 'q.CSV'))).toBeNull();
    expect(skipReason({ reason: 'already_in_bank', questionId: 4 })).toBe('Already in the bank (#4)');
    expect(filterParams({ mode: 'satsang', search: '  Gita ' })).toMatchObject({ mode: 'satsang', search: 'Gita' });
  });
});

describe('Questions page', () => {
  test('Content Editor sees Questions and Quiz groups in the sidebar; list shows the columns', async () => {
    mount();
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: /Questions/ })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: /Quiz groups/ })).toBeInTheDocument();
    const t = await table();
    const row = (await within(t).findByText('Who founded the Sampraday?')).closest('tr');
    expect(within(row).getByText('સંપ્રદાયની સ્થાપના કોણે કરી?')).toBeInTheDocument();
    expect(within(row).getByText('Multiple choice')).toBeInTheDocument();
    expect(within(row).getByText('Sabha 1-10')).toBeInTheDocument();
    expect(within(row).getByText('Bals/Balikas A')).toBeInTheDocument();
    expect(within(row).getByText('75%')).toBeInTheDocument();
    const row2 = within(t).getByText('Arrange the Yugas').closest('tr');
    expect(within(row2).getByText('No Gujarati')).toBeInTheDocument();
    expect(within(row2).getByText('None')).toBeInTheDocument();
    expect(within(row2).getByText('Published')).toBeInTheDocument();
  });

  test('filters are sent to the list and to the CSV export', async () => {
    const user = userEvent.setup();
    mount();
    await table();
    await user.selectOptions(screen.getByLabelText('Mode'), 'satsang');
    await user.selectOptions(screen.getByLabelText('Status'), 'draft');
    await user.selectOptions(screen.getByLabelText('Quiz group'), '1');
    await user.type(screen.getByLabelText('Search questions'), 'Gita{Enter}');
    await waitFor(() => {
      const u = new URL(calls(/\/admin\/questions\?/).at(-1)[0]);
      expect(Object.fromEntries(u.searchParams)).toMatchObject({ mode: 'satsang', status: 'draft', quizGroupId: '1', search: 'Gita', page: '1', pageSize: '25' });
    });
    await user.click(screen.getByRole('button', { name: /Export CSV/ }));
    await waitFor(() => expect(calls(/export\.csv/)).toHaveLength(1));
    const u = new URL(calls(/export\.csv/)[0][0]);
    expect(Object.fromEntries(u.searchParams)).toEqual({ mode: 'satsang', status: 'draft', quizGroupId: '1', search: 'Gita' });
    expect(await screen.findByText('CSV downloaded')).toBeInTheDocument();
  });

  test('bulk publish: skips questions already published and lists the ones that fail', async () => {
    const user = userEvent.setup();
    state.questions.push(question({ id: 13, text: { en: 'Needs Gujarati', gu: null }, publishProblems: [{ field: 'textGu', message: 'Add the Gujarati question' }] }));
    mount();
    await table();
    await user.click(await screen.findByLabelText('Select all on this page'));
    const bar = screen.getByRole('region', { name: 'Bulk actions' });
    expect(within(bar).getByText('3 selected')).toBeInTheDocument();
    await user.click(within(bar).getByRole('button', { name: 'Publish' }));
    expect(await screen.findByText('1 question published.')).toBeInTheDocument();
    expect(screen.getByText(/1 already were/)).toBeInTheDocument();
    expect(screen.getByText('#13: Add the Gujarati question')).toBeInTheDocument();
    expect(calls(/\/admin\/questions\/12\/publish/, 'POST')).toHaveLength(0);
    expect(calls(/\/admin\/questions\/(11|13)\/publish/, 'POST')).toHaveLength(2);
  });

  test('new question: save draft sends the body, then shows what still blocks publishing from the server', async () => {
    const user = userEvent.setup();
    mount();
    await table();
    await user.click(screen.getByRole('button', { name: /New question/ }));
    const d = await screen.findByRole('dialog', { name: 'New question' });
    expect(within(d).getByText('Save the draft to see what still blocks publishing.')).toBeInTheDocument();
    // a picture needs a saved question first
    expect(within(d).getByText('Save the draft first, then add a picture.')).toBeInTheDocument();
    await user.click(within(d).getByRole('button', { name: 'Save draft' }));
    expect(within(d).getByText('Write the question (English or Gujarati)')).toBeInTheDocument();
    expect(calls(/\/admin\/questions$/, 'POST')).toHaveLength(0);

    await user.click(within(d).getByRole('checkbox', { name: 'Sabha 1-10' }));
    await user.click(within(d).getByLabelText('Vadil'));
    await user.type(within(d).getAllByLabelText('English')[0], 'Who wrote the Vachanamrut?');
    await user.type(within(d).getByLabelText('Option 1 English'), 'Bhagwan Swaminarayan');
    await user.type(within(d).getByLabelText('Option 2 English'), 'Someone else');
    await user.type(within(d).getByLabelText('Option 3 English'), 'Nobody');
    await user.click(within(d).getByLabelText('Option 2 is correct'));
    await user.click(within(d).getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(calls(/\/admin\/questions$/, 'POST')).toHaveLength(1));
    expect(bodyOf(/\/admin\/questions$/, 'POST')).toEqual({
      modes: ['satsang'], quizGroupIds: [1], type: 'multiple_choice', difficulty: 'easy', useIn: 'both', ageGroups: ['Vadil'],
      textEn: 'Who wrote the Vachanamrut?', textGu: null, explanationEn: null, explanationGu: null,
      options: [{ textEn: 'Bhagwan Swaminarayan', textGu: null, isCorrect: false }, { textEn: 'Someone else', textGu: null, isCorrect: true }, { textEn: 'Nobody', textGu: null, isCorrect: false }],
    });
    const d2 = await screen.findByRole('dialog', { name: 'Question #50' });
    expect(within(d2).getByRole('list', { name: 'What still blocks publishing' })).toHaveTextContent('Add the Gujarati question');
    expect(within(d2).getByText('Draft #50 saved')).toBeInTheDocument();
  });

  test('editor: mode checkboxes, groups of the ticked modes only, warning (not a block) for one-mode groups', async () => {
    const user = userEvent.setup();
    mount();
    await table();
    await user.click(screen.getByRole('button', { name: /New question/ }));
    const d = await screen.findByRole('dialog', { name: 'New question' });
    const modes = within(d).getByRole('group', { name: /Modes/ });
    const groupsBox = within(d).getByRole('group', { name: /Quiz groups/ });
    // Satsang only: the last ticked mode cannot be unticked; Sanatan groups are not offered
    expect(within(modes).getByRole('checkbox', { name: 'Satsang' })).toBeChecked();
    expect(within(modes).getByRole('checkbox', { name: 'Satsang' })).toBeDisabled();
    expect(within(groupsBox).getAllByRole('checkbox').map((c) => c.closest('label').textContent)).toEqual(['Sabha 1-10', 'Sabha 11-20']);

    await user.click(within(modes).getByRole('checkbox', { name: 'Sanatan' }));
    expect(within(modes).getByRole('checkbox', { name: 'Satsang' })).toBeEnabled();
    expect(within(groupsBox).getAllByRole('checkbox').map((c) => c.closest('label').textContent))
      .toEqual(['Satsang · Sabha 1-10', 'Satsang · Sabha 11-20', 'Sanatan · Bhagavad Gita']);
    await user.click(within(groupsBox).getByRole('checkbox', { name: /Sabha 1-10/ }));
    expect(within(d).getByText(/every quiz group chosen is Satsang/)).toBeInTheDocument();

    // the warning does not block saving
    await user.type(within(d).getAllByLabelText('English')[0], 'Who is Shri Krishna?');
    await user.type(within(d).getByLabelText('Option 1 English'), 'A');
    await user.type(within(d).getByLabelText('Option 2 English'), 'B');
    await user.type(within(d).getByLabelText('Option 3 English'), 'C');
    await user.click(within(d).getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(calls(/\/admin\/questions$/, 'POST')).toHaveLength(1));
    expect(bodyOf(/\/admin\/questions$/, 'POST')).toMatchObject({ modes: ['satsang', 'sanatan'], quizGroupIds: [1] });

    // adding a Sanatan group clears the warning; unticking Satsang drops its group
    const d2 = await screen.findByRole('dialog', { name: 'Question #50' });
    const g2 = within(d2).getByRole('group', { name: /Quiz groups/ });
    await user.click(within(g2).getByRole('checkbox', { name: /Bhagavad Gita/ }));
    expect(within(d2).queryByText(/every quiz group chosen/)).not.toBeInTheDocument();
    await user.click(within(within(d2).getByRole('group', { name: /Modes/ })).getByRole('checkbox', { name: 'Satsang' }));
    expect(within(g2).getAllByRole('checkbox').map((c) => [c.closest('label').textContent, c.checked])).toEqual([['Bhagavad Gita', true]]);
  });

  test('list shows every mode badge and every group name; an edited both-mode question loads its groups', async () => {
    const user = userEvent.setup();
    state.questions.push(question({ id: 14, text: { en: 'In both modes', gu: null }, modes: ['satsang', 'sanatan'],
      quizGroups: [GROUPS[0], GROUPS[2]] }));
    mount();
    const t = await table();
    const row = (await within(t).findByText('In both modes')).closest('tr');
    expect(within(row).getByText('Satsang')).toHaveClass('pill');
    expect(within(row).getByText('Sanatan')).toHaveClass('pill');
    expect(within(row).getByText('Sabha 1-10')).toBeInTheDocument();
    expect(within(row).getByText('Bhagavad Gita')).toBeInTheDocument();
    const one = within(t).getByText('Who founded the Sampraday?').closest('tr');
    expect(within(one).getByText('Satsang')).toHaveClass('pill');
    expect(within(one).queryByText('Sanatan')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit question 14' }));
    const d = await screen.findByRole('dialog', { name: 'Question #14' });
    const g = within(d).getByRole('group', { name: /Quiz groups/ });
    expect(within(g).getByRole('checkbox', { name: /Sabha 1-10/ })).toBeChecked();
    expect(within(g).getByRole('checkbox', { name: /Bhagavad Gita/ })).toBeChecked();
    expect(within(g).getByRole('checkbox', { name: /Sabha 11-20/ })).not.toBeChecked();
    expect(within(d).queryByText(/every quiz group chosen/)).not.toBeInTheDocument();
  });

  test('opening a published question shows its groups and age groups ticked; saving keeps them', async () => {
    const user = userEvent.setup();
    const full = question({ id: 15, status: 'published', text: { en: 'Published both', gu: 'બંને' }, modes: ['satsang', 'sanatan'],
      quizGroups: [GROUPS[0], GROUPS[2]], quizGroupIds: [1, 6], ageGroups: ['Shishu', 'Vadil'] });
    state.questions.push(full);
    // the list row is the older, shorter view: one mode, one group, no age groups. The editor loads the question itself.
    const { modes: _m, quizGroups: _g, quizGroupIds: _i, ...older } = full;
    state.listRows = [...state.questions.slice(0, -1), { ...older, ageGroups: [] }];
    mount();
    await user.click(await screen.findByRole('button', { name: 'Edit question 15' }));
    const d = await screen.findByRole('dialog', { name: 'Question #15' });
    await waitFor(() => expect(calls(/\/admin\/questions\/15$/)).toHaveLength(1));
    const modes = within(d).getByRole('group', { name: /Modes/ });
    await waitFor(() => expect(within(modes).getByRole('checkbox', { name: 'Sanatan' })).toBeChecked());
    expect(within(modes).getByRole('checkbox', { name: 'Satsang' })).toBeChecked();
    const g = within(d).getByRole('group', { name: /Quiz groups/ });
    expect(within(g).getByText('(2 chosen, from both modes)')).toBeInTheDocument();
    expect(within(g).getByRole('checkbox', { name: /Sabha 1-10/ })).toBeChecked();
    expect(within(g).getByRole('checkbox', { name: /Bhagavad Gita/ })).toBeChecked();
    expect(within(g).getByRole('checkbox', { name: /Sabha 11-20/ })).not.toBeChecked();
    expect(within(d).getByText('(2 chosen)')).toBeInTheDocument();   // age groups
    expect(within(d).getByLabelText('Shishu')).toBeChecked();
    expect(within(d).getByLabelText('Vadil')).toBeChecked();
    expect(within(d).queryByText('Unsaved changes')).not.toBeInTheDocument();
    // nothing changed: the form saves exactly the question's values, so nothing is sent and nothing is erased
    expect(within(d).getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(toBody(fromQuestion(full))).toMatchObject({ modes: ['satsang', 'sanatan'], quizGroupIds: [1, 6], ageGroups: ['Shishu', 'Vadil'] });
    // another change is sent alone: groups, modes and age groups are not in the PATCH
    await user.selectOptions(within(d).getByLabelText('Difficulty'), 'hard');
    await user.click(within(d).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(calls(/\/admin\/questions\/15$/, 'PATCH')).toHaveLength(1));
    expect(bodyOf(/\/admin\/questions\/15$/, 'PATCH')).toEqual({ difficulty: 'hard' });
    expect(within(g).getByRole('checkbox', { name: /Bhagavad Gita/ })).toBeChecked();
    expect(within(d).getByLabelText('Vadil')).toBeChecked();
  });

  test('a failed fresh load keeps the list row values', async () => {
    const user = userEvent.setup();
    const base = global.fetch.getMockImplementation();
    global.fetch.mockImplementation((url, o) => (/\/admin\/questions\/11$/.test(url) && (o?.method || 'GET') === 'GET'
      ? json(500, { error: { code: 'SERVER', message: 'down' } }) : base(url, o)));
    mount();
    await user.click(await screen.findByRole('button', { name: 'Edit question 11' }));
    const d = await screen.findByRole('dialog', { name: 'Question #11' });
    await waitFor(() => expect(calls(/\/admin\/questions\/11$/)).toHaveLength(1));
    expect(within(within(d).getByRole('group', { name: /Quiz groups/ })).getByRole('checkbox', { name: /Sabha 1-10/ })).toBeChecked();
    expect(within(d).getByLabelText('Bals/Balikas A')).toBeChecked();
    expect(within(d).queryByRole('alert')).not.toBeInTheDocument();
  });

  test('sidebar footer says Milestone 3', async () => {
    mount();
    await table();
    expect(screen.getByText('Version 1 · Milestone 3')).toBeInTheDocument();
  });

  test('publish a draft: saves the change first, then publishes; the server refusal lists its problems', async () => {
    const user = userEvent.setup();
    state.questions[0].publishProblems = [{ field: 'image', message: 'Upload the picture "gita.png" first' }];
    mount();
    await user.click(await screen.findByRole('button', { name: 'Edit question 11' }));
    const d = await screen.findByRole('dialog', { name: 'Question #11' });
    await user.selectOptions(within(d).getByLabelText('Difficulty'), 'hard');
    await user.click(within(d).getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(calls(/\/admin\/questions\/11\/publish/, 'POST')).toHaveLength(1));
    expect(bodyOf(/\/admin\/questions\/11$/, 'PATCH')).toEqual({ difficulty: 'hard' });
    expect(within(d).getByRole('list', { name: 'Problems from the server' })).toHaveTextContent('Upload the picture "gita.png" first');

    state.questions[0].publishProblems = [];
    await user.click(within(d).getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Question #11' })).not.toBeInTheDocument());
    expect(await screen.findByText('Question #11 published')).toBeInTheDocument();
  });

  test('True / False is fixed; arrange items move and the preview shows them shuffled in both languages', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole('button', { name: 'Edit question 12' }));
    const d = await screen.findByRole('dialog', { name: 'Question #12' });
    // loaded in the correct order: Satya, Treta, Kali
    expect(within(d).getByLabelText('Option 1 English')).toHaveValue('Satya');
    const en = within(d).getByRole('region', { name: 'English preview' });
    const gu = within(d).getByRole('region', { name: 'Gujarati preview' });
    const shown = within(en).getAllByRole('listitem').map((li) => li.textContent.replace('≡', ''));
    expect(shown).not.toEqual(['Satya', 'Treta', 'Kali']);
    expect(within(gu).getAllByRole('listitem')).toHaveLength(3);
    expect(within(gu).getByText('Gujarati missing')).toBeInTheDocument();   // question text has no Gujarati

    await user.click(within(d).getByRole('button', { name: 'Move item 1 down' }));
    expect(within(d).getByLabelText('Option 1 English')).toHaveValue('Treta');

    await user.selectOptions(within(d).getByLabelText('Type'), 'true_false');
    expect(within(d).getAllByText('True').length).toBeGreaterThan(1);   // the fixed option + both previews
    expect(within(d).queryByRole('button', { name: /Add option/ })).not.toBeInTheDocument();
    expect(within(d).queryByLabelText('Option 1 English')).not.toBeInTheDocument();
    expect(within(d).getByLabelText('Option 1 is correct')).toBeChecked();
  });

  test('duplicate opens the copy; delete is Full Admin only', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole('button', { name: 'Edit question 11' }));
    let d = await screen.findByRole('dialog', { name: 'Question #11' });
    expect(within(d).queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument();
    await user.click(within(d).getByRole('button', { name: /Duplicate/ }));
    d = await screen.findByRole('dialog', { name: 'Question #70' });
    expect(within(d).getByText(/Copy saved as draft #70/)).toBeInTheDocument();
  });

  test('Full Admin: deleting a published question archives it instead', async () => {
    role = 'full_admin';
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole('button', { name: 'Edit question 12' }));
    const d = await screen.findByRole('dialog', { name: 'Question #12' });
    await user.click(within(d).getByRole('button', { name: /Delete/ }));
    const m = await screen.findByRole('dialog', { name: 'Archive instead of delete' });
    await user.click(within(m).getByRole('button', { name: 'Archive question' }));
    expect(await screen.findByText('Question #12 archived (it was published)')).toBeInTheDocument();
    expect(calls(/\/admin\/questions\/12$/, 'DELETE')).toHaveLength(1);
  });

  test('picture upload for a saved question', async () => {
    const user = userEvent.setup();
    xhrHandler = (x) => x.reply(200, { question: question({ image: { url: 'http://localhost:3000/media/questions/a.png', version: 'v1', width: 400, height: 300 }, imageFileName: 'a.png' }) });
    mount();
    await user.click(await screen.findByRole('button', { name: 'Edit question 11' }));
    const d = await screen.findByRole('dialog', { name: 'Question #11' });
    await user.upload(within(d).getByLabelText('Question picture'), new File(['png'], 'a.png', { type: 'image/png' }));
    expect(await within(d).findByAltText('Question picture')).toHaveAttribute('src', 'http://localhost:3000/media/questions/a.png?v=v1');
    expect(xhrs[0].method).toBe('PUT');
    expect(xhrs[0].url).toMatch(/\/admin\/questions\/11\/image$/);
  });

  test('counts tab highlights groups below 20', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole('button', { name: 'Published counts' }));
    const sat = await screen.findByRole('region', { name: 'Satsang counts' });
    const row = within(sat).getByRole('rowheader', { name: 'Sabha 1-10' }).closest('tr');
    const cells = within(row).getAllByRole('cell');
    expect(cells[0]).toHaveTextContent('25');
    expect(cells[0]).not.toHaveClass('count-warn');
    expect(cells[2]).toHaveTextContent('3');
    expect(cells[2]).toHaveClass('count-warn');
    expect(within(screen.getByRole('region', { name: 'Sanatan counts' })).getByText('0 published')).toHaveClass('warn');
    await user.click(screen.getByRole('button', { name: 'Games' }));
    await waitFor(() => expect(calls(/counts\?useIn=games/)).toHaveLength(1));
  });

  test('import: template, preview with row errors / warnings, confirm as drafts', async () => {
    const user = userEvent.setup({ applyAccept: false });
    xhrHandler = (x) => x.reply(200, { importId: 'a'.repeat(32), fileName: 'q.xlsx', expiresAt: '2026-12-05T11:00:00Z',
      summary: { rows: 3, ready: 1, errors: 1, skipped: 1, newQuizGroups: [{ mode: 'sanatan', name: 'Puranas' }] },
      rows: [
        { row: 2, status: 'ready', errors: [], warnings: [{ column: 'Quiz group / Topic', message: 'New Sanatan quiz group "Puranas" will be created' }],
          question: { modes: ['sanatan', 'satsang'], mode: 'sanatan', type: 'multiple_choice', text: { en: 'Who wrote the Puranas?', gu: 'પુરાણો કોણે લખ્યા?' },
            quizGroup: 'Puranas', quizGroups: ['Puranas', 'Sabha 1-10'], ageGroups: ['Vadil'], options: 4 } },
        { row: 3, status: 'error', errors: [{ column: 'Correct answer', message: 'Mark exactly 1 correct option (now 0)' }], warnings: [] },
        { row: 4, status: 'skipped', reason: 'example', errors: [], warnings: [] },
      ] });
    mount();
    await user.click(await screen.findByRole('button', { name: /Import/ }));
    const d = await screen.findByRole('dialog', { name: 'Import questions' });
    expect(within(d).getByText(/27 columns \(A to AA\)/)).toBeInTheDocument();
    expect(within(d).getByText(/MODE, QUIZ GROUP \/ TOPIC and AGE GROUPS are multi-select/)).toBeInTheDocument();
    await user.click(within(d).getByRole('button', { name: /Template \(\.xlsx\)/ }));
    await waitFor(() => expect(calls(/template\?format=xlsx/)).toHaveLength(1));

    await user.upload(within(d).getByLabelText('Question sheet'), new File(['x'], 'q.pdf'));
    expect(within(d).getByRole('alert')).toHaveTextContent('Upload the question sheet as .xlsx or .csv.');
    await user.upload(within(d).getByLabelText('Question sheet'), new File(['x'], 'q.xlsx'));
    const t = await within(d).findByRole('table', { name: 'Import preview' });
    expect(within(t).getByText('Who wrote the Puranas?')).toBeInTheDocument();
    expect(within(t).getByText('Satsang + Sanatan · Multiple choice · Puranas, Sabha 1-10')).toBeInTheDocument();
    expect(within(t).getByText(/Mark exactly 1 correct option/)).toBeInTheDocument();
    expect(within(t).getByText(/will be created/)).toBeInTheDocument();
    expect(within(t).getByText('Example row')).toBeInTheDocument();
    expect(xhrs[0].url).toMatch(/\/admin\/questions\/import\/preview$/);

    await user.click(within(d).getByRole('button', { name: 'Errors' }));
    expect(within(t).queryByText('Who wrote the Puranas?')).not.toBeInTheDocument();

    await user.click(within(d).getByRole('button', { name: 'Import 1 question as drafts' }));
    expect(await within(d).findByText(/New quiz groups: Puranas \(Sanatan\)/)).toBeInTheDocument();
    expect(calls(/import\/a{32}\/confirm/, 'POST')).toHaveLength(1);
    await user.click(within(d).getByRole('button', { name: 'Done' }));
    expect(await screen.findByText('1 question imported as drafts')).toBeInTheDocument();
  });
});

describe('text limits (question 120, option 75)', () => {
  const E_ACUTE = 'e' + String.fromCharCode(0x301);   // e + a combining accent: one character after NFC

  test('characters are counted like the server: code points of the trimmed NFC text', () => {
    expect(textLength('Who founded the Sampraday?')).toBe(26);
    expect(textLength('સ્વામી')).toBe(6);
    expect(textLength('  સ્વામી \n')).toBe(6);
    expect(textLength(E_ACUTE)).toBe(1);
    expect(textLength('🙏')).toBe(1);   // 2 UTF-16 units
    expect([textLength(''), textLength('   '), textLength(null)]).toEqual([0, 0, 0]);
  });

  test('grey up to 90 %, amber above, red only past the limit', () => {
    expect([0, 108, 109, 120, 121].map((n) => lengthTone(n, 120))).toEqual(['', '', 'near', 'near', 'over']);
    expect([67, 68, 75, 76].map((n) => lengthTone(n, 75))).toEqual(['', 'near', 'near', 'over']);
  });

  test('problems are in the server’s words; exactly at the limit is fine', () => {
    const long = question({ text: { en: 'a'.repeat(120), gu: 'ક'.repeat(121) }, options: [opt(1, 'b'.repeat(75), 'ખ'), opt(2, 'c', 'ગ'.repeat(82))] });
    const want = [{ field: 'textGu', message: 'Gujarati question is 121 characters (max 120)' }, { field: 'options.1.textGu', message: 'Gujarati option 2 is 82 characters (max 75)' }];
    expect(questionLengthProblems(long)).toEqual(want);
    expect(lengthProblems(fromQuestion(long))).toEqual(want);
    expect(questionLengthProblems(long, { question: 200, option: 100 })).toEqual([]);
  });

  test('the config answer, with 120 / 75 for anything missing', () => {
    expect(textLimitsOf({ limits: { questionMax: 90, optionMax: 40 } })).toEqual({ question: 90, option: 40 });
    expect(textLimitsOf({ limits: { questionMax: 0 } })).toEqual({ question: 120, option: 75 });
    expect(textLimitsOf(undefined)).toEqual({ question: 120, option: 75 });
  });

  const openNew = async () => {
    mount(); await table();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'New question' }));
    const d = within(await screen.findByRole('dialog', { name: 'New question' }));
    const set = async (field, value) => { await user.clear(field); if (value) { await user.click(field); await user.paste(value); } };
    return { user, d, set };
  };

  test('live counter: Gujarati and English, colours, and Save blocked while a question is over', async () => {
    const { user, d, set } = await openNew();
    const en = d.getAllByLabelText('English')[0];
    const gu = d.getAllByLabelText('Gujarati')[0];
    expect(d.getAllByText('0 / 120')).toHaveLength(2);
    expect(d.getAllByText('0 / 75')).toHaveLength(6);
    await set(gu, 'સ્વામી');
    expect(d.getByText('6 / 120')).toHaveClass('text-count');
    expect(gu).toHaveAccessibleDescription('6 / 120');
    await set(en, 'a'.repeat(108));
    expect(d.getByText('108 / 120')).not.toHaveClass('near');
    await set(en, 'a'.repeat(109));
    expect(d.getByText('109 / 120')).toHaveClass('near');
    expect(d.getByRole('button', { name: 'Save draft' })).toBeEnabled();
    await set(en, 'a'.repeat(121));
    expect(d.getByText('121 / 120 · Too long')).toHaveClass('over');
    expect(en).toHaveAttribute('aria-invalid', 'true');
    expect(d.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    expect(d.getByRole('button', { name: 'Publish' })).toBeDisabled();
    expect(d.getByRole('status')).toHaveTextContent('Shorten the texts marked “Too long” to save.');
    await set(en, 'a'.repeat(120));
    expect(d.getByRole('button', { name: 'Save draft' })).toBeEnabled();
    expect(en).not.toHaveAttribute('aria-invalid');
    expect(calls(/./, 'POST')).toHaveLength(0);
    await user.click(d.getByRole('button', { name: 'Save draft' }));
    expect(d.getByRole('alert')).toHaveTextContent('Option 1 has no text');   // the other checks still run
  });

  test('an option over 75 in one language blocks Save too', async () => {
    const { d, set } = await openNew();
    await set(d.getByLabelText('Option 2 Gujarati'), 'ક'.repeat(76));
    expect(d.getByText('76 / 75 · Too long')).toHaveClass('over');
    expect(d.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    await set(d.getByLabelText('Option 2 Gujarati'), 'ક'.repeat(75));
    expect(d.getByText('75 / 75')).toHaveClass('near');
    expect(d.getByRole('button', { name: 'Save draft' })).toBeEnabled();
  });

  test('the limits come from the server', async () => {
    state.config = { limits: { questionMax: 90, optionMax: 40, explanationMax: 2000 } };
    const { d } = await openNew();
    expect(await d.findAllByText('0 / 90')).toHaveLength(2);
    expect(d.getAllByText('0 / 40')).toHaveLength(6);
  });

  test('120 / 75 when the config fails', async () => {
    state.config = null;
    const { d } = await openNew();
    await waitFor(() => expect(calls(/questions\/config$/)).toHaveLength(1));
    expect(d.getAllByText('0 / 120')).toHaveLength(2);
    expect(d.getAllByText('0 / 75')).toHaveLength(6);
  });

  test('list: a red "Too long" badge on old questions only', async () => {
    state.questions.push(question({ id: 13, text: { en: 'a'.repeat(130), gu: 'સ્વામી' } }));
    mount();
    const badge = within(await table()).findByText('Too long');
    expect(await badge).toHaveClass('pill', 'err');
    expect((await badge).closest('tr')).toHaveTextContent('#13');
    expect(await badge).toHaveAttribute('title', 'English question is 130 characters (max 120)');
  });

  test('filter "Too long": looks through every page of the other filters, then pages the result', async () => {
    const long = (id) => question({ id, text: { en: `${id} ${'a'.repeat(130)}`, gu: 'ક' } });
    const rows = Array.from({ length: 250 }, (_, i) => (i % 8 === 0 ? long(1000 + i) : question({ id: 1000 + i })));   // 32 long ones
    const plain = global.fetch.getMockImplementation();
    global.fetch.mockImplementation((url, o) => {
      const u = new URL(url);
      if (!u.pathname.endsWith('/admin/questions') || (o?.method || 'GET') !== 'GET') return plain(url, o);
      const page = Number(u.searchParams.get('page')); const size = Number(u.searchParams.get('pageSize'));
      return json(200, { questions: rows.slice((page - 1) * size, page * size), page, pageSize: size, total: rows.length });
    });
    const user = userEvent.setup();
    mount(); const t = await table();
    await within(t).findByText(/#1001 /);
    await user.selectOptions(screen.getByLabelText('Status'), 'draft');
    await user.selectOptions(screen.getByLabelText('Text length'), 'yes');
    expect(await screen.findByText('32 questions')).toBeInTheDocument();
    expect(within(t).getAllByText('Too long')).toHaveLength(25);
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();
    const asked = calls(/\/admin\/questions\?/).map(([x]) => Object.fromEntries(new URL(x).searchParams)).filter((p) => p.pageSize === '100');
    expect(asked).toEqual(['1', '2', '3'].map((page) => ({ status: 'draft', page, pageSize: '100' })));
    expect(screen.getByRole('button', { name: /Export CSV/ })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(within(t).getAllByText('Too long')).toHaveLength(7));
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(await screen.findByText('250 questions')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Export CSV/ })).toBeEnabled();
  });

  test('import preview: a text over the limit shows the server’s error under its column', async () => {
    const user = userEvent.setup();
    xhrHandler = (x) => x.reply(200, { importId: 'b'.repeat(32), fileName: 'q.xlsx', expiresAt: '2026-12-16T11:00:00Z',
      summary: { rows: 1, ready: 0, errors: 1, skipped: 0, newQuizGroups: [] },
      rows: [{ row: 2, status: 'error', warnings: [], errors: [
        { column: 'ENG. QUESTION', message: 'English question is 131 characters (max 120)' },
        { column: 'GUJ. OPT. 3', message: 'Gujarati option 3 is 82 characters (max 75)' }] }] });
    mount();
    await user.click(await screen.findByRole('button', { name: /Import/ }));
    const d = within(await screen.findByRole('dialog', { name: 'Import questions' }));
    await user.upload(d.getByLabelText('Question sheet'), new File(['x'], 'q.xlsx'));
    const items = within(await d.findByRole('table', { name: 'Import preview' })).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['ENG. QUESTION: English question is 131 characters (max 120)', 'GUJ. OPT. 3: Gujarati option 3 is 82 characters (max 75)']);
    expect(d.getByRole('button', { name: 'Import 0 questions as drafts' })).toBeDisabled();
  });
});

describe('Quiz groups page', () => {
  test('per mode list; move down saves the whole order; active toggle', async () => {
    const user = userEvent.setup();
    mount('/quiz-groups');
    const t = await screen.findByRole('table', { name: 'Quiz groups' });
    await within(t).findByText('Sabha 1-10');
    expect(within(t).getByText('સભા ૧-૧૦')).toBeInTheDocument();
    expect(within(t).getByText('No Gujarati name')).toBeInTheDocument();
    expect(within(t).queryByText('Bhagavad Gita')).not.toBeInTheDocument();
    expect(within(t).queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument();   // Content Editor

    await user.click(within(t).getByRole('button', { name: 'Move Sabha 1-10 down' }));
    await waitFor(() => expect(calls(/quiz-groups\/order/, 'PUT')).toHaveLength(1));
    expect(bodyOf(/quiz-groups\/order/, 'PUT')).toEqual({ mode: 'satsang', ids: [2, 1] });
    expect(within(t).getAllByRole('row')[1]).toHaveTextContent('Sabha 11-20');

    await user.click(within(t).getByRole('switch', { name: 'Sabha 11-20 active' }));
    await waitFor(() => expect(bodyOf(/quiz-groups\/2$/, 'PATCH')).toEqual({ active: false }));
    expect(await screen.findByText(/Sabha 11-20 is inactive/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Sanatan' }));
    expect(await within(screen.getByRole('table', { name: 'Quiz groups' })).findByText('Bhagavad Gita')).toBeInTheDocument();
  });

  test('add a group; Full Admin delete refused while questions use it shows the message', async () => {
    role = 'full_admin';
    const user = userEvent.setup();
    mount('/quiz-groups');
    await screen.findByText('Sabha 1-10');
    await user.click(screen.getByRole('button', { name: /New quiz group/ }));
    const m = await screen.findByRole('dialog', { name: 'New Satsang quiz group' });
    await user.type(within(m).getByLabelText('Name (English)'), 'Sabha 51-60');
    await user.click(within(m).getByRole('button', { name: 'Add quiz group' }));
    await waitFor(() => expect(bodyOf(/\/admin\/quiz-groups$/, 'POST')).toEqual({ mode: 'satsang', nameEn: 'Sabha 51-60', nameGu: null, type: 'sabha_range', active: true }));
    expect(await screen.findByText('Sabha 51-60')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete Sabha 1-10' }));
    const del = await screen.findByRole('dialog', { name: 'Delete this quiz group?' });
    await user.click(within(del).getByRole('button', { name: 'Delete' }));
    expect(await within(del).findByRole('alert')).toHaveTextContent('3 question(s) use this quiz group: move them or deactivate the group instead');
  });
});
