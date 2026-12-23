import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import App from '../App';
import { AuthProvider } from '../auth';
import { errorMessage, parsePrice, reorderPatches, searchItems, thumbUrl } from '../shangar';
import { buildItems, cropResize, encodePng, parseCatalog, slugOf } from '../../scripts/build-shangar-thumbs.mjs';

// Dress Up → Thakorji Shangar (backend /admin/dressup/thakorji-shangar, client request Dec 2026).

// ---------- fixtures ----------

const json = (status, body) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
let nextId = 1;
const it_ = (catalogKey, en, gu, o = {}) => ({ id: nextId++, catalogKey, name: { en, gu }, price: 0, free: true, active: true, locked: false,
  sortOrder: 1, ownedCount: 0, savedShangars: 0, createdAt: '2026-12-24T00:00:00Z', updatedBy: null, updatedAt: null, ...o });
const fixture = () => {
  nextId = 1;
  return {
    idol: 'thakorji', idolActive: true,
    categories: [
      { key: 'backgrounds', name: { en: 'Backgrounds', gu: 'પૃષ્ઠભૂમિ' }, layerOrder: 0, locked: true },
      { key: 'headwear', name: { en: 'Headwear', gu: null }, layerOrder: 5, locked: false },
    ],
    groups: [
      { key: 'head', name: { en: 'Mukut & pagh', gu: 'મુગટ અને પાઘ' }, category: 'headwear', items: [
        it_('head:ruby', 'Ruby', 'માણેક', { sortOrder: 2 }),
        it_('head:suvarna', 'Suvarna', 'સુવર્ણ', { sortOrder: 1 }),
        it_('head:lotus', 'Lotus', null, { sortOrder: 3, price: 40, free: false, ownedCount: 2 }),
      ] },
      { key: 'kalgi', name: { en: 'Kalgi', gu: 'કલગી' }, category: 'headwear', items: [it_('kalgi:peacock', 'Peacock', 'મોરપીંછ')] },
      { key: 'scene', name: { en: 'Background', gu: 'પૃષ્ઠભૂમિ' }, category: 'backgrounds', items: [
        it_('scene:mandir', 'Mandir', 'મંદિર', { sortOrder: 0, locked: true }), it_('scene:lotus-pond', 'Lotus pond', 'કમળ તળાવ', { sortOrder: 1, active: false, locked: true }),
      ] },
    ],
    limits: { maxPrice: 1000000, maxShangars: 50 },
  };
};

// ---------- helpers ----------

describe('helpers', () => {
  test('thumbnail path from the catalog key', () => {
    expect(thumbUrl('head:red-dots')).toBe('/shangar-thumbs/head/red-dots.png');
    expect(thumbUrl('Top:Lotus')).toBeNull();
    expect(thumbUrl('')).toBeNull();
  });
  test('search by English / Gujarati name in every group', () => {
    const d = fixture();
    expect(searchItems(d, 'lotus').map((r) => r.item.catalogKey)).toEqual(['head:lotus', 'scene:lotus-pond']);
    expect(searchItems(d, 'માણેક').map((r) => r.item.catalogKey)).toEqual(['head:ruby']);
    expect(searchItems(d, '  ')).toEqual([]);
  });
  test('reorder sends only the items whose number changes', () => {
    const items = [{ catalogKey: 'a', sortOrder: 1 }, { catalogKey: 'b', sortOrder: 2 }, { catalogKey: 'c', sortOrder: 3 }];
    expect(reorderPatches(items, 2, -1)).toEqual([{ catalogKey: 'c', sortOrder: 2 }, { catalogKey: 'b', sortOrder: 3 }]);
    expect(reorderPatches(items, 0, -1)).toEqual([]);
    // gaps / zero-based numbers are renumbered 1…n
    expect(reorderPatches([{ catalogKey: 'a', sortOrder: 0 }, { catalogKey: 'b', sortOrder: 5 }], 0, 1)).toEqual([{ catalogKey: 'b', sortOrder: 1 }, { catalogKey: 'a', sortOrder: 2 }]);
  });
  test('price parsing and server errors', () => {
    expect(parsePrice('0')).toBe(0); expect(parsePrice(' 50 ')).toBe(50);
    expect(parsePrice('-1')).toBeNull(); expect(parsePrice('1.5')).toBeNull(); expect(parsePrice('2000000')).toBeNull(); expect(parsePrice('')).toBeNull();
    expect(errorMessage({ code: 'ROLE_FORBIDDEN', message: 'x' })).toMatch(/Only a Full Admin/);
    expect(errorMessage({ code: 'OTHER', message: 'Boom' })).toBe('Boom');
  });
});

