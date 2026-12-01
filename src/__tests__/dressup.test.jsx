import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import App from '../App';
import { AuthProvider } from '../auth';
import {
  canvasLocked, categoriesOf, checkPng, clampOffset, errorMessage, firstLook, itemsOf, layersOf, move, offsetPercent, readPngInfo,
} from '../dressup';

// M2 chunk 2.5C: Dress Up page (backend 2.5A /admin/dressup).

// ---------- fixtures ----------

const json = (status, body) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
const LIMITS = { maxBytes: 5242880, maxMb: 5, thumbnailSize: 256, maxOffset: 512, maxPrice: 1000000, maxShangars: 50 };
const M = 'http://localhost:3000/media/dressup';
const item = (id, o = {}) => ({ id, name: { en: `Item ${id}`, gu: null }, price: 0, sortOrder: id, offset: { x: 0, y: 0 }, placeholder: true,
  image: { url: `${M}/items/${id}.png`, version: `v${id}`, width: 2048, height: 2048, size: 1000 }, thumbnail: { url: `${M}/thumbs/${id}.png`, version: `t${id}` },
  active: true, ownedCount: 0, ...o });
const thakorji = () => ({
  key: 'thakorji', name: { en: 'Thakorji', gu: 'ઠાકોરજી' }, canvas: { width: 2048, height: 2048 }, active: true,
  base: { url: `${M}/base/t.png`, version: 'b1', thumbnail: { url: `${M}/thumbs/t.png`, version: 'bt' }, placeholder: true },
  categories: [
    // sent out of order on purpose: the page must stack by layerOrder
    { key: 'headwear', name: { en: 'Headwear', gu: null }, layerOrder: 3, items: [item(5, { name: { en: 'Mukut', gu: 'મુકુટ' }, price: 60, ownedCount: 3, offset: { x: -8, y: 4 } })] },
    { key: 'lower_wear', name: { en: 'Lower Wear', gu: 'નીચેનું' }, layerOrder: 1, items: [item(2, { sortOrder: 2 }), item(1, { sortOrder: 1, active: false })] },
    { key: 'upper_wear', name: { en: 'Upper Wear', gu: null }, layerOrder: 2, items: [item(3), item(4, { price: 40, ownedCount: 1 })] },
  ],
});
const krishna = () => ({ key: 'krishna', name: { en: 'Krishna', gu: null }, canvas: { width: 1536, height: 2048 }, active: true, base: null,
  categories: [{ key: 'flute', name: { en: 'Flute', gu: null }, layerOrder: 1, items: [] }] });

