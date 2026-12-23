import { useEffect, useMemo, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { adminApi } from '../api';
import { useAuth } from '../auth';
import { EmptyRow, Err, Modal, PageHead, RefreshButton, useAction, useToast } from '../components/ui';
import { Icon } from '../components/icons';
import {
  categoryOf, DEFAULT_MAX_PRICE, errorMessage, fmtPrice, itemsOf, NAME_MAX, parsePrice, reorderPatches, searchItems, siblingsOf, thumbUrl,
} from '../shangar';

// Dress Up → Thakorji Shangar (client request Dec 2026; backend /admin/dressup/thakorji-shangar). The 108 items come from the
// app catalogue (the artwork stays in the app); here they get names, a price, Active and an order. Full Admin + Content
// Editor edit names, Active and order; the price and the lock of a group are Full Admin only (the backend enforces it too:
// 403 ROLE_FORBIDDEN). The lock is stored per category, so groups that share a category (Mukut + Kalgi …) lock together.

// Raise a readable sentence for a server error.
const call = async (fn) => { try { return await fn(); } catch (e) { throw new Error(errorMessage(e)); } };

export function DressUpTabs() {
  const link = ({ isActive }) => (isActive ? 'active' : undefined);
  return (
    <nav className="sub-tabs" aria-label="Dress Up sections">
      <NavLink to="/dressup" end className={link}>Idols &amp; image items</NavLink>
      <NavLink to="/dressup/thakorji-shangar" className={link}>Thakorji Shangar</NavLink>
    </nav>
  );
}

export default function ThakorjiShangar() {
  const { isFull } = useAuth();
  const [data, setData] = useState(null);
  const [groupKey, setGroupKey] = useState(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [dialog, setDialog] = useState(null);   // null | { kind: 'names', item } | { kind: 'price', items } | { kind: 'unlock', group }
  const loader = useAction();
  const act = useAction();
  const toast = useToast();
  const load = () => loader.run(() => call(async () => {
    const d = await adminApi.shangar();
    setData(d);
    setGroupKey((k) => (k && d.groups.some((g) => g.key === k) ? k : d.groups[0]?.key ?? null));
  }));
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const maxPrice = data?.limits?.maxPrice ?? DEFAULT_MAX_PRICE;
  const group = data?.groups.find((g) => g.key === groupKey) || null;
  const results = useMemo(() => searchItems(data, query), [data, query]);
  const searching = query.trim() !== '';
  const allItems = useMemo(() => (data?.groups || []).flatMap((g) => g.items), [data]);
  const selectedItems = allItems.filter((it) => selected.has(it.catalogKey));

  // Merge what the server answered into the page, without a full reload.
  const mergeItem = (item) => setData((d) => ({ ...d, groups: d.groups.map((g) => ({ ...g, items: g.items.map((it) => (it.catalogKey === item.catalogKey ? { ...it, ...item } : it)) })) }));
  const mergeCategory = (cat) => setData((d) => ({ ...d, categories: d.categories.map((c) => (c.key === cat.key ? { ...c, ...cat } : c)) }));
  const close = () => setDialog(null);
  const toggleSelect = (keys, on) => setSelected((s) => { const n = new Set(s); keys.forEach((k) => (on ? n.add(k) : n.delete(k))); return n; });

  const setActive = (it, active) => act.run(() => call(async () => {
    const r = await adminApi.updateShangarItem(it.catalogKey, { active });
    mergeItem(r.item);
    toast.show(active ? `“${it.name.en}” is active: offered in the app` : `“${it.name.en}” is inactive: no longer offered in the app`);
  }));
  const moveItem = (g, i, delta) => act.run(() => call(async () => {
    for (const p of reorderPatches(itemsOf(g), i, delta)) {
      const r = await adminApi.updateShangarItem(p.catalogKey, { sortOrder: p.sortOrder });
      mergeItem(r.item);
    }
    toast.show(`Order of ${g.name.en} saved`);
  }));
  const setLock = (g, locked) => act.run(() => call(async () => {
    const r = await adminApi.setShangarCategoryLock(g.category, locked);
    mergeCategory(r.category);
    setDialog(null);
    toast.show(locked ? `${g.name.en} locked: users cannot use it in the app` : `${g.name.en} unlocked: users can use it in the app`);
  }));

  return (
    <div className="page">
      <PageHead title="Dress Up" subtitle="Thakorji Shangar: the items of the app's Shangar screen. Names, price, Active and order per item; the artwork stays in the app.">
        <RefreshButton loading={loader.busy} onClick={load} />
      </PageHead>
      <DressUpTabs />
      {loader.error && <Err error={loader.error} />}
      {!data && !loader.error && <p className="muted" role="status">Loading…</p>}
      {data && data.idolActive === false && <p className="notice warn" role="status">Thakorji is hidden in the app (Idols &amp; image items), so none of these items are shown there now.</p>}

      {data && <>
        <div className="toolbar shangar-search">
          <div className="search">
            <Icon name="search" size={16} />
            <input type="search" aria-label="Search items by name in all groups" placeholder="Search all groups by English or Gujarati name"
              value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          {searching && <button type="button" className="btn-secondary" onClick={() => setQuery('')}>Clear search</button>}
        </div>

        {!searching && (
          <div className="tabs card-tabs" role="group" aria-label="Group">
            {data.groups.map((g) => (
              <button key={g.key} type="button" aria-pressed={g.key === groupKey} onClick={() => setGroupKey(g.key)}>
                {g.name.en}{g.name.gu && <span className="muted" lang="gu"> · {g.name.gu}</span>}
                {categoryOf(data, g)?.locked && <span className="tab-lock" title="Locked"><Icon name="lock" size={12} /><span className="sr-only"> (locked)</span></span>}
                <span className="count muted">{g.items.length}</span>
              </button>
            ))}
          </div>
        )}

        {act.error && <Err error={act.error} />}

        {isFull && selected.size > 0 && (
          <div className="bulk-bar card" role="region" aria-label="Bulk actions">
            <b>{selected.size} selected</b>
            <button type="button" className="btn-sm" onClick={() => setDialog({ kind: 'price', items: selectedItems })}><Icon name="spark" size={16} />Set price…</button>
            <button type="button" className="btn-secondary btn-sm" onClick={() => setSelected(new Set())}>Clear selection</button>
          </div>
        )}

        {searching
          ? <ItemsTable title="Search results" subtitle={`${results.length} item${results.length === 1 ? '' : 's'} match “${query.trim()}” in all groups`}
            rows={results} showGroup isFull={isFull} busy={act.busy} selected={selected} onSelect={toggleSelect}
            onEdit={(it) => setDialog({ kind: 'names', item: it })} onPrice={(it) => setDialog({ kind: 'price', items: [it] })} onActive={setActive}
            empty={`No item matches “${query.trim()}”.`} />
          : group && (
            <ItemsTable key={group.key} title={group.name.en} titleGu={group.name.gu} group={group}
              subtitle={`${group.items.length} item${group.items.length === 1 ? '' : 's'} · ${group.items.filter((i) => i.active).length} active · category ${categoryOf(data, group)?.name.en || group.category}`}
              head={<LockControl group={group} category={categoryOf(data, group)} siblings={siblingsOf(data, group)} isFull={isFull} busy={act.busy}
                onLock={() => setLock(group, true)} onUnlock={() => setDialog({ kind: 'unlock', group })} />}
              rows={itemsOf(group).map((it) => ({ group, item: it }))} isFull={isFull} busy={act.busy} selected={selected} onSelect={toggleSelect}
              onMove={(i, d) => moveItem(group, i, d)}
              onEdit={(it) => setDialog({ kind: 'names', item: it })} onPrice={(it) => setDialog({ kind: 'price', items: [it] })} onActive={setActive}
              empty="No items in this group." />
          )}
      </>}

      {dialog?.kind === 'names' && <NamesDialog item={dialog.item} onClose={close} onSaved={(item) => { mergeItem(item); close(); toast.show(`Names of “${item.name.en}” saved`); }} />}
      {dialog?.kind === 'price' && <PriceDialog items={dialog.items} maxPrice={maxPrice} onClose={close} onSaved={mergeItem}
        onDone={(msg) => { close(); if (dialog.items.length > 1) setSelected(new Set()); toast.show(msg); }} />}
      {dialog?.kind === 'unlock' && <UnlockDialog group={dialog.group} category={categoryOf(data, dialog.group)} siblings={siblingsOf(data, dialog.group)}
        busy={act.busy} error={act.error} onClose={close} onConfirm={() => setLock(dialog.group, false)} />}
      {toast.element}
    </div>
  );
}

// ---------- group lock ----------

function LockControl({ group, category, siblings, isFull, busy, onLock, onUnlock }) {
  const locked = !!category?.locked;
  const shared = siblings.length > 0
    ? <span className="hint">Shared with {siblings.map((s) => s.name.en).join(', ')} (one lock for the {category?.name.en || group.category} category).</span> : null;
  if (!isFull) {
    return (
      <div className="lock-control">
        {locked ? <span className="pill muted"><Icon name="lock" size={12} />Locked</span> : <span className="pill ok">Unlocked</span>}
        <span className="hint">Only a Full Admin can lock or unlock a group.</span>
        {shared}
      </div>
    );
  }
  return (
    <div className="lock-control">
      <label className="switch">
        <input type="checkbox" role="switch" aria-label={`${group.name.en} unlocked`} checked={!locked} disabled={busy}
          onChange={(e) => (e.target.checked ? onUnlock() : onLock())} />
        <span className="switch-track" aria-hidden="true" />
        <span>{locked ? <><Icon name="lock" size={14} /> Locked</> : 'Unlocked'}</span>
      </label>
      <span className="hint">{locked ? 'Users cannot buy or use these items in the app.' : 'Users can buy and use these items in the app.'}</span>
      {shared}
    </div>
  );
}

function UnlockDialog({ group, category, siblings, busy, error, onClose, onConfirm }) {
  return (
    <Modal title={`Unlock ${group.name.en}?`} onClose={() => { if (!busy) onClose(); }}>
      <p>Users will be able to use this group in the app.</p>
      {siblings.length > 0 && <p className="hint">This also unlocks {siblings.map((s) => s.name.en).join(', ')}: they share the {category?.name.en || group.category} category.</p>}
      <p className="muted">Recorded in the audit log.</p>
      <Err error={error} />
      <div className="modal-foot">
        <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" onClick={onConfirm} disabled={busy}>{busy && <span className="spinner" aria-hidden="true" />}{busy ? 'Unlocking…' : 'Unlock'}</button>
      </div>
    </Modal>
  );
}

// ---------- items ----------

export function Thumb({ catalogKey }) {
  const src = thumbUrl(catalogKey);
  const [failed, setFailed] = useState(!src);
  return (
    <div className="dress-thumb shangar-thumb">
      {failed
        ? <span className="thumb-missing" role="img" aria-label="No picture"><Icon name="shirt" size={20} /></span>
        : <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} />}
    </div>
  );
}

function ItemsTable({ title, titleGu, subtitle, head, group, rows, showGroup, isFull, busy, selected, onSelect, onMove, onEdit, onPrice, onActive, empty }) {
  const keys = rows.map((r) => r.item.catalogKey);
  const allOn = keys.length > 0 && keys.every((k) => selected.has(k));
  const cols = 6 + (isFull ? 1 : 0) + (showGroup ? 1 : 0) + (onMove ? 1 : 0);
  return (
    <section className="card flush" aria-label={`${title} items`}>
      <div className="card-head">
        <div><h3>{title} {titleGu && <span className="muted" lang="gu">· {titleGu}</span>}</h3><p className="muted">{subtitle}</p></div>
        {head}
      </div>
      <div className="table-scroll">
        <table aria-label={`${title} items`} className="shangar-table">
          <thead><tr>
            {isFull && <th className="check-col"><input type="checkbox" aria-label={group ? `Select all in ${group.name.en}` : 'Select all results'} checked={allOn}
              disabled={keys.length === 0} onChange={(e) => onSelect(keys, e.target.checked)} /></th>}
            <th>Picture</th><th>English name</th><th>Gujarati name</th>{showGroup && <th>Group</th>}<th className="num">Price</th><th>Active</th>
            {onMove && <th>Order</th>}<th className="num">Actions</th>
          </tr></thead>
          <tbody>
            {rows.length === 0 && <EmptyRow cols={cols}>{empty}</EmptyRow>}
            {rows.map(({ group: g, item: it }, i) => (
              <tr key={it.catalogKey} className={selected.has(it.catalogKey) ? 'selected' : undefined}>
                {isFull && <td className="check-col"><input type="checkbox" aria-label={`Select ${it.name.en}`} checked={selected.has(it.catalogKey)} onChange={(e) => onSelect([it.catalogKey], e.target.checked)} /></td>}
                <td><Thumb catalogKey={it.catalogKey} /></td>
                <td><div className="cell-main">{it.name.en}</div><div className="cell-sub"><code>{it.catalogKey}</code></div></td>
                <td>{it.name.gu ? <span lang="gu">{it.name.gu}</span> : <span className="muted">Not set</span>}</td>
                {showGroup && <td>{g.name.en}</td>}
                <td className="num">
                  <div>{fmtPrice(it.price)}</div>
                  {it.ownedCount > 0 && <div className="cell-sub">Bought by {it.ownedCount.toLocaleString()}</div>}
                  {isFull && <button type="button" className="link" disabled={busy} onClick={() => onPrice(it)} aria-label={`Change price of ${it.name.en}`}>Change</button>}
                </td>
                <td>
                  <label className="switch">
                    <input type="checkbox" role="switch" aria-label={`${it.name.en} active`} checked={!!it.active} disabled={busy} onChange={(e) => onActive(it, e.target.checked)} />
                    <span className="switch-track" aria-hidden="true" />
                    <span className="sr-only">{it.active ? 'Active' : 'Inactive'}</span>
                  </label>
                </td>
                {onMove && <td>
                  <div className="order-btns">
                    <button type="button" className="btn-secondary icon-btn btn-sm" disabled={busy || i === 0} onClick={() => onMove(i, -1)} aria-label={`Move ${it.name.en} up`}><span aria-hidden="true">↑</span></button>
                    <button type="button" className="btn-secondary icon-btn btn-sm" disabled={busy || i === rows.length - 1} onClick={() => onMove(i, 1)} aria-label={`Move ${it.name.en} down`}><span aria-hidden="true">↓</span></button>
                  </div>
                </td>}
                <td className="num"><button type="button" className="link" onClick={() => onEdit(it)} aria-label={`Edit names of ${it.name.en}`}><Icon name="edit" size={16} />Names</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function NamesDialog({ item, onClose, onSaved }) {
  const [en, setEn] = useState(item.name.en); const [gu, setGu] = useState(item.name.gu || '');
  const { busy, error, run } = useAction();
  const patch = { ...(en.trim() !== item.name.en ? { nameEn: en.trim() } : {}), ...(gu.trim() !== (item.name.gu || '') ? { nameGu: gu.trim() || null } : {}) };
  const changed = Object.keys(patch).length > 0;
  const submit = (e) => {
    e.preventDefault();
    if (!en.trim() || !changed) return;
    run(() => call(async () => { const r = await adminApi.updateShangarItem(item.catalogKey, patch); onSaved(r.item); }));
  };
  return (
    <Modal title={`Names of “${item.name.en}”`} onClose={() => { if (!busy) onClose(); }}>
      <form onSubmit={submit} noValidate>
        <label>English name
          <input value={en} onChange={(e) => setEn(e.target.value)} maxLength={NAME_MAX} disabled={busy} aria-invalid={!en.trim() || undefined} />
          {!en.trim() && <span className="field-error" role="alert">English name is required.</span>}
        </label>
        <label>Gujarati name (optional)
          <input lang="gu" value={gu} onChange={(e) => setGu(e.target.value)} maxLength={NAME_MAX} disabled={busy} />
          <span className="hint">Empty: the app shows the English name.</span>
        </label>
        <p className="hint">The catalog key <code>{item.catalogKey}</code> stays the same, so purchases and saved looks are not affected.</p>
        <Err error={error} />
        <div className="modal-foot">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" disabled={busy || !en.trim() || !changed}>{busy ? 'Saving…' : 'Save names'}</button>
        </div>
      </form>
    </Modal>
  );
}

// One price for one or several items (Full Admin). Only items whose price changes are sent, one by one; a partial failure
// says which items were saved and which were not.
function PriceDialog({ items, maxPrice, onClose, onSaved, onDone }) {
  const one = items.length === 1;
  const [value, setValue] = useState(one ? String(items[0].price) : '');
  const { busy, error, run } = useAction();
  const price = parsePrice(value, maxPrice);
  const todo = price == null ? [] : items.filter((it) => Number(it.price) !== price);
  const gettingPrice = price > 0 ? todo.filter((it) => Number(it.price) <= 0).length : 0;
  const submit = (e) => {
    e.preventDefault();
    if (price == null || todo.length === 0) return;
    run(async () => {
      const failed = [];
      for (const it of todo) {
        try { const r = await adminApi.updateShangarItem(it.catalogKey, { price }); onSaved(r.item); } catch (err) { failed.push(`${it.name.en}: ${errorMessage(err)}`); }
      }
      if (failed.length) {
        const ok = todo.length - failed.length;
        throw new Error(`${ok ? `Saved for ${ok} of ${todo.length} items. ` : ''}Not saved: ${failed.join('; ')}`);
      }
      onDone(one ? `“${items[0].name.en}” is now ${fmtPrice(price)}` : `Price set to ${fmtPrice(price)} for ${todo.length} item${todo.length === 1 ? '' : 's'}`);
    });
  };
  return (
    <Modal title={one ? `Price of “${items[0].name.en}”` : `Set the price of ${items.length} items`} onClose={() => { if (!busy) onClose(); }}>
      <form onSubmit={submit} noValidate>
        {!one && <p className="hint">{items.map((it) => it.name.en).join(', ')}</p>}
        <label>Price (Sparks)
          <input inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value.trim())} disabled={busy} aria-invalid={(value !== '' && price == null) || undefined} />
          {value !== '' && price == null
            ? <span className="field-error" role="alert">A whole number from 0 to {maxPrice.toLocaleString()}.</span>
            : <span className="hint">0 = Free: every profile owns it.</span>}
        </label>
        {gettingPrice > 0 && <p className="notice warn">{one ? 'This item is Free now.' : `${gettingPrice} of these items are Free now.`} With a price, profiles that did not buy it will need to buy it.</p>}
        {price != null && todo.length === 0 && <p className="hint" role="status">{one ? 'This is the current price.' : 'All selected items already have this price.'}</p>}
        {price != null && !one && todo.length > 0 && todo.length < items.length && <p className="hint">{items.length - todo.length} already have this price and are left as they are.</p>}
        <Err error={error} />
        <div className="modal-foot">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" disabled={busy || price == null || todo.length === 0}>{busy ? 'Saving…' : 'Save price'}</button>
        </div>
      </form>
    </Modal>
  );
}
