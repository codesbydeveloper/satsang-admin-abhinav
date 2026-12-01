// Helpers for the Dress Up page (M2 chunk 2.5C; backend 2.5A /admin/dressup).

// Used until the first GET /admin/dressup answers (the server's limits win after that).
export const DEFAULT_LIMITS = { maxBytes: 5 * 1024 * 1024, maxMb: 5, thumbnailSize: 256, maxOffset: 512, maxPrice: 1000000, maxShangars: 50 };
export const DEFAULT_CANVAS = { width: 2048, height: 2048 };
export const NAME_MAX = { idol: 60, category: 60, item: 80 };
export const ACCEPT = '.png,image/png';

// ---------- layer stacking: the SAME rules as the app (satsang-spark-app Core/DressUp.cs, DressUpRules) ----------

/** The idol's canvas; the backend default 2048×2048 when unknown or broken (DressUpRules.Canvas). */
export function canvasOf(idol) {
  const w = Number(idol?.canvas?.width) || 0; const h = Number(idol?.canvas?.height) || 0;
  return { width: w > 0 ? w : DEFAULT_CANVAS.width, height: h > 0 ? h : DEFAULT_CANVAS.height };
}

/** Categories bottom → top: layerOrder, then key as a tie-break (DressUpRules.Categories). */
export function categoriesOf(idol) {
  return (idol?.categories || []).filter((c) => c && c.key)
    .slice().sort((a, b) => (a.layerOrder - b.layerOrder) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** A category's items in the admin's order: sortOrder, then id (DressUpRules.Items). */
export function itemsOf(category) {
  return (category?.items || []).filter((i) => i && i.id > 0).slice().sort((a, b) => (a.sortOrder - b.sortOrder) || (a.id - b.id));
}

/**
 * The layers of a look, bottom first (DressUpRules.Layers): the base (if uploaded), then for each category in layer
 * order the chosen item of that category. worn = { [categoryKey]: itemId }; offsets = { [itemId]: { x, y } } overrides
 * an item's saved offset (the unsaved nudge). Items the idol does not have in that category are left out.
 */
export function layersOf(idol, worn = {}, offsets = {}) {
  const layers = [];
  if (!idol) return layers;
  if (idol.base?.url) layers.push({ key: 'base', category: null, item: null, url: idol.base.url, x: 0, y: 0 });
  for (const c of categoriesOf(idol)) {
    const id = worn[c.key];
    if (id == null) continue;
    const item = (c.items || []).find((i) => i && i.id === id);
    if (!item?.image?.url) continue;
    const o = offsets[item.id] || item.offset || {};
    layers.push({ key: c.key, category: c, item, url: item.image.url, x: Number(o.x) || 0, y: Number(o.y) || 0 });
  }
  return layers;
}

/** The offset as a percentage of the canvas: CSS left / top in % so every layer scales together (DressUpRules.OffsetPercent). */
export function offsetPercent(canvas, x, y) {
  return { left: canvas.width > 0 ? (x * 100) / canvas.width : 0, top: canvas.height > 0 ? (y * 100) / canvas.height : 0 };
}

/** Keeps an offset inside ±maxOffset (whole canvas pixels). */
export const clampOffset = (v, max = DEFAULT_LIMITS.maxOffset) => Math.max(-max, Math.min(max, Math.round(Number(v) || 0)));

/** The canvas size can change only while the idol has placeholder art only (else the backend answers 409 CANVAS_LOCKED). */
export function canvasLocked(idol) {
  if (idol?.base && !idol.base.placeholder) return true;
  return categoriesOf(idol).some((c) => (c.items || []).some((i) => !i.placeholder));
}

/** A starting look for the preview: the first ACTIVE item of each category (what a new player sees first). */
export function firstLook(idol) {
  const worn = {};
  for (const c of categoriesOf(idol)) {
    const first = itemsOf(c).find((i) => i.active);
    if (first) worn[c.key] = first.id;
  }
  return worn;
}

export const isFree = (item) => Number(item?.price) <= 0;
export const fmtPrice = (p) => (Number(p) <= 0 ? 'Free' : `${Number(p).toLocaleString()} Sparks`);

// ---------- PNG checks before uploading (the server checks everything again) ----------

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const chunkType = (b, i) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);

/**
 * Reads a PNG's header: { width, height, alpha } where alpha is true (RGBA / grey+alpha, or a tRNS chunk), false (no
 * transparency) or null (could not tell from the bytes read). null when the bytes are not a PNG.
 */
export function readPngInfo(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < 33 || PNG_MAGIC.some((v, i) => b[i] !== v) || chunkType(b, 12) !== 'IHDR') return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const width = dv.getUint32(16); const height = dv.getUint32(20); const colorType = b[25];
  if (!width || !height) return null;
  if (colorType === 4 || colorType === 6) return { width, height, alpha: true };
  // Other colour types are transparent only with a tRNS chunk, which comes before the image data (IDAT).
  let i = 33;
  while (i + 8 <= b.length) {
    const len = dv.getUint32(i); const type = chunkType(b, i + 4);
    if (type === 'tRNS') return { width, height, alpha: true };
    if (type === 'IDAT' || type === 'IEND') return { width, height, alpha: false };
    i += 12 + len;
  }
  return { width, height, alpha: null };
}

