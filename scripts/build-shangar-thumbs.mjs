#!/usr/bin/env node
// Builds one small thumbnail per Thakorji Shangar item for the Admin Panel (Dress Up → Thakorji Shangar).
//
// The artwork lives only in the app (sprite atlases). This script reads
//   - the atlas PNGs from  <app>/Assets/_Project/UI/Resources/Art/shangar/
//   - the crop rectangles from <app>/Assets/_Project/Scripts/Core/ThakorjiShangarCatalog.cs (the `crops` table, `sceneX`)
// and writes public/shangar-thumbs/<group>/<slug>.png (longest side at most 160 px), named by the stable catalog key
// <group>:<slug> (backend docs/thakorji-shangar-keys.md). Which crop each item uses is decided by code in the C# file,
// so that mapping is mirrored below (keep it in step if the app's catalogue changes). An item without a crop or atlas
// gets a neutral placeholder and is listed at the end.
//
// Usage: node scripts/build-shangar-thumbs.mjs [--app <path to satsang-spark-app>] [--keys <path to thakorji-shangar-keys.md>]
// No dependencies: PNG decode / encode with node:zlib (8-bit, non-interlaced RGB / RGBA, which is what the atlases are).

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const APP = path.resolve(arg('--app', process.env.SATSANG_APP_DIR || path.join(ROOT, '..', 'satsang-app-abhinav')));
const KEYS_DOC = path.resolve(arg('--keys', path.join(ROOT, '..', 'satsang-backend-abhinav', 'docs', 'thakorji-shangar-keys.md')));
const ART = path.join(APP, 'Assets', '_Project', 'UI', 'Resources', 'Art', 'shangar');
const CATALOG = path.join(APP, 'Assets', '_Project', 'Scripts', 'Core', 'ThakorjiShangarCatalog.cs');
const OUT = path.join(ROOT, 'public', 'shangar-thumbs');
const MAX = 160;

export const slugOf = (en) => en.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

// ---------- read the crop rectangles from the C# catalogue ----------

export function parseCatalog(src) {
  const crops = {};
  const block = /\["([a-z-]+)"\]\s*=\s*new\[\]\s*\{([^}]*)\}/g;
  let m;
  while ((m = block.exec(src))) {
    const rects = [...m[2].matchAll(/R\((\d+),\s*(\d+),\s*(\d+),\s*(\d+)\)/g)].map((r) => ({ x: +r[1], y: +r[2], w: +r[3], h: +r[4] }));
    if (rects.length) crops[m[1]] = rects;
  }
  const sx = /sceneX\s*=\s*new\[\]\s*\{([^}]*)\}/.exec(src);
  const sceneX = sx ? sx[1].split(',').map((s) => Number(s.trim())).filter(Number.isFinite) : null;
  return { crops, sceneX };
}

// ---------- which crop each item uses (mirrors the static constructor of ThakorjiShangarCatalog.cs) ----------

