import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import App from '../App';
import { AuthProvider } from '../auth';

// Quiz settings: quizRules.questionsPerQuiz (5–50) and quizRules.quizRepeatRewardPercent (0–100) through
// GET/PUT /admin/sparks/config. Full Admin edits; a Content Editor reads them from GET /admin/questions/config, read only.

const json = (status, body) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
const RULES = { minScorePercent: 50, rewardsPerGroupPerDay: 1, quizRepeatRewardPercent: 50, questionsPerQuiz: 20 };
const CONFIG = { activities: ['quiz'], ageGroups: [], rewards: [], quizRules: RULES };

// What GET /admin/questions/config gives both roles (backend 7e84fd3); other values than CONFIG, to tell them apart.
const Q_CONFIG = { limits: { questionMax: 120, optionMax: 75, explanationMax: 500 }, quizRules: { questionsPerQuiz: 25, quizRepeatRewardPercent: 40 } };

let role; let getReply; let putReply; let qConfigReply;
const puts = () => global.fetch.mock.calls.filter(([u, o]) => u.endsWith('/admin/sparks/config') && o?.method === 'PUT');
const gets = (re) => global.fetch.mock.calls.filter(([u, o]) => re.test(u) && (o?.method || 'GET') === 'GET');

beforeEach(() => {
  sessionStorage.clear(); localStorage.clear(); sessionStorage.setItem('ssa_admin_token', 'tok');
  role = 'full_admin';
  getReply = () => json(200, CONFIG);
  qConfigReply = () => json(200, Q_CONFIG);
  putReply = (body) => json(200, { changed: [], quizRulesChanged: [], ...CONFIG, quizRules: { ...RULES, ...body.quizRules } });
  global.fetch = vi.fn((url, opts = {}) => {
    const method = opts.method || 'GET';
    if (url.endsWith('/admin/auth/me')) return json(200, { admin: { id: 1, email: 'a@x.org', name: 'Abhinav', role } });
    if (url.endsWith('/admin/sparks/config') && method === 'PUT') return putReply(JSON.parse(opts.body));
    if (url.endsWith('/admin/sparks/config')) return role === 'full_admin' ? getReply() : json(403, { error: { code: 'FORBIDDEN', message: 'Full Admin only' } });
    if (url.endsWith('/admin/questions/config')) return qConfigReply();
    if (url.includes('/admin/deletion-requests')) return json(200, { counts: { pending: 0 }, rows: [], total: 0 });
    return json(404, { error: { code: 'NOT_FOUND', message: 'unmocked' } });
  });
});
afterEach(() => vi.restoreAllMocks());

const mount = () => render(<MemoryRouter initialEntries={['/quiz-settings']}><AuthProvider><App /></AuthProvider></MemoryRouter>);
const questions = () => screen.findByRole('spinbutton', { name: 'Questions per quiz' });
const repeat = () => screen.getByRole('spinbutton', { name: 'Repeat reward percent' });
const save = () => screen.getByRole('button', { name: 'Save' });
const setTo = async (user, input, v) => { await user.clear(input); if (v !== '') await user.type(input, v); };

test('loads and shows the current saved values, with the repeat reward help text', async () => {
  mount();
  expect(await questions()).toHaveValue(20);
  expect(repeat()).toHaveValue(50);
  expect(screen.getByText('Sparks given when a user replays a quiz they already finished.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Quiz settings' })).toBeInTheDocument();
  expect(save()).toBeDisabled();   // nothing changed yet
});