describe('thumbnail script', () => {
  const CS = `var crops = new Dictionary<string, AtlasRect[]> {
      ["mukuts"] = new[] { R(10,5,490,485), R(512,4,513,482), R(1027,7,507,483), R(5,549,502,458), R(530,512,468,500), R(1018,518,518,491) },
      ["staffs"] = new[] { R(73,9,190,1504), R(295,9,190,1504), R(522,9,190,1504), R(748,9,190,1504) },
    };
    var sceneX = new[] { 14, 571, 1128, 13, 571, 1130 };`;
  test('slug and crop parsing', () => {
    expect(slugOf('Rose & jasmine')).toBe('rose-jasmine');
    expect(slugOf('Red dots')).toBe('red-dots');
    const p = parseCatalog(CS);
    expect(p.crops.mukuts[1]).toEqual({ x: 512, y: 4, w: 513, h: 482 });
    expect(p.sceneX).toEqual([14, 571, 1128, 13, 571, 1130]);
  });
  test('every item gets its key; staffs use the top 340 px; missing crops are reported as null', () => {
    const items = buildItems(parseCatalog(CS));
    expect(items).toHaveLength(108);
    expect(new Set(items.map((i) => i.key)).size).toBe(108);
    const byKey = Object.fromEntries(items.map((i) => [i.key, i]));
    expect(byKey['head:ruby']).toMatchObject({ sheet: 'tk-mukuts', rect: { x: 512, y: 4, w: 513, h: 482 } });
    expect(byKey['hand:gold-staff'].rect).toEqual({ x: 73, y: 9, w: 190, h: 340 });
    expect(byKey['scene:vrindavan']).toMatchObject({ sheet: 'scenes', rect: { x: 571, y: 0, w: 529, h: 941 } });
    expect(byKey['top:suvarna'].rect).toBeNull();   // "royal" is not in this snippet → placeholder
  });
  test('crop + shrink keeps the aspect ratio within 160 px and encodes a PNG', () => {
    const w = 400; const h = 200; const px = new Uint8Array(w * h * 4).fill(255);
    const out = cropResize({ w, h, px: Buffer.from(px) }, { x: 0, y: 0, w: 400, h: 200 });
    expect([out.w, out.h]).toEqual([160, 80]);
    const png = encodePng(out);
    expect([...png.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(png.readUInt32BE(16)).toBe(160);
  });
});

// ---------- the page ----------

let role; let data; let failNext;
const calls = (re, method = 'GET') => global.fetch.mock.calls.filter(([u, o]) => re.test(u) && (o?.method || 'GET') === method);
const bodies = (re, method) => calls(re, method).map(([, o]) => JSON.parse(o.body));
const findItem = (key) => data.groups.flatMap((g) => g.items).find((i) => i.catalogKey === key);

beforeEach(() => {
  role = 'full_admin';
  data = fixture();
  failNext = null;
  sessionStorage.setItem('ssa_admin_token', 'tok');
  global.fetch = vi.fn((url, opts = {}) => {
    const m = opts.method || 'GET';
    if (url.endsWith('/admin/auth/me')) return json(200, { admin: { id: 1, email: 'a@x.org', name: 'Admin', role } });
    if (url.includes('/admin/dashboard')) return json(503, { error: { code: 'UNAVAILABLE', message: 'not needed here' } });
    if (url.includes('/admin/deletion-requests')) return json(200, { counts: { pending: 0 }, rows: [], total: 0 });
    if (url.endsWith('/admin/dressup/thakorji-shangar') && m === 'GET') return json(200, data);
    let r;
    if ((r = /\/thakorji-shangar\/items\/([a-z:0-9-]+)$/.exec(url)) && m === 'PATCH') {
      if (failNext && failNext.test(r[1])) return json(403, { error: { code: 'ROLE_FORBIDDEN', message: 'Forbidden' } });
      const b = JSON.parse(opts.body); const cur = findItem(r[1]);
      const item = { ...cur, ...(b.nameEn !== undefined || b.nameGu !== undefined ? { name: { en: b.nameEn ?? cur.name.en, gu: b.nameGu !== undefined ? b.nameGu : cur.name.gu } } : {}),
        ...(b.price !== undefined ? { price: b.price, free: b.price === 0 } : {}), ...(b.active !== undefined ? { active: b.active } : {}), ...(b.sortOrder !== undefined ? { sortOrder: b.sortOrder } : {}) };
      Object.assign(cur, item);
      return json(200, { item });
    }
    if ((r = /\/thakorji-shangar\/categories\/(\w+)$/.exec(url)) && m === 'PATCH') {
      const c = data.categories.find((x) => x.key === r[1]); c.locked = JSON.parse(opts.body).locked;
      return json(200, { category: { ...c } });
    }
    return json(404, { error: { code: 'NOT_FOUND', message: 'unmocked' } });
  });
});
afterEach(() => { vi.clearAllMocks(); sessionStorage.clear(); });

const mount = (path = '/dressup/thakorji-shangar') => render(<MemoryRouter initialEntries={[path]}><AuthProvider><App /></AuthProvider></MemoryRouter>);
const table = (name = 'Mukut & pagh items') => screen.findByRole('table', { name });
const row = (t, text) => within(t).getByText(text, { selector: '.cell-main' }).closest('tr');
const tab = (re) => within(screen.getByRole('group', { name: 'Group' })).getByRole('button', { name: re });

test('groups load: sidebar link, tabs with English / Gujarati name and count, items in order with thumbnails', async () => {
  mount('/dashboard');
  await userEvent.click(await screen.findByRole('link', { name: 'Thakorji Shangar' }));
  const t = await table();
  expect(tab(/^Mukut & pagh/)).toHaveTextContent('મુગટ અને પાઘ');
  expect(tab(/^Mukut & pagh/)).toHaveTextContent('3');
  expect(tab(/^Background/)).toHaveTextContent('(locked)');
  const names = within(t).getAllByText(/./, { selector: '.cell-main' }).map((e) => e.textContent);
  expect(names).toEqual(['Suvarna', 'Ruby', 'Lotus']);
  const r = row(t, 'Ruby');
  expect(within(r).getByText('માણેક')).toBeInTheDocument();
  expect(r.querySelector('img').getAttribute('src')).toBe('/shangar-thumbs/head/ruby.png');
  expect(within(r).getByText('Free')).toBeInTheDocument();
  expect(within(row(t, 'Lotus')).getByText('40 Sparks')).toBeInTheDocument();
  expect(within(row(t, 'Lotus')).getByText('Not set')).toBeInTheDocument();
  await userEvent.click(tab(/^Kalgi/));
  expect(await table('Kalgi items')).toBeInTheDocument();
  expect(screen.getByText(/Shared with Mukut & pagh/)).toBeInTheDocument();
});

test('thumbnail fallback when the picture is missing', async () => {
  mount();
  const t = await table();
  fireEvent.error(row(t, 'Ruby').querySelector('img'));
  expect(within(row(t, 'Ruby')).getByRole('img', { name: 'No picture' })).toBeInTheDocument();
  expect(row(t, 'Suvarna').querySelector('img')).not.toBeNull();
});

test('Full Admin: unlocking asks first, then unlocks; locking is direct', async () => {
  mount(); await table();
  await userEvent.click(tab(/^Background/));
  await table('Background items');
  const sw = screen.getByRole('switch', { name: 'Background unlocked' });
  expect(sw).not.toBeChecked();
  await userEvent.click(sw);
  const dlg = screen.getByRole('dialog', { name: 'Unlock Background?' });
  expect(dlg).toHaveTextContent('Users will be able to use this group in the app.');
  await userEvent.click(within(dlg).getByRole('button', { name: 'Cancel' }));
  expect(calls(/categories\/backgrounds$/, 'PATCH')).toHaveLength(0);
  await userEvent.click(sw);
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Unlock' }));
  await waitFor(() => expect(screen.getByRole('switch', { name: 'Background unlocked' })).toBeChecked());
  expect(bodies(/categories\/backgrounds$/, 'PATCH')).toEqual([{ locked: false }]);
  expect(screen.getByRole('status')).toHaveTextContent('Background unlocked');
  // lock again: no confirm
  await userEvent.click(screen.getByRole('switch', { name: 'Background unlocked' }));
  await waitFor(() => expect(bodies(/categories\/backgrounds$/, 'PATCH')).toEqual([{ locked: false }, { locked: true }]));
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('shared category: the unlock confirm names the other group', async () => {
  data.categories[1].locked = true;
  mount(); await table();
  await userEvent.click(screen.getByRole('switch', { name: 'Mukut & pagh unlocked' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('This also unlocks Kalgi');
});

test('Content Editor: lock state and price are read-only; names, active and order still work', async () => {
  role = 'content_editor';
  mount(); await table();
  await userEvent.click(tab(/^Background/));
  const t = await table('Background items');
  expect(screen.queryByRole('switch', { name: /unlocked$/ })).toBeNull();
  expect(screen.getByText('Locked', { selector: '.pill' })).toBeInTheDocument();
  expect(screen.getByText('Only a Full Admin can lock or unlock a group.')).toBeInTheDocument();
  expect(within(t).queryByRole('button', { name: /Change price/ })).toBeNull();
  expect(within(t).queryByRole('checkbox', { name: /^Select/ })).toBeNull();
  expect(within(row(t, 'Mandir')).getByText('Free')).toBeInTheDocument();
  expect(within(t).getByRole('switch', { name: 'Mandir active' })).toBeEnabled();
  expect(within(t).getByRole('button', { name: 'Edit names of Mandir' })).toBeInTheDocument();
  expect(within(t).getByRole('button', { name: 'Move Mandir down' })).toBeEnabled();
});

test('edit names: only the changed fields; Gujarati cleared → null', async () => {
  mount();
  const t = await table();
  await userEvent.click(within(t).getByRole('button', { name: 'Edit names of Ruby' }));
  const dlg = screen.getByRole('dialog', { name: 'Names of “Ruby”' });
  const en = within(dlg).getByLabelText(/^English name/); const gu = within(dlg).getByLabelText(/^Gujarati name/);
  await userEvent.clear(en);
  expect(within(dlg).getByRole('button', { name: 'Save names' })).toBeDisabled();
  await userEvent.type(en, 'Ruby Mukut');
  await userEvent.clear(gu);
  await userEvent.click(within(dlg).getByRole('button', { name: 'Save names' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(bodies(/items\/head:ruby$/, 'PATCH')).toEqual([{ nameEn: 'Ruby Mukut', nameGu: null }]);
  expect(row(t, 'Ruby Mukut')).toHaveTextContent('Not set');
  expect(screen.getByRole('status')).toHaveTextContent('Names of “Ruby Mukut” saved');
});

test('Full Admin: change one price (Free shown for 0, warning when a Free item gets a price)', async () => {
  mount();
  const t = await table();
  await userEvent.click(within(t).getByRole('button', { name: 'Change price of Suvarna' }));
  const dlg = screen.getByRole('dialog', { name: 'Price of “Suvarna”' });
  const input = within(dlg).getByLabelText(/^Price \(Sparks\)/);
  expect(within(dlg).getByRole('button', { name: 'Save price' })).toBeDisabled();   // same price
  await userEvent.clear(input); await userEvent.type(input, 'abc');
  expect(within(dlg).getByRole('alert')).toHaveTextContent('A whole number from 0 to 1,000,000.');
  await userEvent.clear(input); await userEvent.type(input, '75');
  expect(dlg).toHaveTextContent('will need to buy it');
  await userEvent.click(within(dlg).getByRole('button', { name: 'Save price' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(bodies(/items\/head:suvarna$/, 'PATCH')).toEqual([{ price: 75 }]);
  expect(within(row(t, 'Suvarna')).getByText('75 Sparks')).toBeInTheDocument();
  // back to 0 → "Free"
  await userEvent.click(within(t).getByRole('button', { name: 'Change price of Lotus' }));
  const d2 = screen.getByRole('dialog');
  await userEvent.clear(within(d2).getByLabelText(/^Price/)); await userEvent.type(within(d2).getByLabelText(/^Price/), '0');
  await userEvent.click(within(d2).getByRole('button', { name: 'Save price' }));
  await waitFor(() => expect(within(row(t, 'Lotus')).getByText('Free')).toBeInTheDocument());
});

test('bulk price: select several items, set the same price, selection cleared', async () => {
  mount();
  const t = await table();
  await userEvent.click(within(t).getByRole('checkbox', { name: 'Select Suvarna' }));
  await userEvent.click(within(t).getByRole('checkbox', { name: 'Select Lotus' }));
  const bar = screen.getByRole('region', { name: 'Bulk actions' });
  expect(bar).toHaveTextContent('2 selected');
  await userEvent.click(within(bar).getByRole('button', { name: /Set price/ }));
  const dlg = screen.getByRole('dialog', { name: 'Set the price of 2 items' });
  await userEvent.type(within(dlg).getByLabelText(/^Price/), '40');
  expect(dlg).toHaveTextContent('1 already have this price');
  await userEvent.click(within(dlg).getByRole('button', { name: 'Save price' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(calls(/items\/head:suvarna$/, 'PATCH')).toHaveLength(1);
  expect(calls(/items\/head:lotus$/, 'PATCH')).toHaveLength(0);   // already 40
  expect(within(row(t, 'Suvarna')).getByText('40 Sparks')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('Price set to 40 Sparks for 1 item');
  // select all in the group
  await userEvent.click(within(t).getByRole('checkbox', { name: 'Select all in Mukut & pagh' }));
  expect(screen.getByRole('region', { name: 'Bulk actions' })).toHaveTextContent('3 selected');
});

test('bulk price: a partial failure says which items were not saved', async () => {
  mount();
  const t = await table();
  await userEvent.click(within(t).getByRole('checkbox', { name: 'Select all in Mukut & pagh' }));
  await userEvent.click(screen.getByRole('button', { name: /Set price/ }));
  failNext = /head:ruby/;
  const dlg = screen.getByRole('dialog');
  await userEvent.type(within(dlg).getByLabelText(/^Price/), '10');
  await userEvent.click(within(dlg).getByRole('button', { name: 'Save price' }));
  expect(await within(dlg).findByRole('alert')).toHaveTextContent('Saved for 2 of 3 items. Not saved: Ruby: Only a Full Admin can change prices');
  expect(within(row(t, 'Suvarna')).getByText('10 Sparks')).toBeInTheDocument();
});

test('active toggle', async () => {
  mount();
  const t = await table();
  const sw = within(t).getByRole('switch', { name: 'Ruby active' });
  expect(sw).toBeChecked();
  await userEvent.click(sw);
  await waitFor(() => expect(within(t).getByRole('switch', { name: 'Ruby active' })).not.toBeChecked());
  expect(bodies(/items\/head:ruby$/, 'PATCH')).toEqual([{ active: false }]);
  expect(screen.getByRole('status')).toHaveTextContent('“Ruby” is inactive');
});

test('reorder: move up swaps with the item above and saves both numbers', async () => {
  mount();
  const t = await table();
  expect(within(t).getByRole('button', { name: 'Move Suvarna up' })).toBeDisabled();
  expect(within(t).getByRole('button', { name: 'Move Lotus down' })).toBeDisabled();
  await userEvent.click(within(t).getByRole('button', { name: 'Move Lotus up' }));
  await waitFor(() => expect(within(t).getAllByText(/./, { selector: '.cell-main' }).map((e) => e.textContent)).toEqual(['Suvarna', 'Lotus', 'Ruby']));
  expect(bodies(/items\/head:lotus$/, 'PATCH')).toEqual([{ sortOrder: 2 }]);
  expect(bodies(/items\/head:ruby$/, 'PATCH')).toEqual([{ sortOrder: 3 }]);
  expect(calls(/items\/head:suvarna$/, 'PATCH')).toHaveLength(0);
});

test('search finds items by name in all groups', async () => {
  mount(); await table();
  await userEvent.type(screen.getByRole('searchbox', { name: 'Search items by name in all groups' }), 'lotus');
  const t = await table('Search results items');
  expect(within(t).getAllByText(/./, { selector: '.cell-main' }).map((e) => e.textContent)).toEqual(['Lotus', 'Lotus pond']);
  expect(row(t, 'Lotus pond')).toHaveTextContent('Background');
  expect(screen.queryByRole('group', { name: 'Group' })).toBeNull();
  await userEvent.clear(screen.getByRole('searchbox')); await userEvent.type(screen.getByRole('searchbox'), 'મંદિર');
  expect(within(await table('Search results items')).getByText('Mandir')).toBeInTheDocument();
  await userEvent.clear(screen.getByRole('searchbox')); await userEvent.type(screen.getByRole('searchbox'), 'zzz');
  expect(screen.getByText('No item matches “zzz”.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
  expect(await table()).toBeInTheDocument();
});

test('server errors are shown', async () => {
  mount();
  const t = await table();
  failNext = /head:ruby/;
  await userEvent.click(within(t).getByRole('switch', { name: 'Ruby active' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Only a Full Admin can change prices and lock or unlock a group.');
  expect(within(t).getByRole('switch', { name: 'Ruby active' })).toBeChecked();
});

test('load error is shown', async () => {
  global.fetch.mockImplementation((url) => {
    if (url.endsWith('/admin/auth/me')) return json(200, { admin: { id: 1, email: 'a@x.org', name: 'Admin', role } });
    return json(500, { error: { code: 'INTERNAL', message: 'Database unavailable' } });
  });
  mount();
  expect(await screen.findByText('Database unavailable')).toBeInTheDocument();
});

test('the existing Dress Up page is still reachable and its sidebar entry is not active on the Shangar page', async () => {
  mount();
  await table();
  const side = within(screen.getByRole('navigation', { name: 'Main' }));
  expect(side.getByRole('link', { name: 'Dress Up' })).not.toHaveClass('active');
  expect(side.getByRole('link', { name: 'Thakorji Shangar' })).toHaveClass('active');
  expect(screen.getByRole('link', { name: 'Idols & image items' })).toHaveAttribute('href', '/dressup');
});
