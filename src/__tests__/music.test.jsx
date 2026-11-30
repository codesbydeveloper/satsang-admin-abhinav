import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import App from '../App';
import { AuthProvider } from '../auth';
import { fileError, fmtDuration, fmtSize, sameSlots, slotsOf, uploadErrorMessage } from '../music';

// M2 chunk 2.4C: Music page (backend 2.4A /admin/music).

const json = (status, body) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
const LIMITS = { maxBytes: 10485760, maxMb: 10, extensions: ['mp3', 'ogg', 'm4a'], featuredSlots: 3 };
const track = (o) => ({ id: 1, slot: null, title: { en: 'Morning Bhajan', gu: 'સવારનું ભજન' }, url: 'http://localhost:3000/media/music/a.mp3',
  version: 'abcd', mimeType: 'audio/mpeg', duration: 183.4, size: 3355443, active: true, sha256: 'abcd', createdBy: 1, createdAt: '2026-11-26T10:00:00.000Z', ...o });
const JINGLE = { url: 'http://localhost:3000/media/jingle/j.mp3', version: 'j1', mimeType: 'audio/mpeg', duration: 4.2, size: 81920, updatedBy: 1, updatedAt: '2026-11-26T10:00:00.000Z' };

let role; let state; let featuredReply;
const calls = (re, method = 'GET') => global.fetch.mock.calls.filter(([u, o]) => re.test(u) && (o?.method || 'GET') === method);
const bodyOf = (re, method) => JSON.parse(calls(re, method).at(-1)[1].body);

// XMLHttpRequest stand-in for uploads. xhrHandler(x) decides what happens; x.reply(status, body) answers.
let xhrs; let xhrHandler;
class FakeXHR {
  constructor() { this.headers = {}; this.upload = {}; xhrs.push(this); }
  open(method, url) { this.method = method; this.url = url; }
  setRequestHeader(k, v) { this.headers[k] = v; }
  send(form) { this.form = form; queueMicrotask(() => xhrHandler(this)); }
  abort() { this.onabort?.(); }
  progress(loaded, total) { this.upload.onprogress?.({ lengthComputable: true, loaded, total }); }
  reply(status, body) { this.status = status; this.responseText = typeof body === 'string' ? body : JSON.stringify(body); this.onload?.(); }
}

beforeEach(() => {
  role = 'content_editor';
  state = { tracks: [track({ id: 4, slot: 1 }), track({ id: 7, title: { en: 'Evening Aarti', gu: null }, url: 'http://localhost:3000/media/music/b.mp3' }),
    track({ id: 9, title: { en: 'Old Kirtan', gu: null }, active: false })], jingle: null, onboarding: null, congrats: null };
  featuredReply = null;
  xhrs = [];
  xhrHandler = (x) => { x.progress(100, 100); x.reply(201, { track: track({ id: 12 }) }); };
  global.XMLHttpRequest = FakeXHR;
  sessionStorage.setItem('ssa_admin_token', 'tok');
  global.fetch = vi.fn((url, opts = {}) => {
    const m = opts.method || 'GET';
    const body = opts.body ? JSON.parse(opts.body) : null;
    if (url.endsWith('/admin/auth/me')) return json(200, { admin: { id: 1, email: 'e@x.org', name: 'Editor', role } });
    if (url.includes('/admin/dashboard')) return json(503, { error: { code: 'UNAVAILABLE', message: 'not needed here' } });
    if (url.includes('/admin/deletion-requests')) return json(200, { counts: { pending: 0 }, rows: [], total: 0 });
    if (url.endsWith('/admin/music/featured') && m === 'PUT') {
      if (featuredReply) return featuredReply;
      state.tracks = state.tracks.map((t) => ({ ...t, slot: body.slots.includes(t.id) ? body.slots.indexOf(t.id) + 1 : null }));
      return json(200, { slots: body.slots, tracks: state.tracks.filter((t) => t.slot) });
    }
    const sound = /\/admin\/music\/(jingle|onboarding|congrats)$/.exec(url)?.[1];
    if (sound && m === 'DELETE') {
      if (!state[sound]) return json(404, { error: { code: `${sound.toUpperCase()}_NOT_FOUND`, message: `No ${sound} sound uploaded` } });
      state[sound] = null; return json(200, { deleted: true });
    }
    if (/\/admin\/music\/\d+$/.test(url) && m === 'PATCH') {
      const id = Number(url.split('/').pop());
      state.tracks = state.tracks.map((t) => (t.id === id ? { ...t, ...('active' in body ? { active: body.active } : {}),
        title: { en: body.titleEn ?? t.title.en, gu: 'titleGu' in body ? body.titleGu : t.title.gu } } : t));
      return json(200, { track: state.tracks.find((t) => t.id === id) });
    }
    if (/\/admin\/music\/\d+$/.test(url) && m === 'DELETE') {
      const id = Number(url.split('/').pop());
      state.tracks = state.tracks.filter((t) => t.id !== id);
      return json(200, { deleted: true, id });
    }
    if (url.endsWith('/admin/music')) return json(200, { tracks: state.tracks, jingle: state.jingle, onboarding: state.onboarding, congrats: state.congrats, limits: LIMITS });
    return json(404, { error: { code: 'NOT_FOUND', message: 'unmocked' } });
  });
});
afterEach(() => { vi.clearAllMocks(); sessionStorage.clear(); });