// A minimal PNG: signature + IHDR (+ tRNS) + IDAT. colorType 6 = RGBA, 2 = RGB.
function png({ width = 2048, height = 2048, colorType = 6, trns = false } = {}) {
  const chunk = (type, data) => {
    const b = new Uint8Array(12 + data.length); const dv = new DataView(b.buffer);
    dv.setUint32(0, data.length); for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i); b.set(data, 8);
    return b;
  };
  const ihdr = new Uint8Array(13); const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width); dv.setUint32(4, height); ihdr[8] = 8; ihdr[9] = colorType;
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), ...(trns ? [chunk('tRNS', new Uint8Array(6))] : []),
    chunk('IDAT', new Uint8Array(4)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const pngFile = (opts, name = 'peacock-mukut.png') => new File([png(opts)], name, { type: 'image/png' });

// ---------- helpers ----------

describe('layer stacking (same rules as the app)', () => {
  test('categories by layerOrder, items by sortOrder then id', () => {
    const t = thakorji();
    expect(categoriesOf(t).map((c) => c.key)).toEqual(['lower_wear', 'upper_wear', 'headwear']);
    expect(itemsOf(t.categories[1]).map((i) => i.id)).toEqual([1, 2]);
  });
  test('base first, then one item per category in layer order, with offsets (and nudge overrides)', () => {
    const t = thakorji();
    const worn = { headwear: 5, lower_wear: 2, upper_wear: 999 };   // 999 is not in the catalogue → left out
    expect(layersOf(t, worn).map((l) => [l.key, l.x, l.y])).toEqual([['base', 0, 0], ['lower_wear', 0, 0], ['headwear', -8, 4]]);
    expect(layersOf(t, worn, { 5: { x: 10, y: -2 } }).at(-1)).toMatchObject({ x: 10, y: -2 });
    expect(layersOf(krishna(), {})).toEqual([]);
  });
  test('offset in % of the canvas; clamp to ±max', () => {
    expect(offsetPercent({ width: 2048, height: 1024 }, 512, -256)).toEqual({ left: 25, top: -25 });
    expect(clampOffset(900)).toBe(512); expect(clampOffset(-3.6)).toBe(-4); expect(clampOffset('x')).toBe(0);
  });
  test('first look = first active item per category', () => {
    expect(firstLook(thakorji())).toEqual({ lower_wear: 2, upper_wear: 3, headwear: 5 });
  });
  test('canvas locks once real art exists', () => {
    const t = thakorji();
    expect(canvasLocked(t)).toBe(false);
    t.categories[0].items[0].placeholder = false;
    expect(canvasLocked(t)).toBe(true);
    expect(canvasLocked({ ...krishna(), base: { url: 'x', placeholder: false } })).toBe(true);
  });
  test('move swaps neighbours, ignores the ends', () => {
    expect(move([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(move([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
  });
});

describe('PNG checks', () => {
  test('reads size and transparency', () => {
    expect(readPngInfo(png())).toEqual({ width: 2048, height: 2048, alpha: true });
    expect(readPngInfo(png({ colorType: 2 }))).toEqual({ width: 2048, height: 2048, alpha: false });
    expect(readPngInfo(png({ colorType: 3, trns: true }))).toMatchObject({ alpha: true });
    expect(readPngInfo(new Uint8Array([1, 2, 3]))).toBeNull();
  });
  test('checkPng: size, alpha (items only), type', async () => {
    const canvas = { width: 2048, height: 2048 };
    expect((await checkPng(pngFile(), canvas)).error).toBeNull();
    expect((await checkPng(pngFile({ width: 1024, height: 1024 }), canvas)).error).toMatch(/1024×1024 pixels: it must be exactly 2048×2048/);
    expect((await checkPng(pngFile({ colorType: 2 }), canvas)).error).toMatch(/no transparency/);
    expect((await checkPng(pngFile({ colorType: 2 }), canvas, { requireAlpha: false })).error).toBeNull();
    expect((await checkPng(new File(['x'], 'a.jpg'), canvas)).error).toMatch(/Only PNG/);
    expect((await checkPng(new File(['not a png at all, just some text bytes here'], 'a.png'), canvas)).error).toMatch(/not a valid PNG/);
  });
  test('server errors become clear sentences', () => {
    expect(errorMessage({ code: 'IMAGE_SIZE_MISMATCH', details: { width: 100, height: 200, expected: { width: 2048, height: 2048 } } }))
      .toBe('This image is 100×200 pixels: it must be exactly 2048×2048 (the idol canvas).');
    expect(errorMessage({ code: 'IMAGE_NO_ALPHA' })).toMatch(/no transparency/);
    expect(errorMessage({ code: 'FILE_TOO_LARGE' })).toMatch(/larger than 5 MB/);
    expect(errorMessage({ code: 'CANVAS_LOCKED' })).toMatch(/locked/);
    expect(errorMessage({ code: 'FREE_ITEM_PRICE_LOCKED' })).toMatch(/free item cannot be given a price/);
    expect(errorMessage({ code: 'OTHER', message: 'Boom' })).toBe('Boom');
  });
});

// ---------- the page ----------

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
  state = { idols: [thakorji(), krishna()], deleteReply: { deleted: true, deactivated: false, id: 0 } };
  xhrs = [];
  xhrHandler = (x) => x.reply(201, { item: item(99) });
  global.XMLHttpRequest = FakeXHR;
  sessionStorage.setItem('ssa_admin_token', 'tok');
  global.fetch = vi.fn((url, opts = {}) => {
    const m = opts.method || 'GET';
    if (url.endsWith('/admin/auth/me')) return json(200, { admin: { id: 1, email: 'e@x.org', name: 'Editor', role } });
    if (url.includes('/admin/dashboard')) return json(503, { error: { code: 'UNAVAILABLE', message: 'not needed here' } });
    if (url.includes('/admin/deletion-requests')) return json(200, { counts: { pending: 0 }, rows: [], total: 0 });
    if (url.endsWith('/admin/dressup') && m === 'GET') return json(200, { idols: state.idols, limits: LIMITS });
    if (/\/admin\/dressup\/items\/\d+$/.test(url) && m === 'PATCH') return json(200, { item: item(Number(url.split('/').pop())) });
    if (/\/admin\/dressup\/items\/\d+$/.test(url) && m === 'DELETE') return json(200, state.deleteReply);
    if (/categories\/order$/.test(url)) return json(200, {});
    if (/categories\/\w+$/.test(url) && m === 'PATCH') return json(200, { category: {} });
    if (/items\/order$/.test(url)) return json(200, {});
    if (/\/admin\/dressup\/idols\/\w+$/.test(url) && m === 'PATCH') return json(200, { idol: state.idols[0] });
    return json(404, { error: { code: 'NOT_FOUND', message: 'unmocked' } });
  });
});
afterEach(() => { vi.clearAllMocks(); sessionStorage.clear(); });

// Labels also hold their hint / error text: match the start.
const lbl = (s) => new RegExp(`^${s.replace(/[()+]/g, '\\$&')}`);
const mount = (path = '/dressup') => render(<MemoryRouter initialEntries={[path]}><AuthProvider><App /></AuthProvider></MemoryRouter>);
const ready = async () => { await screen.findByRole('group', { name: 'Preview of Thakorji' }); };
const card = (name) => screen.getByRole('region', { name });
const stageImgs = (name = 'Preview of Thakorji') => within(screen.getByRole('group', { name })).getAllByRole('img');

test('Content Editor: sidebar entry, preview stacks base + one item per category in layer order with offsets', async () => {
  mount('/dashboard');
  const link = await screen.findByRole('link', { name: 'Dress Up' });
  await userEvent.click(link);
  await ready();
  const imgs = stageImgs();
  expect(imgs.map((i) => i.getAttribute('src'))).toEqual([`${M}/base/t.png`, `${M}/items/2.png`, `${M}/items/3.png`, `${M}/items/5.png`]);
  expect(imgs.map((i) => i.style.zIndex)).toEqual(['0', '1', '2', '3']);
  // Mukut has offset (-8, 4) on a 2048 canvas → -0.390625% / 0.1953125%
  expect(imgs[3].style.left).toBe('-0.390625%');
  expect(imgs[3].style.top).toBe('0.1953125%');
  expect(screen.getByRole('group', { name: 'Preview of Thakorji' }).style.aspectRatio).toBe('2048 / 2048');
  expect(screen.getByText(/Lowest layer first: Base → Lower Wear → Upper Wear → Headwear/)).toBeInTheDocument();
});

test('preview: choosing an inactive item shows it with a warning; "Try on" toggles; Krishna tab has its own canvas', async () => {
  mount(); await ready();
  await userEvent.selectOptions(within(card('Live preview')).getByLabelText('Lower Wear'), '1');
  expect(stageImgs()[1].getAttribute('src')).toBe(`${M}/items/1.png`);
  expect(screen.getByText(/Inactive \(not offered in the app\): Item 1/)).toBeInTheDocument();
  await userEvent.click(within(card('Headwear items')).getByRole('button', { name: 'Try on Mukut' }));   // already worn → off
  expect(stageImgs()).toHaveLength(3);
  await userEvent.click(screen.getByRole('button', { name: /Krishna/ }));
  const stage = screen.getByRole('group', { name: 'Preview of Krishna' });
  expect(stage.style.aspectRatio).toBe('1536 / 2048');
  expect(within(stage).getByText('No base image yet')).toBeInTheDocument();
});

test('items table: thumbnail, names, price, status, placeholder badge, owned count', async () => {
  mount(); await ready();
  const head = within(card('Headwear items'));
  const row = head.getByText('Mukut').closest('tr');
  expect(within(row).getByText('મુકુટ')).toBeInTheDocument();
  expect(within(row).getByText('60 Sparks')).toBeInTheDocument();
  expect(within(row).getByText('Placeholder')).toBeInTheDocument();
  expect(within(row).getByText('3 profiles')).toBeInTheDocument();
  expect(within(row).getByText('Offset -8, 4')).toBeInTheDocument();
  const upper = within(card('Upper Wear items'));
  expect(within(upper.getByText('Item 4').closest('tr')).getByText('1 profile')).toBeInTheDocument();
  expect(within(upper.getByText('Item 3').closest('tr')).getByText('Everyone (free)')).toBeInTheDocument();
  expect(within(card('Lower Wear items')).getByText('Item 1').closest('tr')).toHaveTextContent('Inactive');
});

test('nudge: arrows move the layer live; Save sends only the changed offset', async () => {
  mount(); await ready();
  await userEvent.click(within(card('Headwear items')).getByRole('button', { name: 'Nudge Mukut' }));
  const panel = card('Offset nudge');
  await userEvent.click(within(panel).getByRole('button', { name: 'Move right' }));
  await userEvent.click(within(panel).getByRole('button', { name: '10 px' }));
  await userEvent.click(within(panel).getByRole('button', { name: 'Move right' }));
  expect(within(panel).getByLabelText(lbl('X (right +)'))).toHaveValue(3);
  expect(stageImgs()[3].style.left).toBe(`${(3 * 100) / 2048}%`);
  expect(within(panel).getByText(/now: 3, 4 \(not saved\)/)).toBeInTheDocument();
  await userEvent.click(within(panel).getByRole('button', { name: 'Save offset' }));
  await screen.findByText('Offset of “Mukut” saved');
  expect(bodyOf(/\/admin\/dressup\/items\/5$/, 'PATCH')).toEqual({ offsetX: 3 });
});

test('nudge: keyboard arrows (Shift = 10) and Undo', async () => {
  mount(); await ready();
  await userEvent.click(within(card('Upper Wear items')).getByRole('button', { name: 'Nudge Item 3' }));
  const panel = card('Offset nudge');
  within(panel).getByRole('button', { name: 'Move up' }).focus();
  await userEvent.keyboard('{Shift>}{ArrowUp}{/Shift}{ArrowLeft}');
  expect(within(panel).getByLabelText(lbl('Y (down +)'))).toHaveValue(-10);
  expect(within(panel).getByLabelText(lbl('X (right +)'))).toHaveValue(-1);
  await userEvent.click(within(panel).getByRole('button', { name: 'Undo' }));
  expect(within(panel).getByRole('button', { name: 'Save offset' })).toBeDisabled();
});

test('Content Editor: no price field, no canvas change; Full Admin sets the price', async () => {
  mount(); await ready();
  expect(screen.queryByRole('button', { name: 'Change canvas size' })).not.toBeInTheDocument();
  expect(screen.getByText('Only a Full Admin can change the canvas size.')).toBeInTheDocument();
  await userEvent.click(within(card('Headwear items')).getByRole('button', { name: 'Edit Mukut' }));
  let dialog = screen.getByRole('dialog');
  expect(within(dialog).queryByLabelText('Price (Sparks)')).not.toBeInTheDocument();
  expect(within(dialog).getByText(/Only a Full Admin can change prices/)).toBeInTheDocument();
  await userEvent.clear(within(dialog).getByLabelText(lbl('English name')));
  await userEvent.type(within(dialog).getByLabelText(lbl('English name')), 'Gold Mukut');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save item' }));
  await screen.findByText('“Gold Mukut” saved');
  expect(bodyOf(/\/items\/5$/, 'PATCH')).toEqual({ nameEn: 'Gold Mukut' });

  await userEvent.click(within(card('Headwear items')).getByRole('button', { name: 'Add item to Headwear' }));
  dialog = screen.getByRole('dialog');
  expect(within(dialog).queryByLabelText('Price (Sparks)')).not.toBeInTheDocument();
  expect(within(dialog).getByText(/New items are free/)).toBeInTheDocument();
});

test('Full Admin: price edit; free item price locked; canvas change while placeholder-only', async () => {
  role = 'full_admin';
  mount(); await ready();
  await userEvent.click(within(card('Headwear items')).getByRole('button', { name: 'Edit Mukut' }));
  let dialog = screen.getByRole('dialog');
  await userEvent.clear(within(dialog).getByLabelText(lbl('Price (Sparks)')));
  await userEvent.type(within(dialog).getByLabelText(lbl('Price (Sparks)')), '80');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save item' }));
  await screen.findByText('“Mukut” saved');
  expect(bodyOf(/\/items\/5$/, 'PATCH')).toEqual({ price: 80 });

  await userEvent.click(within(card('Upper Wear items')).getByRole('button', { name: 'Edit Item 3' }));
  dialog = screen.getByRole('dialog');
  expect(within(dialog).queryByLabelText('Price (Sparks)')).not.toBeInTheDocument();
  expect(within(dialog).getByText(/A free item cannot be given a price/)).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

  await userEvent.click(screen.getByRole('button', { name: 'Change canvas size' }));
  dialog = screen.getByRole('dialog');
  await userEvent.clear(within(dialog).getByLabelText(lbl('Width (px)')));
  await userEvent.type(within(dialog).getByLabelText(lbl('Width (px)')), '1536');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save canvas size' }));
  await screen.findByText('Canvas of Thakorji is now 1536×2048');
  expect(bodyOf(/\/idols\/thakorji$/, 'PATCH')).toEqual({ canvasWidth: 1536, canvasHeight: 2048 });
});

test('Full Admin: canvas is locked once real art exists', async () => {
  role = 'full_admin';
  state.idols[0].categories[0].items[0].placeholder = false;
  mount(); await ready();
  expect(screen.queryByRole('button', { name: 'Change canvas size' })).not.toBeInTheDocument();
  expect(screen.getByText(/Locked: real artwork is uploaded/)).toBeInTheDocument();
});

test('add item: rules shown, wrong size blocked before sending, then a good PNG uploads with the fields', async () => {
  role = 'full_admin';
  mount(); await ready();
  await userEvent.click(within(card('Headwear items')).getByRole('button', { name: 'Add item to Headwear' }));
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByRole('list', { name: 'Image rules' })).toHaveTextContent('exactly 2048×2048 pixels');
  expect(within(dialog).getByRole('list', { name: 'Image rules' })).toHaveTextContent('Transparent background');
  const input = within(dialog).getByLabelText(lbl('PNG image'));
  await userEvent.upload(input, pngFile({ width: 1000, height: 1000 }));
  expect(await within(dialog).findByText(/1000×1000 pixels: it must be exactly 2048×2048/)).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'Add item' })).toBeDisabled();

  await userEvent.upload(input, pngFile({ colorType: 2 }));
  expect(await within(dialog).findByText(/no transparency/)).toBeInTheDocument();

  await userEvent.upload(input, pngFile());
  expect(await within(dialog).findByText(/2048×2048 · transparent/)).toBeInTheDocument();
  expect(within(dialog).getByLabelText(lbl('English name'))).toHaveValue('peacock mukut');
  await userEvent.type(within(dialog).getByLabelText(lbl('Gujarati name (optional)')), 'મોર મુકુટ');
  await userEvent.clear(within(dialog).getByLabelText(lbl('Price (Sparks)')));
  await userEvent.type(within(dialog).getByLabelText(lbl('Price (Sparks)')), '60');
  await userEvent.click(within(dialog).getByLabelText(/Active: offer it in the app now/));
  await userEvent.click(within(dialog).getByRole('button', { name: 'Add item' }));
  await screen.findByText('“peacock mukut” added');
  const x = xhrs.at(-1);
  expect(x.method).toBe('POST');
  expect(x.url).toMatch(/\/admin\/dressup\/items$/);
  expect(Object.fromEntries([...x.form.entries()].filter(([k]) => k !== 'file')))
    .toEqual({ idol: 'thakorji', category: 'headwear', nameEn: 'peacock mukut', nameGu: 'મોર મુકુટ', price: '60', active: 'true' });
  expect(x.form.get('file').name).toBe('peacock-mukut.png');
});

test('replace image: server errors are shown clearly and the dialog stays open', async () => {
  xhrHandler = (x) => x.reply(400, { error: { code: 'IMAGE_SIZE_MISMATCH', message: 'm', details: { width: 2048, height: 2047, expected: { width: 2048, height: 2048 } } } });
  mount(); await ready();
  await userEvent.click(within(card('Headwear items')).getByRole('button', { name: 'Replace image of Mukut' }));
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByText(/placeholder badge is removed/)).toBeInTheDocument();
  await userEvent.upload(within(dialog).getByLabelText(lbl('PNG image')), pngFile());
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Upload' })).toBeEnabled());
  await userEvent.click(within(dialog).getByRole('button', { name: 'Upload' }));
  expect(await within(dialog).findByText('This image is 2048×2047 pixels: it must be exactly 2048×2048 (the idol canvas).')).toBeInTheDocument();
  expect(xhrs.at(-1)).toMatchObject({ method: 'PUT' });
  expect(xhrs.at(-1).url).toMatch(/\/admin\/dressup\/items\/5\/image$/);
});