export function buildItems({ crops, sceneX }) {
  const items = [];
  const crop = (sheetKey, i) => crops[sheetKey]?.[i] || null;
  const add = (group, en, sheetKey, i, icon) => items.push({ group, en, sheet: `tk-${sheetKey}`, rect: icon || crop(sheetKey, i) });

  const designs = ['Suvarna', 'Ruby', 'Lotus', 'Rose', 'Sky', 'Kesar', 'White', 'Mayur', 'Violet', 'Red dots', 'Emerald', 'Saffron', 'Kutch', 'Patola', 'Pearl'];
  const sheets = ['royal', 'festive', 'silk', 'bandhej', 'regalia'];
  for (let i = 0; i < designs.length; i++) {
    const sheet = sheets[Math.floor(i / 3)]; const col = i % 3;
    const crownSheet = i < 6 ? 'mukuts' : i < 12 ? 'bandhani-mukuts' : 'regalia';
    add('head', designs[i], crownSheet, i % 6);
    if (i < 6) add('top', designs[i], sheet, col + 3); else add('top', designs[i], 'tunics', i - 6);
    add('skirt', designs[i], sheet, col + 6);
    if (i < 9) add('lengha', designs[i], 'churidar', i);
  }
  [designs[0], designs[1], designs[3]].forEach((en, i) => add('khes', en, 'drapes', i));
  [designs[1], designs[10], 'Blue'].forEach((en, i) => add('gadi', en, 'drapes', 6 + i));
  add('jewelry', 'Hathphool', 'extras', 5);
  ['Gold belt', 'Turquoise belt', 'Pink belt'].forEach((en, i) => add('jewelry', en, 'drapes', 3 + i));
  add('kalgi', 'Peacock', 'extras', 3);
  add('kalgi', 'Fan', 'extras', 4);
  ['Sun', 'Ruby', 'Turquoise'].forEach((en, i) => add('haar', en, 'ornaments', i));
  ['Pearls', 'Emerald', 'Ruby pearls'].forEach((en, i) => add('haar', en, 'gems', 3 + i));
  ['Rose & jasmine', 'Marigold', 'Lotus'].forEach((en, i) => add('flowers', en, 'ornaments', 3 + i));
  ['Jasmine', 'Rose', 'Mixed'].forEach((en, i) => add('flowers', en, 'offerings', i));
  [designs[0], designs[1], 'Turquoise', designs[6], designs[2], designs[3]].forEach((en, i) => add('shoes', en, 'mojaris', i));
  ['Jhumka', 'Mayur', 'Lotus'].forEach((en, i) => add('earrings', en, 'extras', i));
  ['Ruby', 'Jasmine', 'Rose'].forEach((en, i) => add('earrings', en, 'gems', 6 + i));
  // Staffs: the icon is the top 340 px of the staff (IconCrop in the C# file).
  const staff = (en, i) => { const c = crop('staffs', i); add('hand', en, 'staffs', i, c && { ...c, h: Math.min(c.h, 340) }); };
  add('hand', 'Rose', 'extras', 6);
  add('hand', 'Lotus', 'extras', 7);
  staff('Gold staff', 0);
  ['Daisy', 'Sunflower', 'Bouquet'].forEach((en, i) => add('hand', en, 'offerings', 3 + i));
  staff('Peacock staff', 1); staff('Silver staff', 2); staff('Ruby staff', 3);
  const scenes = ['Mandir', 'Vrindavan', 'Himalayas', 'Sharad Purnima', 'Waterfall', 'Diwali', 'Emerald', 'Magenta', 'Pink'];
  const sceneSheets = ['scenes', 'darshan', 'velvet'];
  scenes.forEach((en, i) => {
    const rect = i >= 6 ? { x: 14 + 418 * (i % 3), y: 0, w: 390, h: 1254 } : (sceneX?.[i] != null ? { x: sceneX[i], y: 0, w: 529, h: 941 } : null);
    items.push({ group: 'scene', en, sheet: sceneSheets[Math.floor(i / 3)], rect });
  });
  return items.map((it) => ({ ...it, slug: slugOf(it.en), key: `${it.group}:${slugOf(it.en)}` }));
}

// ---------- PNG decode / encode ----------

function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let off = 8; let w = 0; let h = 0; let ct = 0; let depth = 0; let interlace = 0; const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off); const type = buf.toString('ascii', off + 4, off + 8); const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; ct = data[9]; interlace = data[12]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (depth !== 8 || interlace !== 0 || (ct !== 2 && ct !== 6)) throw new Error(`unsupported PNG (depth ${depth}, colour type ${ct}, interlace ${interlace})`);
  const bpp = ct === 6 ? 4 : 3; const stride = w * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const px = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(stride); const cur = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]; const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0; const b = prev[i]; const c = i >= bpp ? prev[i - bpp] : 0;
      let v = line[i];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[i] = v & 255;
    }
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      px[o] = cur[x * bpp]; px[o + 1] = cur[x * bpp + 1]; px[o + 2] = cur[x * bpp + 2]; px[o + 3] = bpp === 4 ? cur[x * bpp + 3] : 255;
    }
    prev = Buffer.from(cur);
  }
  return { w, h, px };
}

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