const mount = (path = '/music') => render(<MemoryRouter initialEntries={[path]}><AuthProvider><App /></AuthProvider></MemoryRouter>);
const mp3 = (name = 'morning-bhajan.mp3', size = 2048) => {
  const f = new File(['x'], name, { type: 'audio/mpeg' });
  Object.defineProperty(f, 'size', { value: size });
  return f;
};
test('helpers: duration, size, file checks, server error wording, slots', () => {
  expect(fmtDuration(183.4)).toBe('3:03');
  expect(fmtDuration(3725)).toBe('1:02:05');
  expect(fmtDuration(null)).toBe('0:00');
  expect(fmtSize(81920)).toBe('80 KB');
  expect(fmtSize(3355443)).toBe('3.2 MB');

  expect(fileError(null)).toBe('Choose an audio file.');
  expect(fileError(mp3('song.wav'))).toBe('Only MP3, OGG or M4A files can be uploaded.');
  expect(fileError(mp3('a.MP3', 0))).toBe('This file is empty.');
  expect(fileError(mp3('a.m4a', 11 * 1024 * 1024))).toBe('This file is 11.0 MB: the limit is 10 MB.');
  expect(fileError(mp3('a.ogg', 10485760))).toBeNull();

  expect(uploadErrorMessage({ code: 'FILE_TOO_LARGE' })).toMatch(/larger than 10 MB/);
  expect(uploadErrorMessage({ code: 'AUDIO_INVALID' })).toMatch(/not a playable MP3, OGG or M4A file/);
  expect(uploadErrorMessage({ code: 'TRACK_DUPLICATE', message: 'This file is already uploaded as "X" (track 4)' })).toMatch(/already uploaded/);

  expect(slotsOf([{ id: 4, slot: 3 }, { id: 7, slot: 1 }, { id: 9, slot: null }])).toEqual([7, null, 4]);
  expect(sameSlots([1, null, 2], [1, null, 2])).toBe(true);
  expect(sameSlots([1, null, 2], [2, null, 1])).toBe(false);
});

test('Content Editor sees Content → Music; list shows titles, duration, size, status, slot and a player', async () => {
  mount();
  const nav = await screen.findByRole('navigation', { name: 'Main' });
  expect(within(nav).getByRole('link', { name: 'Music' })).toHaveAttribute('href', '/music');
  const table = await screen.findByRole('table', { name: 'Music tracks' });
  await within(table).findByText('Evening Aarti');
  const rows = within(table).getAllByRole('row');
  const featured = rows.find((r) => within(r).queryByText('Morning Bhajan'));
  expect(within(featured).getByText('સવારનું ભજન')).toBeInTheDocument();
  expect(within(featured).getByText('3:03')).toBeInTheDocument();
  expect(within(featured).getByText('3.2 MB')).toBeInTheDocument();
  expect(within(featured).getByText('Slot 1')).toBeInTheDocument();
  expect(within(featured).getByLabelText('Play Morning Bhajan')).toHaveAttribute('src', 'http://localhost:3000/media/music/a.mp3');
  // Featured: delete and deactivate are disabled with the reason shown.
  expect(within(featured).getByRole('button', { name: 'Delete Morning Bhajan' })).toBeDisabled();
  expect(within(featured).getByRole('button', { name: 'Deactivate Morning Bhajan' })).toBeDisabled();
  expect(within(featured).getByText(/Featured in slot 1: take it out of the slot/)).toBeInTheDocument();
  const inactive = rows.find((r) => within(r).queryByText('Old Kirtan'));
  expect(within(inactive).getByText('Inactive')).toBeInTheDocument();
  expect(within(inactive).getByRole('button', { name: 'Delete Old Kirtan' })).toBeEnabled();
});

