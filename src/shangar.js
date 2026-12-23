// Helpers for the Thakorji Shangar page (Dress Up → Thakorji Shangar; backend /admin/dressup/thakorji-shangar,
// client request Dec 2026). The items come from the app catalogue and are known only by their stable catalog key
// <group>:<slug> (backend docs/thakorji-shangar-keys.md); the artwork stays in the app. The thumbnails shown here are
// built from the app's atlases by scripts/build-shangar-thumbs.mjs into public/shangar-thumbs/<group>/<slug>.png.

export { fmtPrice, isFree } from './dressup';

export const NAME_MAX = 80;
export const DEFAULT_MAX_PRICE = 1000000;

const BASE = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
export const THUMB_PLACEHOLDER = `${BASE}shangar-thumbs/placeholder.png`;

/** "head:red-dots" → /shangar-thumbs/head/red-dots.png (null for a key that is not <group>:<slug>). */
export function thumbUrl(catalogKey) {
  const m = /^([a-z]{1,20}):([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(catalogKey || '');
  return m ? `${BASE}shangar-thumbs/${m[1]}/${m[2]}.png` : null;
}

/** A group's items in the app's order: sortOrder, then id. */
export function itemsOf(group) {
  return (group?.items || []).slice().sort((a, b) => (a.sortOrder - b.sortOrder) || (a.id - b.id));
}

/** The category a group belongs to (its lock), and the other groups that share it. */
export function categoryOf(data, group) {
  return (data?.categories || []).find((c) => c.key === group?.category) || null;
}
export function siblingsOf(data, group) {
  return (data?.groups || []).filter((g) => g.category === group?.category && g.key !== group?.key);
}

const norm = (s) => (s || '').toString().toLocaleLowerCase().normalize('NFC').trim();

/** Items of every group whose English / Gujarati name (or catalog key) contains the query; [{ group, item }]. */
export function searchItems(data, query) {
  const q = norm(query);
  if (!q) return [];
  const out = [];
  for (const g of data?.groups || []) {
    for (const it of itemsOf(g)) {
      if (norm(it.name?.en).includes(q) || norm(it.name?.gu).includes(q) || norm(it.catalogKey).includes(q)) out.push({ group: g, item: it });
    }
  }
  return out;
}

/**
 * The sortOrder changes that move item i of a group by delta (−1 up / +1 down): the new list is numbered 1…n and
 * only the items whose number changes are sent. [] when the move is past either end.
 */
export function reorderPatches(items, i, delta) {
  const j = i + delta;
  if (j < 0 || j >= items.length) return [];
  const next = items.slice();
  [next[i], next[j]] = [next[j], next[i]];
  return next.map((it, k) => ({ catalogKey: it.catalogKey, sortOrder: k + 1, from: it.sortOrder })).filter((p) => p.sortOrder !== p.from)
    .map(({ catalogKey, sortOrder }) => ({ catalogKey, sortOrder }));
}

/** A price typed by the admin: a whole number from 0 to max, or null. */
export function parsePrice(v, max = DEFAULT_MAX_PRICE) {
  const s = String(v ?? '').trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n <= max ? n : null;
}

/** A clear sentence for an error from the server. */
export function errorMessage(e) {
  switch (e?.code) {
    case 'ROLE_FORBIDDEN': return 'Only a Full Admin can change prices and lock or unlock a group.';
    case 'ITEM_NOT_FOUND': return 'This item is no longer on the server. Refresh the page.';
    case 'CATEGORY_NOT_FOUND': return 'This category is no longer on the server. Refresh the page.';
    case 'NETWORK': return e.message;
    default: return e?.message || String(e);
  }
}
