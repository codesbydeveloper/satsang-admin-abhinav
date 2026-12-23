import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import App from '../App';
import { AuthProvider } from '../auth';

// M3 Learn tab part 1: Sanatan PDFs page (backend /admin/learn/sanatan-pdfs).

const json = (status, body) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
const fail = (status, code, message, details) => json(status, { error: { code, message, details } });
const MB = 1024 * 1024;
const LIMITS = { maxBytes: 25 * MB, maxMb: 25, extensions: ['pdf'], coverMaxMb: 5, coverExtensions: ['png', 'jpg'], titleMax: 150, descriptionMax: 500 };
const pdf = (o) => ({ id: 1, title: { en: 'Bhagavad Gita', gu: 'ભગવદ્ ગીતા' }, description: { en: 'The song of God', gu: null },
  cover: { url: 'http://localhost:3000/media/learn/covers/c.png', version: 'c1', width: 600, height: 800 }, url: 'http://localhost:3000/media/learn/pdfs/a.pdf',
  version: 'v1', mimeType: 'application/pdf', size: 1843200, pageCount: 48, published: true, sortOrder: 1, ...o });

const NO_GU = { url: null, version: null, mimeType: null, size: null, pageCount: null };
const GU = (name = 'a-gu', o = {}) => ({ url: `http://localhost:3000/media/learn/pdfs/${name}.pdf`, version: 'g1', mimeType: 'application/pdf', size: 2011400, pageCount: 52, ...o });
const enOf = (p) => ({ url: p.url, version: p.version, mimeType: p.mimeType, size: p.size, pageCount: p.pageCount });
const withGu = (p, gu = GU()) => ({ ...p, files: { en: enOf(p), gu } });

let role; let list; let override;   // override(url, method) may answer a request instead of the mock server
let xhrs; let xhrHandler;
class FakeXHR {
  constructor() { this.upload = {}; xhrs.push(this); }
  open(method, url) { this.method = method; this.url = url; }
  setRequestHeader() {}
  send(form) { this.form = form; queueMicrotask(() => xhrHandler(this)); }
  abort() { this.onabort?.(); }
  progress(loaded) { this.upload.onprogress?.({ lengthComputable: true, loaded, total: 100 }); }
  reply(status, body) { this.status = status; this.responseText = JSON.stringify(body); this.onload?.(); }
}
const calls = (re, method) => global.fetch.mock.calls.filter(([u, o]) => re.test(u) && (o?.method || 'GET') === method);
const bodyOf = (re, method) => JSON.parse(calls(re, method).at(-1)[1].body);
const update = (id, o) => { list = list.map((p) => (p.id === id ? { ...p, ...o } : p)); return { pdf: list.find((p) => p.id === id) }; };