test('featured: dropdowns list active tracks only, one Save sends all 3 slots, and the app playlist updates', async () => {
  const user = userEvent.setup();
  mount();
  const slot2 = await screen.findByLabelText('Slot 2');
  // Slot 2 offers Evening Aarti (active, unused) but not Morning Bhajan (in slot 1) or Old Kirtan (inactive).
  const opts = within(slot2).getAllByRole('option').map((o) => o.textContent);
  expect(opts).toEqual(['Empty', 'Evening Aarti']);
  const list = screen.getByRole('list', { name: 'What the app will play' });
  expect(within(list).getAllByRole('listitem')).toHaveLength(1);
  expect(screen.getByRole('button', { name: /Save featured/ })).toBeDisabled();

  await user.selectOptions(slot2, '7');
  expect(screen.getByText('The app will play (after you save)')).toBeInTheDocument();
  expect(within(screen.getByRole('list', { name: 'What the app will play' })).getAllByRole('listitem')).toHaveLength(2);
  await user.click(screen.getByRole('button', { name: /Save featured/ }));
  await screen.findByText('Featured tracks saved');
  expect(bodyOf(/\/admin\/music\/featured$/, 'PUT')).toEqual({ slots: [4, 7, null] });

  // Empty all slots: the app offers "No Music" only.
  await user.selectOptions(screen.getByLabelText('Slot 1'), '');
  await user.selectOptions(screen.getByLabelText('Slot 2'), '');
  expect(screen.getByText(/No music: the app offers “No Music” only/)).toBeInTheDocument();
});

test('featured: a server error is shown and the choice is kept', async () => {
  const user = userEvent.setup();
  featuredReply = json(409, { error: { code: 'TRACK_INACTIVE', message: '"Evening Aarti" is inactive: activate it before featuring it' } });
  mount();
  await user.selectOptions(await screen.findByLabelText('Slot 3'), '7');
  await user.click(screen.getByRole('button', { name: /Save featured/ }));
  expect(await screen.findByText(/is inactive: activate it before featuring it/)).toBeInTheDocument();
  expect(screen.getByLabelText('Slot 3')).toHaveValue('7');
});

test('upload a track: progress, form fields + token, then the list reloads', async () => {
  const user = userEvent.setup();
  let pending;
  xhrHandler = (x) => { x.progress(40, 100); pending = x; };
  mount();
  await screen.findByRole('table', { name: 'Music tracks' });
  await user.click(screen.getByRole('button', { name: 'Upload track' }));
  const dialog = screen.getByRole('dialog', { name: 'Upload a track' });
  await user.upload(within(dialog).getByLabelText(/^Audio file/), mp3());
  expect(within(dialog).getByLabelText(/^English title/)).toHaveValue('morning bhajan');   // suggested from the file name
  await user.clear(within(dialog).getByLabelText(/^English title/));
  await user.type(within(dialog).getByLabelText(/^English title/), 'Prabhat Bhajan');
  await user.type(within(dialog).getByLabelText(/^Gujarati title/), 'પ્રભાત');
  await user.click(within(dialog).getByRole('button', { name: 'Upload' }));

  expect(await within(dialog).findByText('Uploading… 40%')).toBeInTheDocument();
  expect(within(dialog).getByLabelText('Upload progress')).toHaveAttribute('value', '40');
  const x = xhrs[0];
  expect(x.method).toBe('POST');
  expect(x.url).toMatch(/\/api\/v1\/admin\/music$/);
  expect(x.headers.Authorization).toBe('Bearer tok');
  expect(x.form.get('titleEn')).toBe('Prabhat Bhajan');
  expect(x.form.get('titleGu')).toBe('પ્રભાત');
  expect(x.form.get('file').name).toBe('morning-bhajan.mp3');

  const before = calls(/\/admin\/music$/).length;
  await act(async () => { pending.progress(100, 100); pending.reply(201, { track: track({ id: 12 }) }); });
  await screen.findByText('Track uploaded');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(calls(/\/admin\/music$/).length).toBe(before + 1);
});