// RGBA encoder with the usual per-row adaptive filter (smallest sum of absolute values) for small files.
export function encodePng({ w, h, px }) {
  const stride = w * 4; const out = Buffer.alloc(h * (stride + 1)); const cand = [0, 1, 2, 3, 4].map(() => Buffer.alloc(stride));
  for (let y = 0; y < h; y++) {
    const row = px.subarray(y * stride, (y + 1) * stride); const up = y ? px.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride);
    let best = 0; let bestSum = Infinity;
    for (let f = 0; f < 5; f++) {
      let sum = 0;
      for (let i = 0; i < stride; i++) {
        const a = i >= 4 ? row[i - 4] : 0; const b = up[i]; const c = i >= 4 ? up[i - 4] : 0;
        let pred = 0;
        if (f === 1) pred = a; else if (f === 2) pred = b; else if (f === 3) pred = (a + b) >> 1;
        else if (f === 4) { const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c); pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        const v = (row[i] - pred) & 255; cand[f][i] = v; sum += v < 128 ? v : 256 - v;
      }
      if (sum < bestSum) { bestSum = sum; best = f; }
    }
    out[y * (stride + 1)] = best; cand[best].copy(out, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(out, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// Crop and shrink with an area (box) filter on premultiplied alpha, so transparent edges do not go dark.
export function cropResize(img, r, max = MAX) {
  const x0 = Math.max(0, r.x); const y0 = Math.max(0, r.y);
  const cw = Math.min(img.w, r.x + r.w) - x0; const ch = Math.min(img.h, r.y + r.h) - y0;
  if (cw <= 0 || ch <= 0) throw new Error('crop outside the atlas');
  const scale = Math.min(1, max / Math.max(cw, ch));
  const w = Math.max(1, Math.round(cw * scale)); const h = Math.max(1, Math.round(ch * scale));
  const px = Buffer.alloc(w * h * 4);
  for (let ty = 0; ty < h; ty++) {
    const sy0 = y0 + (ty * ch) / h; const sy1 = y0 + ((ty + 1) * ch) / h;
    for (let tx = 0; tx < w; tx++) {
      const sx0 = x0 + (tx * cw) / w; const sx1 = x0 + ((tx + 1) * cw) / w;
      let r_ = 0; let g = 0; let b = 0; let a = 0; let area = 0;
      for (let sy = Math.floor(sy0); sy < Math.ceil(sy1); sy++) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
        for (let sx = Math.floor(sx0); sx < Math.ceil(sx1); sx++) {
          const wgt = wy * (Math.min(sx + 1, sx1) - Math.max(sx, sx0)); const o = (sy * img.w + sx) * 4; const al = img.px[o + 3] / 255;
          r_ += img.px[o] * al * wgt; g += img.px[o + 1] * al * wgt; b += img.px[o + 2] * al * wgt; a += al * wgt; area += wgt;
        }
      }
      const o = (ty * w + tx) * 4;
      if (a > 0) { px[o] = Math.round(r_ / a); px[o + 1] = Math.round(g / a); px[o + 2] = Math.round(b / a); }
      px[o + 3] = Math.round((a / area) * 255);
    }
  }
  return { w, h, px };
}

// Neutral placeholder: a light grey tile with a thin border and an X, so it reads as "no picture".
export function placeholder(size = 96) {
  const px = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = (y * size + x) * 4; const edge = x < 2 || y < 2 || x >= size - 2 || y >= size - 2; const diag = Math.abs(x - y) < 2 || Math.abs(x + y - size + 1) < 2;
    const v = edge || diag ? 190 : 228; px[o] = v; px[o + 1] = v; px[o + 2] = v; px[o + 3] = 255;
  }
  return { w: size, h: size, px };
}

function expectedKeys() {
  if (!fs.existsSync(KEYS_DOC)) return null;
  return [...fs.readFileSync(KEYS_DOC, 'utf8').matchAll(/^\| `([a-z]+:[a-z0-9-]+)` \|/gm)].map((m) => m[1]);
}

function main() {
  if (!fs.existsSync(CATALOG)) { console.error(`Catalogue not found: ${CATALOG}\nPass --app <path to the Unity app repo>.`); process.exit(1); }
  const items = buildItems(parseCatalog(fs.readFileSync(CATALOG, 'utf8')));
  const atlases = new Map();
  const atlas = (sheet) => {
    if (!atlases.has(sheet)) {
      const file = path.join(ART, `${sheet}.png`);
      atlases.set(sheet, fs.existsSync(file) ? decodePng(fs.readFileSync(file)) : null);
    }
    return atlases.get(sheet);
  };
  const ph = encodePng(placeholder());
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'placeholder.png'), ph);
  const missing = []; let bytes = 0;
  for (const it of items) {
    const dir = path.join(OUT, it.group); fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${it.slug}.png`);
    const img = atlas(it.sheet);
    let png = ph;
    if (!it.rect) missing.push(`${it.key}: no crop rectangle in the catalogue`);
    else if (!img) missing.push(`${it.key}: atlas ${it.sheet}.png not found`);
    else { try { png = encodePng(cropResize(img, it.rect)); } catch (e) { missing.push(`${it.key}: ${e.message}`); png = ph; } }
    fs.writeFileSync(file, png); bytes += png.length;
  }
  console.log(`${items.length} thumbnails written to ${path.relative(ROOT, OUT)} (${Math.round(bytes / 1024)} KB).`);
  const want = expectedKeys();
  if (want) {
    const have = new Set(items.map((i) => i.key));
    const notBuilt = want.filter((k) => !have.has(k)); const extra = [...have].filter((k) => !want.includes(k));
    if (notBuilt.length) console.log(`Keys in the backend list without a thumbnail: ${notBuilt.join(', ')}`);
    if (extra.length) console.log(`Thumbnails not in the backend key list: ${extra.join(', ')}`);
    if (!notBuilt.length && !extra.length) console.log(`All ${want.length} backend catalog keys match.`);
  }
  if (missing.length) { console.log(`Placeholders used (${missing.length}):`); for (const m of missing) console.log(`  - ${m}`); }
  else console.log('No placeholders needed.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