test('base image: opaque PNG allowed, uploaded with PUT', async () => {
  xhrHandler = (x) => x.reply(200, { idol: 'thakorji', base: {} });
  mount(); await ready();
  await userEvent.click(screen.getByRole('button', { name: 'Replace base image' }));
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByText('Transparency is optional for the base image.')).toBeInTheDocument();
  await userEvent.upload(within(dialog).getByLabelText(lbl('PNG image')), pngFile({ colorType: 2 }, 'base.png'));
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Upload' })).toBeEnabled());
  await userEvent.click(within(dialog).getByRole('button', { name: 'Upload' }));
  await screen.findByText('Base image of Thakorji replaced');
  expect(xhrs.at(-1).url).toMatch(/\/idols\/thakorji\/base$/);
});

test('layer order and item order: move, save the full list', async () => {
  mount(); await ready();
  await userEvent.click(within(card('Categories')).getByRole('button', { name: 'Move Headwear up' }));
  await userEvent.click(within(card('Categories')).getByRole('button', { name: 'Save layer order' }));
  await screen.findByText('Layer order saved');
  expect(bodyOf(/categories\/order$/, 'PUT')).toEqual({ categories: ['lower_wear', 'headwear', 'upper_wear'] });

  await userEvent.click(within(card('Lower Wear items')).getByRole('button', { name: 'Move Item 1 down' }));
  await userEvent.click(within(card('Lower Wear items')).getByRole('button', { name: 'Save order' }));
  await screen.findByText('Order of Lower Wear saved');
  expect(bodyOf(/lower_wear\/items\/order$/, 'PUT')).toEqual({ itemIds: [2, 1] });
});