test('upload: wrong type and too-large files are refused before sending; server errors are clear', async () => {
  const user = userEvent.setup({ applyAccept: false });
  mount();
  await screen.findByRole('table', { name: 'Music tracks' });
  await user.click(screen.getByRole('button', { name: 'Upload track' }));
  const dialog = screen.getByRole('dialog', { name: 'Upload a track' });
  const input = within(dialog).getByLabelText(/^Audio file/);

  await user.upload(input, mp3('song.wav'));
  expect(within(dialog).getByText('Only MP3, OGG or M4A files can be uploaded.')).toBeInTheDocument();
  await user.upload(input, mp3('long.mp3', 12 * 1024 * 1024));
  expect(within(dialog).getByText('This file is 12.0 MB: the limit is 10 MB.')).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'Upload' })).toBeEnabled();
  await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
  expect(xhrs).toHaveLength(0);

  // The server finds the bytes are not audio.
  xhrHandler = (x) => x.reply(400, { error: { code: 'AUDIO_INVALID', message: 'bad bytes' } });
  await user.upload(input, mp3('fake.mp3'));
  await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
  expect(await within(dialog).findByText(/not a playable MP3, OGG or M4A file/)).toBeInTheDocument();

  // A proxy's own 413 page (not JSON).
  xhrHandler = (x) => x.reply(413, '<html>Request Entity Too Large</html>');
  await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
  expect(await within(dialog).findByText('This file is larger than 10 MB. Choose a smaller file.')).toBeInTheDocument();

  // Duplicate: the server's message names the existing track.
  xhrHandler = (x) => x.reply(409, { error: { code: 'TRACK_DUPLICATE', message: 'This file is already uploaded as "Morning Bhajan" (track 4)' } });
  await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
  expect(await within(dialog).findByText(/already uploaded as "Morning Bhajan"/)).toBeInTheDocument();
});

test('upload can be cancelled while it runs', async () => {
  const user = userEvent.setup();
  xhrHandler = (x) => x.progress(10, 100);
  mount();
  await screen.findByRole('table', { name: 'Music tracks' });
  await user.click(screen.getByRole('button', { name: 'Upload track' }));
  const dialog = screen.getByRole('dialog', { name: 'Upload a track' });
  await user.upload(within(dialog).getByLabelText(/^Audio file/), mp3());
  await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
  await within(dialog).findByText('Uploading… 10%');
  await user.click(within(dialog).getByRole('button', { name: 'Cancel upload' }));
  expect(await within(dialog).findByText('Upload cancelled.')).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'Upload' })).toBeEnabled();
});

test('edit titles sends only the changed fields; an empty Gujarati title clears it', async () => {
  const user = userEvent.setup();
  mount();
  await user.click(await screen.findByRole('button', { name: 'Edit titles of Morning Bhajan' }));
  const dialog = screen.getByRole('dialog', { name: 'Edit titles' });
  expect(within(dialog).getByRole('button', { name: 'Save titles' })).toBeDisabled();
  await user.clear(within(dialog).getByLabelText(/^Gujarati title/));
  await user.click(within(dialog).getByRole('button', { name: 'Save titles' }));
  await screen.findByText('Titles saved');
  expect(bodyOf(/\/admin\/music\/4$/, 'PATCH')).toEqual({ titleGu: null });
});