beforeEach(() => {
  role = 'content_editor'; override = null; xhrs = [];
  list = [pdf(), pdf({ id: 2, title: { en: 'Ramayana', gu: null }, description: { en: null, gu: null }, cover: null, url: 'http://localhost:3000/media/learn/pdfs/b.pdf', size: 3355443, pageCount: 1, published: false, sortOrder: 2 })];
  xhrHandler = (x) => {
    x.progress(100);
    if (x.method === 'POST') { const p = pdf({ id: 9, title: { en: x.form.get('titleEn'), gu: null }, cover: null, published: false }); list = [...list, p]; x.reply(201, { pdf: p }); return; }
    const id = Number(/pdfs\/(\d+)\//.exec(x.url)[1]);
    if (x.url.endsWith('/gujarati-file')) { const p = list.find((q) => q.id === id); x.reply(200, update(id, { files: { en: enOf(p), gu: GU(`${id}-gu`) } })); return; }
    x.reply(200, update(id, x.url.endsWith('/file') ? { size: 5 * MB, pageCount: 60 } : { cover: pdf().cover }));
  };
  global.XMLHttpRequest = FakeXHR;
  URL.createObjectURL = vi.fn(() => 'blob:cover'); URL.revokeObjectURL = vi.fn();
  sessionStorage.setItem('ssa_admin_token', 'tok');
  global.fetch = vi.fn((url, opts = {}) => {
    const m = opts.method || 'GET';
    const special = override?.(url, m);
    if (special) return special;
    if (url.endsWith('/admin/auth/me')) return json(200, { admin: { id: 1, email: 'e@x.org', name: 'Editor', role } });
    if (url.includes('/admin/deletion-requests')) return json(200, { counts: { pending: 0 }, rows: [], total: 0 });
    if (url.endsWith('/admin/learn/sanatan-pdfs')) return json(200, { pdfs: list, limits: LIMITS });
    if (url.endsWith('/sanatan-pdfs/order')) { const { ids } = JSON.parse(opts.body); list = ids.map((id) => list.find((p) => p.id === id)); return json(200, { ids }); }
    const [, id, what] = /\/sanatan-pdfs\/(\d+)(?:\/([\w-]+))?$/.exec(url) || [];
    if (what === 'publish' || what === 'unpublish') return json(200, update(Number(id), { published: what === 'publish' }));
    if (what === 'gujarati-file' && m === 'DELETE') { const p = list.find((q) => q.id === Number(id)); return json(200, update(p.id, { files: { en: enOf(p), gu: NO_GU } })); }
    if (what === 'cover' && m === 'DELETE') return json(200, update(Number(id), { cover: null }));
    if (id && m === 'PATCH') { const b = JSON.parse(opts.body); const p = list.find((x) => x.id === Number(id)); return json(200, update(p.id, { title: { ...p.title, ...(b.titleEn ? { en: b.titleEn } : {}) } })); }
    if (id && m === 'DELETE') { list = list.filter((p) => p.id !== Number(id)); return json(200, { deleted: true, id: Number(id) }); }
    return fail(404, 'NOT_FOUND', 'unmocked');
  });
});
afterEach(() => { vi.clearAllMocks(); sessionStorage.clear(); });

const file = (name, type, size = 2048) => { const f = new File(['x'], name, { type }); Object.defineProperty(f, 'size', { value: size }); return f; };
const PDF = (name = 'gita.pdf', size) => file(name, 'application/pdf', size);
const mount = () => render(<MemoryRouter initialEntries={['/sanatan-pdfs']}><AuthProvider><App /></AuthProvider></MemoryRouter>);
const rows = () => within(screen.getByRole('table', { name: 'Sanatan PDFs' })).getAllByRole('row').slice(1);
// fireEvent: the picker's accept list would otherwise hide a wrong file from the check under test.
const pick = (label, f) => fireEvent.change(screen.getByLabelText(label), { target: { files: [f] } });
const openAdd = async (user) => { mount(); await screen.findByText('Bhagavad Gita'); await user.click(screen.getByRole('button', { name: 'Add PDF' })); return screen.getByRole('dialog', { name: 'Add PDF' }); };
const openEdit = async (user, name) => { mount(); await user.click(await screen.findByRole('button', { name: `Edit ${name}` })); return screen.getByRole('dialog', { name: 'Edit PDF' }); };

test.each(['content_editor', 'full_admin'])('list for %s: sidebar item, cover, titles, size, pages, published, preview link', async (r) => {
  role = r;
  mount();
  await screen.findByText('Bhagavad Gita');
  expect(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Sanatan PDFs' })).toHaveAttribute('href', '/sanatan-pdfs');
  const [a, b] = rows();
  expect(within(a).getByText('ભગવદ્ ગીતા')).toBeInTheDocument();
  expect(within(a).getByRole('img', { name: 'Cover of Bhagavad Gita' })).toHaveAttribute('src', list[0].cover.url);
  expect(within(a).getByText('1.8 MB')).toBeInTheDocument();
  expect(within(a).getByText('48')).toBeInTheDocument();
  expect(within(a).getByRole('switch')).toBeChecked();
  expect(within(b).getByRole('switch')).not.toBeChecked();
  expect(within(b).queryByRole('img')).toBeNull();
  const link = within(a).getByRole('link', { name: /Preview Bhagavad Gita/ });
  expect(link).toHaveAttribute('href', list[0].url);
  expect(link).toHaveAttribute('target', '_blank');
  for (const row of [a, b]) { expect(within(row).getByRole('button', { name: /^Edit/ })).toBeEnabled(); expect(within(row).getByRole('button', { name: /^Delete/ })).toBeEnabled(); }
});

test('empty state', async () => {
  list = [];
  mount();
  expect(await screen.findByText(/No PDFs yet/)).toBeInTheDocument();
});

test('a list that cannot be loaded shows the server error, not the empty state', async () => {
  override = (url) => (url.endsWith('/sanatan-pdfs') ? fail(500, 'INTERNAL', 'Something went wrong') : null);
  mount();
  expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
  expect(screen.queryByText(/No PDFs yet/)).toBeNull();
});

test('validation: missing title and file, too long texts, wrong type, too big; nothing is sent', async () => {
  const user = userEvent.setup();
  const box = await openAdd(user);
  expect(within(box).getByText(/New PDFs start unpublished/)).toBeInTheDocument();
  await user.click(within(box).getByRole('button', { name: 'Add PDF' }));
  expect(within(box).getByText('English title is required.')).toBeInTheDocument();
  expect(within(box).getByText('Choose a PDF file.')).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText('Title (English)'), { target: { value: 'a'.repeat(151) } });
  expect(within(box).getByText('151 / 150')).toBeInTheDocument();
  expect(within(box).getByText('Too long: at most 150 characters.')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Title (English)'), { target: { value: 'a'.repeat(150) } });
  expect(within(box).queryByText(/Too long/)).toBeNull();
  fireEvent.change(screen.getByLabelText('Description (Gujarati)'), { target: { value: 'ગ'.repeat(501) } });
  expect(within(box).getByText('501 / 500')).toBeInTheDocument();
  expect(within(box).getByText('Too long: at most 500 characters.')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Description (Gujarati)'), { target: { value: '' } });

  pick('PDF file (English)', file('notes.docx', 'application/msword'));
  expect(within(box).getByText('Only PDF files can be uploaded.')).toBeInTheDocument();
  pick('PDF file (English)', PDF('big.pdf', 26 * MB));
  expect(within(box).getByText('This file is 26.0 MB: the limit is 25 MB.')).toBeInTheDocument();
  pick('PDF file (English)', PDF('ok.pdf', 25 * MB));
  expect(within(box).queryByRole('alert')).toBeNull();

  pick('Cover image', file('c.gif', 'image/gif'));
  expect(within(box).getByText('Only PNG or JPEG pictures can be uploaded.')).toBeInTheDocument();
  pick('Cover image', file('c.png', 'image/png', 6 * MB));
  expect(within(box).getByText('This file is 6.0 MB: the limit is 5 MB.')).toBeInTheDocument();
  expect(within(box).getByRole('button', { name: 'Add PDF' })).toBeDisabled();
  await user.click(within(box).getByRole('button', { name: 'Remove cover' }));
  expect(within(box).getByRole('button', { name: 'Add PDF' })).toBeEnabled();
  expect(xhrs).toHaveLength(0);
});

test('add: sends the texts, PDF and cover in one upload, shows progress, then the list has it unpublished', async () => {
  const user = userEvent.setup();
  const box = await openAdd(user);
  await user.type(screen.getByLabelText('Title (English)'), ' Upanishads ');
  pick('PDF file (English)', PDF('up.pdf'));
  pick('Cover image', file('c.jpg', 'image/jpeg'));
  expect(await within(box).findByRole('img', { name: 'Cover preview' })).toHaveAttribute('src', 'blob:cover');
  const finish = xhrHandler;
  xhrHandler = (x) => x.progress(40);
  await user.click(within(box).getByRole('button', { name: 'Add PDF' }));
  expect(await within(box).findByText('Uploading the PDF… 40%')).toBeInTheDocument();
  expect(within(box).getByRole('progressbar')).toHaveAttribute('value', '40');
  finish(xhrs[0]);
  expect(await screen.findByText(/PDF added. It is unpublished/)).toBeInTheDocument();
  expect(xhrs[0].method).toBe('POST');
  expect(xhrs[0].url).toMatch(/\/admin\/learn\/sanatan-pdfs$/);
  expect(xhrs[0].form.get('titleEn')).toBe('Upanishads');
  expect(xhrs[0].form.has('titleGu')).toBe(false);
  expect(xhrs[0].form.has('published')).toBe(false);
  expect(xhrs[0].form.get('file').name).toBe('up.pdf');
  expect(xhrs[0].form.get('cover').name).toBe('c.jpg');
  expect(await screen.findByRole('switch', { name: 'Upanishads published' })).not.toBeChecked();
  expect(screen.queryByRole('dialog')).toBeNull();
});

test.each([
  [400, 'FILE_TYPE_NOT_ALLOWED', 'Only PDF files can be uploaded'],
  [413, 'FILE_TOO_LARGE', 'The PDF is larger than 25 MB'],
  [400, 'PDF_PASSWORD_PROTECTED', 'This PDF needs a password to open: upload it without a password'],
  [409, 'PDF_DUPLICATE', 'This file is already uploaded as "Bhagavad Gita" (PDF 1)'],
])('add: server error %s %s is shown and the form stays', async (status, code, message) => {
  const user = userEvent.setup();
  const box = await openAdd(user);
  await user.type(screen.getByLabelText('Title (English)'), 'Gita');
  pick('PDF file (English)', PDF());
  xhrHandler = (x) => x.reply(status, { error: { code, message } });
  await user.click(within(box).getByRole('button', { name: 'Add PDF' }));
  expect(await within(box).findByRole('alert')).toHaveTextContent(message);
  expect(screen.getByLabelText('Title (English)')).toHaveValue('Gita');
  expect(within(box).queryByRole('progressbar')).toBeNull();
  expect(within(box).getByRole('button', { name: 'Add PDF' })).toBeEnabled();
});

test('add: Cancel upload stops the upload and keeps the form', async () => {
  const user = userEvent.setup();
  const box = await openAdd(user);
  await user.type(screen.getByLabelText('Title (English)'), 'Gita');
  pick('PDF file (English)', PDF());
  xhrHandler = (x) => x.progress(10);
  await user.click(within(box).getByRole('button', { name: 'Add PDF' }));
  await user.click(await within(box).findByRole('button', { name: 'Cancel upload' }));
  expect(await within(box).findByRole('alert')).toHaveTextContent('Upload cancelled.');
  expect(within(box).getByRole('button', { name: 'Add PDF' })).toBeEnabled();
});

test('edit: sends only the changed texts, an emptied one as null', async () => {
  const user = userEvent.setup();
  const box = await openEdit(user, 'Bhagavad Gita');
  expect(within(box).getByText(/Current file: 1.8 MB · 48 pages/)).toBeInTheDocument();
  expect(within(box).getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await user.clear(screen.getByLabelText('Title (English)'));
  await user.type(screen.getByLabelText('Title (English)'), 'Shrimad Gita');
  await user.clear(screen.getByLabelText('Description (English)'));
  await user.click(within(box).getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('PDF saved')).toBeInTheDocument();
  expect(bodyOf(/sanatan-pdfs\/1$/, 'PATCH')).toEqual({ titleEn: 'Shrimad Gita', descriptionEn: null });
  expect(xhrs).toHaveLength(0);
  expect(await screen.findByText('Shrimad Gita')).toBeInTheDocument();
});

test('edit: replace the PDF only', async () => {
  const user = userEvent.setup();
  const box = await openEdit(user, 'Bhagavad Gita');
  expect(within(box).getByText('Replace PDF')).toBeInTheDocument();
  pick('PDF file (English)', PDF('new.pdf'));
  await user.click(within(box).getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('PDF saved')).toBeInTheDocument();
  expect(xhrs.map((x) => [x.method, x.url.replace(/.*\/admin/, '')])).toEqual([['PUT', '/learn/sanatan-pdfs/1/file']]);
  expect(xhrs[0].form.get('file').name).toBe('new.pdf');
  expect(calls(/sanatan-pdfs\/1$/, 'PATCH')).toHaveLength(0);
  expect(await screen.findByText('5.0 MB')).toBeInTheDocument();
});

test('edit: change the cover, and remove it', async () => {
  const user = userEvent.setup();
  let box = await openEdit(user, 'Bhagavad Gita');
  pick('Cover image', file('n.png', 'image/png'));
  await user.click(within(box).getByRole('button', { name: 'Save changes' }));
  await screen.findByText('PDF saved');
  expect([xhrs[0].method, xhrs[0].url.split('/').pop()]).toEqual(['PUT', 'cover']);

  await user.click(screen.getByRole('button', { name: 'Edit Bhagavad Gita' }));
  box = screen.getByRole('dialog', { name: 'Edit PDF' });
  await user.click(within(box).getByRole('button', { name: 'Remove cover' }));
  expect(within(box).getByText('The cover is removed when you save.')).toBeInTheDocument();
  await user.click(within(box).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(calls(/pdfs\/1\/cover$/, 'DELETE')).toHaveLength(1));
  await waitFor(() => expect(screen.queryByRole('img', { name: 'Cover of Bhagavad Gita' })).toBeNull());
});

test('edit: when a later part fails, the message names what was saved and a retry does not send it again', async () => {
  const user = userEvent.setup();
  const box = await openEdit(user, 'Bhagavad Gita');
  pick('PDF file (English)', PDF('new.pdf'));
  await user.type(screen.getByLabelText('Title (English)'), '!');
  override = (url, m) => (m === 'PATCH' ? fail(400, 'VALIDATION_ERROR', 'Some fields are invalid', [{ field: 'titleEn', message: 'Not allowed' }]) : null);
  await user.click(within(box).getByRole('button', { name: 'Save changes' }));
  expect(await within(box).findByRole('alert')).toHaveTextContent('Title (English): Not allowed (Already saved: the new PDF file.)');
  override = null;
  await user.click(within(box).getByRole('button', { name: 'Save changes' }));
  await screen.findByText('PDF saved');
  expect(xhrs).toHaveLength(1);
});

test('publish toggle: both ways, and a server error leaves it as it was', async () => {
  const user = userEvent.setup();
  mount();
  const sw = await screen.findByRole('switch', { name: 'Ramayana published' });
  await user.click(sw);
  await waitFor(() => expect(sw).toBeChecked());
  expect(calls(/pdfs\/2\/publish$/, 'POST')).toHaveLength(1);
  await user.click(sw);
  await waitFor(() => expect(sw).not.toBeChecked());
  expect(calls(/pdfs\/2\/unpublish$/, 'POST')).toHaveLength(1);
  override = (url) => (url.endsWith('/publish') ? fail(404, 'PDF_NOT_FOUND', 'PDF not found') : null);
  await user.click(sw);
  expect(await screen.findByText('PDF not found')).toBeInTheDocument();
  expect(sw).not.toBeChecked();
});

test('reorder: saves every id at once; an error puts the old order back', async () => {
  const user = userEvent.setup();
  mount();
  expect(await screen.findByRole('button', { name: 'Move Bhagavad Gita up' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Move Ramayana down' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Move Ramayana up' }));
  expect(await screen.findByText('Order saved')).toBeInTheDocument();
  expect(bodyOf(/pdfs\/order$/, 'PUT')).toEqual({ ids: [2, 1] });
  expect(within(rows()[0]).getByText('Ramayana')).toBeInTheDocument();
  override = (url) => (url.endsWith('/order') ? fail(400, 'ORDER_INVALID', 'Send every PDF exactly once') : null);
  await user.click(screen.getByRole('button', { name: 'Move Ramayana down' }));
  expect(await screen.findByText(/The list has changed in the meantime/)).toBeInTheDocument();
  expect(within(rows()[0]).getByText('Ramayana')).toBeInTheDocument();
});

test('delete asks first; Cancel deletes nothing, confirm deletes, a server error is shown', async () => {
  const user = userEvent.setup();
  mount();
  await user.click(await screen.findByRole('button', { name: 'Delete Ramayana' }));
  await user.click(within(screen.getByRole('dialog', { name: 'Delete this PDF?' })).getByRole('button', { name: 'Cancel' }));
  expect(calls(/pdfs\/2$/, 'DELETE')).toHaveLength(0);

  await user.click(screen.getByRole('button', { name: 'Delete Ramayana' }));
  const box = screen.getByRole('dialog', { name: 'Delete this PDF?' });
  override = (url, m) => (m === 'DELETE' ? fail(500, 'INTERNAL', 'Something went wrong') : null);
  await user.click(within(box).getByRole('button', { name: 'Delete PDF' }));
  expect(await within(box).findByRole('alert')).toHaveTextContent('Something went wrong');
  override = null;
  await user.click(within(box).getByRole('button', { name: 'Delete PDF' }));
  expect(await screen.findByText('PDF deleted')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText('Ramayana')).toBeNull());
  expect(calls(/pdfs\/2$/, 'DELETE')).toHaveLength(2);
});

// ---------- optional Gujarati PDF file ----------

const xhrPaths = () => xhrs.map((x) => [x.method, x.url.replace(/.*\/admin/, '')]);

test('list: GU badge, page counts for both files and two previews', async () => {
  list = [withGu(list[0]), list[1]];
  mount();
  await screen.findByText('Bhagavad Gita');
  const [a, b] = rows();
  expect(within(a).getByText('GU')).toBeInTheDocument();
  expect(within(a).getByText('EN 48 · GU 52')).toBeInTheDocument();
  expect(within(a).getByText('GU 1.9 MB')).toBeInTheDocument();
  expect(within(b).queryByText('GU')).toBeNull();
  expect(within(b).getByText('1')).toBeInTheDocument();
  const en = within(a).getByRole('link', { name: 'Preview Bhagavad Gita, English file (opens in a new tab)' });
  const gu = within(a).getByRole('link', { name: 'Preview Bhagavad Gita, Gujarati file (opens in a new tab)' });
  expect(en).toHaveAttribute('href', 'http://localhost:3000/media/learn/pdfs/a.pdf');
  expect(gu).toHaveAttribute('href', 'http://localhost:3000/media/learn/pdfs/a-gu.pdf');
  expect(gu).toHaveAttribute('target', '_blank');
  expect(within(b).getAllByRole('link', { name: /^Preview/ })).toHaveLength(1);
});

test('add with a Gujarati file: creates the entry, then uploads the Gujarati file to it', async () => {
  const user = userEvent.setup();
  const box = await openAdd(user);
  await user.type(screen.getByLabelText('Title (English)'), 'Upanishads');
  pick('PDF file (English)', PDF('up.pdf'));
  pick('PDF file (Gujarati)', PDF('up-gu.pdf'));
  expect(within(box).getByText(/up-gu.pdf/)).toBeInTheDocument();
  await user.click(within(box).getByRole('button', { name: 'Add PDF' }));
  expect(await screen.findByText(/PDF added with its Gujarati file/)).toBeInTheDocument();
  expect(xhrPaths()).toEqual([['POST', '/learn/sanatan-pdfs'], ['PUT', '/learn/sanatan-pdfs/9/gujarati-file']]);
  expect(xhrs[0].form.has('gujaratiFile')).toBe(false);
  expect(xhrs[1].form.get('file').name).toBe('up-gu.pdf');
  expect(screen.queryByRole('dialog')).toBeNull();
  const row = (await screen.findByText('Upanishads')).closest('tr');
  await waitFor(() => expect(within(row).getByText('GU')).toBeInTheDocument());
});

test('add: a Gujarati file with a wrong type or too big is refused before sending', async () => {
  const user = userEvent.setup();
  const box = await openAdd(user);
  await user.type(screen.getByLabelText('Title (English)'), 'Gita');
  pick('PDF file (English)', PDF());
  pick('PDF file (Gujarati)', file('gu.docx', 'application/msword'));
  expect(within(box).getByText('Only PDF files can be uploaded.')).toBeInTheDocument();
  pick('PDF file (Gujarati)', PDF('gu.pdf', 26 * MB));
  expect(within(box).getByText('This file is 26.0 MB: the limit is 25 MB.')).toBeInTheDocument();
  await user.click(within(box).getByRole('button', { name: 'Add PDF' }));
  expect(xhrs).toHaveLength(0);
  await user.click(within(box).getByRole('button', { name: 'Do not add a Gujarati PDF' }));
  expect(within(box).queryByRole('alert')).toBeNull();
});

test('add: the Gujarati upload fails after create → entry kept, clear message, retry from the Edit form sends only the Gujarati file', async () => {
  const user = userEvent.setup();
  const box = await openAdd(user);
  await user.type(screen.getByLabelText('Title (English)'), 'Upanishads');
  pick('PDF file (English)', PDF('up.pdf'));
  pick('PDF file (Gujarati)', PDF('up-gu.pdf'));
  const ok = xhrHandler;
  xhrHandler = (x) => (x.url.endsWith('/gujarati-file') ? x.reply(400, { error: { code: 'PDF_INVALID', message: 'This file is not a readable PDF' } }) : ok(x));
  await user.click(within(box).getByRole('button', { name: 'Add PDF' }));
  const alert = await within(box).findByRole('alert');
  expect(alert).toHaveTextContent('The PDF was added, but the Gujarati file was not saved: This file is not a readable PDF');
  expect(alert).toHaveTextContent('Try again with “Save changes”, or later from Edit.');
  // the entry is in the list and the drawer is now its Edit form, the Gujarati file still chosen
  expect(await screen.findByRole('switch', { name: 'Upanishads published' })).toBeInTheDocument();
  expect(screen.getByRole('dialog', { name: 'Edit PDF' })).toBeInTheDocument();
  expect(within(box).getByText(/up-gu.pdf/)).toBeInTheDocument();
  xhrHandler = ok;
  await user.click(within(box).getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('PDF saved')).toBeInTheDocument();
  expect(xhrPaths()).toEqual([['POST', '/learn/sanatan-pdfs'], ['PUT', '/learn/sanatan-pdfs/9/gujarati-file'], ['PUT', '/learn/sanatan-pdfs/9/gujarati-file']]);
  expect(calls(/sanatan-pdfs\/9$/, 'PATCH')).toHaveLength(0);
});

test('edit: upload a Gujarati file to an entry without one', async () => {
  const user = userEvent.setup();
  const box = await openEdit(user, 'Ramayana');
  expect(within(box).getByText(/No Gujarati file/)).toBeInTheDocument();
  expect(within(box).queryByRole('button', { name: 'Remove Gujarati PDF' })).toBeNull();
  expect(within(box).getByText('Upload Gujarati PDF')).toBeInTheDocument();
  pick('PDF file (Gujarati)', PDF('ram-gu.pdf'));
  await user.click(within(box).getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('PDF saved')).toBeInTheDocument();
  expect(xhrPaths()).toEqual([['PUT', '/learn/sanatan-pdfs/2/gujarati-file']]);
});

test('edit: replace the Gujarati file (the English file is not sent)', async () => {
  list = [withGu(list[0]), list[1]];
  const user = userEvent.setup();
  const box = await openEdit(user, 'Bhagavad Gita');
  expect(within(box).getByText(/Current Gujarati file: 1.9 MB · 52 pages/)).toBeInTheDocument();
  expect(within(box).getByRole('link', { name: /Gujarati file/ })).toHaveAttribute('href', 'http://localhost:3000/media/learn/pdfs/a-gu.pdf');
  expect(within(box).getByText('Replace Gujarati PDF')).toBeInTheDocument();
  pick('PDF file (Gujarati)', PDF('gita-gu-2.pdf'));
  expect(within(box).getByText(/It replaces the current Gujarati file when you save/)).toBeInTheDocument();
  await user.click(within(box).getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('PDF saved')).toBeInTheDocument();
  expect(xhrPaths()).toEqual([['PUT', '/learn/sanatan-pdfs/1/gujarati-file']]);
  expect(xhrs[0].form.get('file').name).toBe('gita-gu-2.pdf');
});

test('edit: remove the Gujarati file (with undo before saving)', async () => {
  list = [withGu(list[0]), list[1]];
  const user = userEvent.setup();
  const box = await openEdit(user, 'Bhagavad Gita');
  await user.click(within(box).getByRole('button', { name: 'Remove Gujarati PDF' }));
  expect(within(box).getByText(/The Gujarati file is removed when you save/)).toBeInTheDocument();
  await user.click(within(box).getByRole('button', { name: 'Keep the Gujarati PDF' }));
  expect(within(box).getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await user.click(within(box).getByRole('button', { name: 'Remove Gujarati PDF' }));
  await user.click(within(box).getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('PDF saved')).toBeInTheDocument();
  expect(calls(/pdfs\/1\/gujarati-file$/, 'DELETE')).toHaveLength(1);
  expect(xhrs).toHaveLength(0);
  await waitFor(() => expect(within(rows()[0]).queryByText('GU')).toBeNull());
  expect(within(rows()[0]).getByText('48')).toBeInTheDocument();
});

test('edit: removing a Gujarati file that is already gone shows GUJARATI_FILE_NOT_FOUND clearly', async () => {
  list = [withGu(list[0]), list[1]];
  const user = userEvent.setup();
  const box = await openEdit(user, 'Bhagavad Gita');
  override = (url, m) => (m === 'DELETE' && url.endsWith('/gujarati-file') ? fail(404, 'GUJARATI_FILE_NOT_FOUND', 'No Gujarati file') : null);
  await user.click(within(box).getByRole('button', { name: 'Remove Gujarati PDF' }));
  await user.click(within(box).getByRole('button', { name: 'Save changes' }));
  expect(await within(box).findByRole('alert')).toHaveTextContent('This PDF has no Gujarati file (it may have been removed in the meantime). Refresh the list.');
});

test('edit: a duplicate Gujarati file shows the server message (PDF_DUPLICATE) and the English replacement already saved', async () => {
  list = [withGu(list[0]), list[1]];
  const user = userEvent.setup();
  const box = await openEdit(user, 'Ramayana');
  pick('PDF file (English)', PDF('ram-new.pdf'));
  pick('PDF file (Gujarati)', PDF('gita.pdf'));
  const ok = xhrHandler;
  xhrHandler = (x) => (x.url.endsWith('/gujarati-file') ? x.reply(409, { error: { code: 'PDF_DUPLICATE', message: 'This file is already uploaded as "Bhagavad Gita" (PDF 1)' } }) : ok(x));
  await user.click(within(box).getByRole('button', { name: 'Save changes' }));
  expect(await within(box).findByRole('alert')).toHaveTextContent('This file is already uploaded as "Bhagavad Gita" (PDF 1) (Already saved: the new PDF file.)');
  expect(xhrPaths()).toEqual([['PUT', '/learn/sanatan-pdfs/2/file'], ['PUT', '/learn/sanatan-pdfs/2/gujarati-file']]);
});