const HEAD_BYTES = 1024 * 1024;   // enough for IHDR and the chunks before the image data
async function readHead(file) {
  const part = file.slice ? file.slice(0, HEAD_BYTES) : file;
  if (part.arrayBuffer) return new Uint8Array(await part.arrayBuffer());
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result));
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(part);
  });
}

const extOf = (name = '') => (/\.([^.]+)$/.exec(name)?.[1] || '').toLowerCase();
export const fmtSize = (bytes) => {
  const b = Number(bytes);
  if (!Number.isFinite(b) || b < 0) return '—';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
};
const dims = (c) => `${c.width}×${c.height}`;

/** Quick checks without reading the file (type, empty, size). null = fine so far. */
export function pngFileError(file, limits = DEFAULT_LIMITS) {
  if (!file) return 'Choose a PNG image.';
  if (extOf(file.name) !== 'png') return 'Only PNG images can be uploaded (export the artwork as .png).';
  if (!file.size) return 'This file is empty.';
  if (file.size > limits.maxBytes) return `This image is ${fmtSize(file.size)}: the limit is ${limits.maxMb} MB.`;
  return null;
}

/**
 * Full check of a chosen PNG against the idol canvas: { error, info }. error is a sentence (or null);
 * requireAlpha for items (the base may be opaque).
 */
export async function checkPng(file, canvas, { requireAlpha = true, limits = DEFAULT_LIMITS } = {}) {
  const quick = pngFileError(file, limits);
  if (quick) return { error: quick, info: null };
  let info = null;
  try { info = readPngInfo(await readHead(file)); } catch { /* unreadable here: the server decides */ return { error: null, info: null }; }
  if (!info) return { error: 'This file is not a valid PNG image. It may be damaged, or renamed from another format.', info: null };
  if (info.width !== canvas.width || info.height !== canvas.height) {
    return { error: `This image is ${dims(info)} pixels: it must be exactly ${dims(canvas)} (the idol canvas).`, info };
  }
  if (requireAlpha && info.alpha === false) {
    return { error: 'This PNG has no transparency. Export it as a transparent PNG (with an alpha channel) so the idol shows through.', info };
  }
  return { error: null, info };
}

/** A clear sentence for an error from the server. */
export function errorMessage(e, { limits = DEFAULT_LIMITS, canvas } = {}) {
  const d = e?.details || {};
  switch (e?.code) {
    case 'IMAGE_SIZE_MISMATCH': {
      const want = d.expected || canvas;
      return d.width && want ? `This image is ${d.width}×${d.height} pixels: it must be exactly ${dims(want)} (the idol canvas).` : (e.message || 'The image is not the canvas size.');
    }
    case 'IMAGE_NO_ALPHA': return 'This PNG has no transparency. Export it as a transparent PNG (with an alpha channel) so the idol shows through.';
    case 'IMAGE_INVALID': return 'This file is not a valid PNG image. It may be damaged, or renamed from another format.';
    case 'FILE_TYPE_NOT_ALLOWED': return 'Only PNG images can be uploaded (export the artwork as .png).';
    case 'FILE_REQUIRED': return 'Choose a PNG image.';
    case 'FILE_TOO_LARGE': return `This image is larger than ${limits.maxMb} MB. Export it smaller (for example with more PNG compression).`;
    case 'CANVAS_LOCKED': return 'The canvas size is locked: real artwork has been uploaded for this idol and would no longer fit.';
    case 'FREE_ITEM_PRICE_LOCKED': return 'A free item cannot be given a price (every profile already owns it). Add a new item with the price instead.';
    case 'ROLE_FORBIDDEN': return 'Only a Full Admin can change prices and the canvas size.';
    case 'ORDER_INVALID': return 'The list changed on the server meanwhile. Refresh and try again.';
    default: return e?.message || String(e);
  }
}

/** Moves entry i of a list by delta (−1 up / +1 down); returns a new list. */
export function move(list, i, delta) {
  const j = i + delta;
  if (j < 0 || j >= list.length) return list;
  const next = list.slice();
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

export const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