test('activate / deactivate a track, and delete a track that is not featured', async () => {
  const user = userEvent.setup();
  mount();
  await user.click(await screen.findByRole('button', { name: 'Deactivate Evening Aarti' }));
  await screen.findByText('“Evening Aarti” is inactive');
  expect(bodyOf(/\/admin\/music\/7$/, 'PATCH')).toEqual({ active: false });
  await user.click(await screen.findByRole('button', { name: 'Activate Old Kirtan' }));
  await screen.findByText('“Old Kirtan” is active');
  expect(bodyOf(/\/admin\/music\/9$/, 'PATCH')).toEqual({ active: true });

  await user.click(screen.getByRole('button', { name: 'Delete Evening Aarti' }));
  const dialog = screen.getByRole('dialog', { name: 'Delete this track?' });
  await user.click(within(dialog).getByRole('button', { name: 'Delete track' }));
  await screen.findByText('Track deleted');
  expect(calls(/\/admin\/music\/7$/, 'DELETE')).toHaveLength(1);
  await waitFor(() => expect(within(screen.getByRole('table', { name: 'Music tracks' })).queryByText('Evening Aarti')).not.toBeInTheDocument());
});

test('opening jingle: upload with PUT, then preview, replace and remove', async () => {
  const user = userEvent.setup();
  xhrHandler = (x) => { state.jingle = JINGLE; x.progress(100, 100); x.reply(201, { jingle: JINGLE }); };
  mount();
  expect(await screen.findByText('No opening jingle uploaded.')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Upload jingle' }));
  let dialog = screen.getByRole('dialog', { name: 'Upload the opening jingle' });
  expect(within(dialog).queryByLabelText(/^English title/)).not.toBeInTheDocument();
  await user.upload(within(dialog).getByLabelText(/^Audio file/), mp3('jingle.mp3'));
  await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
  await screen.findByText('Jingle uploaded');
  expect(xhrs[0].method).toBe('PUT');
  expect(xhrs[0].url).toMatch(/\/admin\/music\/jingle$/);
  expect(await screen.findByLabelText('Play the opening jingle')).toHaveAttribute('src', JINGLE.url);
  expect(screen.getByText(/0:04 · 80 KB/)).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Replace jingle' }));
  dialog = screen.getByRole('dialog', { name: 'Replace the opening jingle' });
  expect(within(dialog).getByText(/If the upload fails, the current jingle stays/)).toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

  await user.click(screen.getByRole('button', { name: 'Remove jingle' }));
  dialog = screen.getByRole('dialog', { name: 'Remove the opening jingle?' });
  await user.click(within(dialog).getByRole('button', { name: 'Remove jingle' }));
  await screen.findByText('Jingle removed');
  expect(calls(/\/admin\/music\/jingle$/, 'DELETE')).toHaveLength(1);
  expect(await screen.findByText('No opening jingle uploaded.')).toBeInTheDocument();
});

test('setup background music: upload with PUT /onboarding, preview, replace and remove; the other sounds are untouched', async () => {
  const user = userEvent.setup();
  const LOOP = { ...JINGLE, url: 'http://localhost:3000/media/onboarding/o.ogg', version: 'o1', mimeType: 'audio/ogg', duration: 62, size: 1048576 };
  xhrHandler = (x) => { state.onboarding = LOOP; x.progress(100, 100); x.reply(201, { onboarding: LOOP }); };
  mount();
  const card = await screen.findByRole('region', { name: 'Setup background music' });
  expect(within(card).getByText('No setup background music uploaded.')).toBeInTheDocument();
  expect(within(card).getByText(/Welcome, Sign up and profile setup/)).toBeInTheDocument();
  await user.click(within(card).getByRole('button', { name: 'Upload setup music' }));
  let dialog = screen.getByRole('dialog', { name: 'Upload the setup background music' });
  expect(within(dialog).queryByLabelText(/^English title/)).not.toBeInTheDocument();
  await user.upload(within(dialog).getByLabelText(/^Audio file/), mp3('loop.ogg'));
  await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
  await screen.findByText('Setup music uploaded');
  expect(xhrs[0].method).toBe('PUT');
  expect(xhrs[0].url).toMatch(/\/admin\/music\/onboarding$/);
  expect(await within(card).findByLabelText('Play the setup background music')).toHaveAttribute('src', LOOP.url);
  expect(within(card).getByText(/1:02 · 1.0 MB/)).toBeInTheDocument();
  expect(screen.getByText('No opening jingle uploaded.')).toBeInTheDocument();
  expect(screen.getByText('No congratulations sound uploaded.')).toBeInTheDocument();

  await user.click(within(card).getByRole('button', { name: 'Replace setup music' }));
  dialog = screen.getByRole('dialog', { name: 'Replace the setup background music' });
  expect(within(dialog).getByText(/If the upload fails, the current setup music stays/)).toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

  await user.click(within(card).getByRole('button', { name: 'Remove setup music' }));
  dialog = screen.getByRole('dialog', { name: 'Remove the setup background music?' });
  expect(within(dialog).getByText(/will play no music until new setup music is uploaded/)).toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: 'Remove setup music' }));
  await screen.findByText('Setup music removed');
  expect(calls(/\/admin\/music\/onboarding$/, 'DELETE')).toHaveLength(1);
  expect(calls(/\/admin\/music\/(jingle|congrats)$/, 'DELETE')).toHaveLength(0);
  expect(await within(card).findByText('No setup background music uploaded.')).toBeInTheDocument();
});