test('out-of-range or non-whole values show an inline error and block saving', async () => {
  const user = userEvent.setup();
  mount();
  const q = await questions();
  for (const v of ['4', '51', '']) {
    await setTo(user, q, v);
    expect(q).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Use a whole number from 5 to 50.')).toBeInTheDocument();
    expect(save()).toBeDisabled();
  }
  await setTo(user, q, '25');
  expect(q).not.toHaveAttribute('aria-invalid');

  await setTo(user, repeat(), '101');
  expect(screen.getByText('Use a whole number from 0 to 100.')).toBeInTheDocument();
  expect(save()).toBeDisabled();
  await user.click(save());
  await setTo(user, repeat(), '12.5');
  expect(screen.getByText('Use a whole number from 0 to 100.')).toBeInTheDocument();
  expect(save()).toBeDisabled();
  await setTo(user, repeat(), '0');
  expect(screen.queryByText(/Use a whole number/)).not.toBeInTheDocument();
  expect(save()).toBeEnabled();
  expect(puts()).toHaveLength(0);
});

test('saving sends only the changed rules and shows a success message', async () => {
  const user = userEvent.setup();
  mount();
  await setTo(user, await questions(), '30');
  await setTo(user, repeat(), '40');
  await user.click(save());
  expect(await screen.findByText('Quiz settings saved.')).toBeInTheDocument();
  expect(puts()).toHaveLength(1);
  expect(JSON.parse(puts()[0][1].body)).toEqual({ quizRules: { questionsPerQuiz: 30, quizRepeatRewardPercent: 40 } });
  expect(screen.getByRole('spinbutton', { name: 'Questions per quiz' })).toHaveValue(30);
  expect(repeat()).toHaveValue(40);
  expect(save()).toBeDisabled();   // saved values are the new baseline
});

test('a failed save shows the error and keeps the edited values', async () => {
  const user = userEvent.setup();
  putReply = () => json(400, { error: { code: 'VALIDATION_ERROR', message: 'questionsPerQuiz must be at most 50' } });
  mount();
  await setTo(user, await questions(), '30');
  await user.click(save());
  expect(await screen.findByText('questionsPerQuiz must be at most 50')).toBeInTheDocument();
  expect(screen.queryByText('Quiz settings saved.')).not.toBeInTheDocument();
  expect(screen.getByRole('spinbutton', { name: 'Questions per quiz' })).toHaveValue(30);
});

test('a Full Admin loads from /admin/sparks/config, never /admin/questions/config', async () => {
  mount();
  await questions();
  expect(gets(/\/admin\/sparks\/config$/)).toHaveLength(1);
  expect(gets(/\/admin\/questions\/config$/)).toHaveLength(0);
  expect(screen.queryByText(/Read only/)).not.toBeInTheDocument();
});

test('a Content Editor sees the values from /admin/questions/config read only: inputs disabled, no Save', async () => {
  role = 'content_editor';
  mount();
  const q = await questions();
  expect(q).toHaveValue(25);
  expect(q).toBeDisabled();
  expect(repeat()).toHaveValue(40);
  expect(repeat()).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  expect(screen.getByText(/Read only: only a Full Admin can change/)).toBeInTheDocument();
  expect(screen.queryByText(/Only a Full Admin can view/)).not.toBeInTheDocument();
  expect(gets(/\/admin\/questions\/config$/)).toHaveLength(1);
  expect(gets(/\/admin\/sparks\/config$/)).toHaveLength(0);
  expect(puts()).toHaveLength(0);
});

test('a load failure shows a clear error and no form (Content Editor)', async () => {
  role = 'content_editor';
  qConfigReply = () => json(500, { error: { code: 'ERROR', message: 'Database unavailable' } });
  mount();
  expect(await screen.findByText('Could not load the quiz settings.')).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('Database unavailable');
  expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
});

test('a load failure shows a clear error and no form (Full Admin)', async () => {
  getReply = () => json(500, { error: { code: 'ERROR', message: 'Database unavailable' } });
  mount();
  expect(await screen.findByText('Could not load the quiz settings.')).toBeInTheDocument();
  expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
});

test('an older backend without quizRules in /admin/questions/config is reported, not shown as empty fields', async () => {
  role = 'content_editor';
  qConfigReply = () => json(200, { limits: { questionMax: 120, optionMax: 75, explanationMax: 500 } });
  mount();
  expect(await screen.findByText('Could not load the quiz settings.')).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('The server did not send the quiz settings.');
  await waitFor(() => expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument());
});