test('category names: only changed fields; empty Gujarati clears', async () => {
  mount(); await ready();
  await userEvent.click(within(card('Categories')).getByRole('button', { name: 'Edit names of Lower Wear' }));
  const dialog = screen.getByRole('dialog');
  await userEvent.clear(within(dialog).getByLabelText(lbl('Gujarati name (optional)')));
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save names' }));
  await screen.findByText('Category names saved');
  expect(bodyOf(/categories\/lower_wear$/, 'PATCH')).toEqual({ nameGu: null });
});

test('delete: an owned item is deactivated instead (told up front and after)', async () => {
  state.deleteReply = { deleted: false, deactivated: true, id: 5, ownedBy: 3, savedShangars: 0 };
  mount(); await ready();
  await userEvent.click(within(card('Headwear items')).getByRole('button', { name: 'Delete Mukut' }));
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveTextContent('3 profiles own this item');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Deactivate item' }));
  await screen.findByText(/is in use, so it was deactivated instead/);
  expect(calls(/\/items\/5$/, 'DELETE')).toHaveLength(1);
});

test('delete: an unused item is deleted', async () => {
  mount(); await ready();
  await userEvent.click(within(card('Upper Wear items')).getByRole('button', { name: 'Delete Item 3' }));
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete item' }));
  await screen.findByText('“Item 3” deleted');
});

test('activate / deactivate from the table', async () => {
  mount(); await ready();
  await userEvent.click(within(card('Lower Wear items')).getByRole('button', { name: 'Activate Item 1' }));
  await screen.findByText('“Item 1” is active');
  expect(bodyOf(/\/items\/1$/, 'PATCH')).toEqual({ active: true });
});