test('congratulations sound: upload errors as for the jingle, then upload, replace and remove (404 shown in the dialog)', async () => {
  const user = userEvent.setup();
  const TADA = { ...JINGLE, url: 'http://localhost:3000/media/congrats/c.mp3', version: 'c1', duration: 2.6, size: 40960 };
  xhrHandler = (x) => x.reply(400, { error: { code: 'AUDIO_INVALID', message: 'bad bytes' } });
  mount();
  const card = await screen.findByRole('region', { name: 'Congratulations sound' });
  expect(within(card).getByText('No congratulations sound uploaded.')).toBeInTheDocument();
  await user.click(within(card).getByRole('button', { name: 'Upload congrats sound' }));
  let dialog = screen.getByRole('dialog', { name: 'Upload the congratulations sound' });
  // Checked before sending, same wording as the jingle.
  await user.upload(within(dialog).getByLabelText(/^Audio file/), mp3('big.mp3', 11 * 1024 * 1024));
  expect(within(dialog).getByRole('alert')).toHaveTextContent('This file is 11.0 MB: the limit is 10 MB.');
  // The server's error, in plain words; the dialog stays open.
  await user.upload(within(dialog).getByLabelText(/^Audio file/), mp3('tada.mp3'));
  await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
  expect(await within(dialog).findByText(/not a playable MP3, OGG or M4A file/)).toBeInTheDocument();
  expect(xhrs[0].url).toMatch(/\/admin\/music\/congrats$/);

  xhrHandler = (x) => { state.congrats = TADA; x.progress(100, 100); x.reply(201, { congrats: TADA }); };
  await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
  await screen.findByText('Congrats sound uploaded');
  expect(await within(card).findByLabelText('Play the congratulations sound')).toHaveAttribute('src', TADA.url);

  xhrHandler = (x) => { x.progress(100, 100); x.reply(200, { congrats: TADA }); };
  await user.click(within(card).getByRole('button', { name: 'Replace congrats sound' }));
  dialog = screen.getByRole('dialog', { name: 'Replace the congratulations sound' });
  await user.upload(within(dialog).getByLabelText(/^Audio file/), mp3('tada2.mp3'));
  await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
  await screen.findByText('Congrats sound replaced');
  expect(xhrs.at(-1).method).toBe('PUT');

  // Someone else removed it meanwhile: the 404 is shown and nothing breaks.
  await user.click(within(card).getByRole('button', { name: 'Remove congrats sound' }));
  state.congrats = null;
  dialog = screen.getByRole('dialog', { name: 'Remove the congratulations sound?' });
  await user.click(within(dialog).getByRole('button', { name: 'Remove congrats sound' }));
  expect(await within(dialog).findByText(/No congrats sound uploaded/)).toBeInTheDocument();
  expect(calls(/\/admin\/music\/congrats$/, 'DELETE')).toHaveLength(1);
});

test('empty library: the app offers "No Music" only', async () => {
  state.tracks = [];
  mount();
  expect(await screen.findByText(/No tracks yet/)).toBeInTheDocument();
  expect(screen.getByText(/No music: the app offers “No Music” only/)).toBeInTheDocument();
  expect(screen.getByText('No active tracks yet: upload a track first.')).toBeInTheDocument();
});
