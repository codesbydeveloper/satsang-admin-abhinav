import { useEffect, useRef, useState } from 'react';
import { adminApi } from '../api';
import { useAuth } from '../auth';
import { EmptyRow, Err, Modal, PageHead, RefreshButton, useAction, useToast } from '../components/ui';
import { Icon } from '../components/icons';
import {
  ACCEPT, canvasLocked, canvasOf, categoriesOf, checkPng, clampOffset, DEFAULT_LIMITS, errorMessage, firstLook, fmtPrice, fmtSize,
  isFree, itemsOf, layersOf, move, NAME_MAX, offsetPercent, sameList,
} from '../dressup';

// Dress Up (M2 chunk 2.5C; backend 2.5A /admin/dressup; contract 6.1). Full Admin + Content Editor manage images, names,
// order, active and offsets; prices and the canvas size are Full Admin only (the backend enforces it too: 403
// ROLE_FORBIDDEN). Every change is audited (dressup.*). The preview stacks the layers exactly like the app does.

export default function DressUp() {
  const { isFull } = useAuth();
  const [data, setData] = useState(null);
  const [idolKey, setIdolKey] = useState(null);
  const [wornBy, setWornBy] = useState({});          // { [idolKey]: { [categoryKey]: itemId } }
  const [nudge, setNudge] = useState(null);          // null | { item, category, x, y }
  const [dialog, setDialog] = useState(null);        // null | { kind, … }
  const { busy, error, run } = useAction();
  const toast = useToast();
  const load = () => run(async () => {
    const d = await adminApi.dressup();
    setData(d);
    setIdolKey((k) => (k && d.idols.some((i) => i.key === k) ? k : d.idols[0]?.key ?? null));
    setWornBy((w) => Object.fromEntries(d.idols.map((i) => [i.key, w[i.key] ?? firstLook(i)])));
  });
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const limits = data?.limits || DEFAULT_LIMITS;
  const idol = data?.idols.find((i) => i.key === idolKey) || null;
  const worn = (idol && wornBy[idol.key]) || {};
  const setWorn = (cat, id) => setWornBy((w) => {
    const next = { ...(w[idol.key] || {}) };
    if (id == null) delete next[cat]; else next[cat] = id;
    return { ...w, [idol.key]: next };
  });
  const close = () => setDialog(null);
  const done = (msg) => { setDialog(null); setNudge(null); toast.show(msg); load(); };
  const startNudge = (item, category) => { setWorn(category.key, item.id); setNudge({ item, category, x: item.offset?.x || 0, y: item.offset?.y || 0 }); };
  const switchIdol = (k) => { setNudge(null); setIdolKey(k); };

  return (
    <div className="page">
      <PageHead title="Dress Up" subtitle="Thakorji and Krishna: base images, layer order, items, prices and the live preview. The app stacks the base and one item per category, every layer the size of the idol canvas.">
        <RefreshButton loading={busy} onClick={load} />
      </PageHead>
      {error && <Err error={error} />}
      {!data && !error && <p className="muted" role="status">Loading…</p>}

      {data && data.idols.length > 0 && (
        <div className="tabs card-tabs" role="group" aria-label="Idol">
          {data.idols.map((i) => (
            <button key={i.key} type="button" aria-pressed={i.key === idolKey} onClick={() => switchIdol(i.key)}>
              {i.name.en}{i.name.gu && <span className="muted" lang="gu"> · {i.name.gu}</span>}
              {!i.active && <span className="count muted">Hidden</span>}
            </button>
          ))}
        </div>
      )}

      {idol && (
        <div className="dressup-grid">
          <div className="dressup-side">
            <PreviewCard idol={idol} worn={worn} setWorn={setWorn} nudge={nudge} />
            {nudge && <NudgePanel nudge={nudge} limits={limits} onChange={setNudge} onCancel={() => setNudge(null)} onSaved={done} />}
          </div>
          <div className="dressup-main">
            <IdolCard idol={idol} isFull={isFull} onUploadBase={() => setDialog({ kind: 'base' })} onCanvas={() => setDialog({ kind: 'canvas' })} />
            <CategoriesCard key={idol.key} idol={idol} onEdit={(c) => setDialog({ kind: 'category', category: c })} onSaved={done} />
            {categoriesOf(idol).map((c) => (
              <ItemsCard key={`${idol.key}:${c.key}`} idol={idol} category={c} worn={worn} nudging={nudge?.item.id}
                onWear={(it) => setWorn(c.key, worn[c.key] === it.id ? null : it.id)}
                onNudge={(it) => startNudge(it, c)}
                onAdd={() => setDialog({ kind: 'new', category: c })}
                onEdit={(it) => setDialog({ kind: 'edit', item: it })}
                onReplace={(it) => setDialog({ kind: 'replace', item: it })}
                onDelete={(it) => setDialog({ kind: 'delete', item: it })}
                onSaved={done} />
            ))}
          </div>
        </div>
      )}

      {dialog?.kind === 'base' && <ImageDialog mode="base" idol={idol} limits={limits} onClose={close} onDone={done} />}
      {dialog?.kind === 'new' && <ImageDialog mode="new" idol={idol} category={dialog.category} isFull={isFull} limits={limits} onClose={close} onDone={done} />}
      {dialog?.kind === 'replace' && <ImageDialog mode="replace" idol={idol} item={dialog.item} limits={limits} onClose={close} onDone={done} />}
      {dialog?.kind === 'canvas' && <CanvasDialog idol={idol} onClose={close} onSaved={done} />}
      {dialog?.kind === 'category' && <CategoryDialog idol={idol} category={dialog.category} onClose={close} onSaved={done} />}
      {dialog?.kind === 'edit' && <ItemDialog item={dialog.item} isFull={isFull} limits={limits} onClose={close} onSaved={done} />}
      {dialog?.kind === 'delete' && <DeleteItem item={dialog.item} onClose={close} onDone={done} />}
      {toast.element}
    </div>
  );
}

// ---------- preview ----------

// The look drawn exactly like the app: the base, then one item per category in layer order; every layer covers the
// whole canvas and is moved by its offset in % of the canvas (so it scales with the box), clipped to the canvas.
export function Stage({ idol, worn, offsets, label }) {
  const canvas = canvasOf(idol);
  const layers = layersOf(idol, worn, offsets);
  return (
    <div className="dress-stage" style={{ aspectRatio: `${canvas.width} / ${canvas.height}` }} role="group" aria-label={label}>
      {layers.map((l, i) => {
        const p = offsetPercent(canvas, l.x, l.y);
        return <img key={l.key} className="dress-layer" src={l.url} alt={l.item ? l.item.name.en : `${idol.name.en} base`} draggable={false}
          data-layer={i} style={{ left: `${p.left}%`, top: `${p.top}%`, zIndex: i }} />;
      })}
      {!idol.base && layers.length === 0 && <div className="dress-empty muted">No base image yet</div>}
    </div>
  );
}

function PreviewCard({ idol, worn, setWorn, nudge }) {
  const canvas = canvasOf(idol);
  const offsets = nudge ? { [nudge.item.id]: { x: nudge.x, y: nudge.y } } : {};
  const inactive = layersOf(idol, worn).filter((l) => l.item && !l.item.active);
  return (
    <section className="card" aria-label="Live preview">
      <div className="card-head"><div><h3>Live preview</h3><p className="muted">What players see in the app: base + the chosen item per category, offsets applied.</p></div></div>
      <Stage idol={idol} worn={worn} offsets={offsets} label={`Preview of ${idol.name.en}`} />
      <p className="hint">Canvas {canvas.width}×{canvas.height}. Lowest layer first: {['Base', ...categoriesOf(idol).map((c) => c.name.en)].join(' → ')}.</p>
      {inactive.length > 0 && <p className="notice" role="status">Inactive (not offered in the app): {inactive.map((l) => l.item.name.en).join(', ')}.</p>}
      <div className="wear-list">
        {categoriesOf(idol).map((c) => (
          <label key={c.key}>{c.name.en}
            <select value={worn[c.key] ?? ''} disabled={nudge?.category.key === c.key} onChange={(e) => setWorn(c.key, e.target.value ? Number(e.target.value) : null)}>
              <option value="">None</option>
              {itemsOf(c).map((it) => <option key={it.id} value={it.id}>{it.name.en}{it.active ? '' : ' (inactive)'}</option>)}
            </select>
          </label>
        ))}
      </div>
    </section>
  );
}

// Offset nudge: arrows move the item 1 px (10 with the "10 px" step or Shift) in canvas pixels; the preview follows live.
// Save sends only offsetX / offsetY (Full Admin + Content Editor; audited dressup.item_updated).
function NudgePanel({ nudge, limits, onChange, onCancel, onSaved }) {
  const [step, setStep] = useState(1);
  const { busy, error, run } = useAction();
  const { item } = nudge;
  const saved = { x: item.offset?.x || 0, y: item.offset?.y || 0 };
  const changed = nudge.x !== saved.x || nudge.y !== saved.y;
  const max = limits.maxOffset;
  const by = (dx, dy, big) => { const s = big ? 10 : step; onChange({ ...nudge, x: clampOffset(nudge.x + dx * s, max), y: clampOffset(nudge.y + dy * s, max) }); };
  const onKey = (e) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d || e.target.tagName === 'INPUT') return;
    e.preventDefault(); by(d[0], d[1], e.shiftKey);
  };
  const save = () => run(async () => {
    try {
      await adminApi.updateItem(item.id, { ...(nudge.x !== saved.x ? { offsetX: nudge.x } : {}), ...(nudge.y !== saved.y ? { offsetY: nudge.y } : {}) });
    } catch (e) { throw new Error(errorMessage(e, { limits })); }
    onSaved(`Offset of “${item.name.en}” saved`);
  });
  const arrow = (dx, dy, icon, label) => (
    <button type="button" className="btn-secondary icon-btn" onClick={(e) => by(dx, dy, e.shiftKey)} aria-label={label} title={label} disabled={busy}><span aria-hidden="true">{icon}</span></button>
  );
  return (
    <section className="card nudge" aria-label="Offset nudge" onKeyDown={onKey}>
      <div className="card-head"><div><h3>Nudge “{item.name.en}”</h3><p className="muted">Moves this item on every look, in canvas pixels (at most ±{max}). Arrow keys work too; Shift = 10 px.</p></div></div>
      <div className="nudge-row">
        <div className="nudge-pad" role="group" aria-label="Move">
          <span />{arrow(0, -1, '↑', 'Move up')}<span />
          {arrow(-1, 0, '←', 'Move left')}{arrow(0, 0, '·', 'Stay')}{arrow(1, 0, '→', 'Move right')}
          <span />{arrow(0, 1, '↓', 'Move down')}<span />
        </div>
        <div className="nudge-fields">
          <label>X (right +)<input type="number" min={-max} max={max} value={nudge.x} disabled={busy} onChange={(e) => onChange({ ...nudge, x: clampOffset(e.target.value, max) })} /></label>
          <label>Y (down +)<input type="number" min={-max} max={max} value={nudge.y} disabled={busy} onChange={(e) => onChange({ ...nudge, y: clampOffset(e.target.value, max) })} /></label>
          <div className="segmented" role="group" aria-label="Step">
            {[1, 10].map((s) => <button key={s} type="button" aria-pressed={step === s} onClick={() => setStep(s)}>{s} px</button>)}
          </div>
        </div>
      </div>
      <p className="muted" role="status">Saved: {saved.x}, {saved.y}{changed ? ` · now: ${nudge.x}, ${nudge.y} (not saved)` : ''}</p>
      <Err error={error} />
      <div className="row">
        <button type="button" onClick={save} disabled={!changed || busy}>{busy && <span className="spinner" aria-hidden="true" />}<Icon name="check" size={16} />{busy ? 'Saving…' : 'Save offset'}</button>
        <button type="button" className="btn-secondary" disabled={busy || (nudge.x === 0 && nudge.y === 0)} onClick={() => onChange({ ...nudge, x: 0, y: 0 })}>Set to 0, 0</button>
        {changed && <button type="button" className="btn-secondary" disabled={busy} onClick={() => onChange({ ...nudge, ...saved })}>Undo</button>}
        <button type="button" className="btn-secondary" disabled={busy} onClick={onCancel}>Close</button>
      </div>
    </section>
  );
}

// ---------- idol: base image + canvas ----------

function IdolCard({ idol, isFull, onUploadBase, onCanvas }) {
  const canvas = canvasOf(idol);
  const locked = canvasLocked(idol);
  return (
    <section className="card" aria-label={`${idol.name.en} base and canvas`}>
      <div className="card-head"><div><h3>{idol.name.en}: base image and canvas</h3>
        <p className="muted">The base image is drawn first, under every item. It must be exactly the canvas size.</p></div></div>
      <div className="idol-row">
        <div className="dress-thumb lg">{idol.base ? <img src={idol.base.thumbnail?.url || idol.base.url} alt={`${idol.name.en} base`} /> : <span className="muted">No base</span>}</div>
        <div>
          <div className="cell-main">Base image {idol.base?.placeholder && <span className="pill warn">Placeholder</span>}{!idol.base && <span className="pill muted">None</span>}</div>
          <div className="cell-sub">{idol.base ? `Version ${idol.base.version}` : 'The app shows only the items until a base is uploaded.'}</div>
          <div className="row"><button type="button" className={idol.base ? 'btn-secondary' : undefined} onClick={onUploadBase}>
            <Icon name={idol.base ? 'refresh' : 'plus'} size={16} />{idol.base ? 'Replace base image' : 'Upload base image'}</button></div>
        </div>
        <div>
          <div className="cell-main">Canvas {canvas.width}×{canvas.height} px {locked && <span className="pill muted"><Icon name="lock" size={12} />Locked</span>}</div>
          <div className="cell-sub">
            {locked ? 'Locked: real artwork is uploaded for this idol and would no longer fit.'
              : isFull ? 'Can change while this idol has placeholder art only (the placeholders are redrawn).' : 'Only a Full Admin can change the canvas size.'}
          </div>
          {isFull && !locked && <div className="row"><button type="button" className="btn-secondary" onClick={onCanvas}><Icon name="edit" size={16} />Change canvas size</button></div>}
        </div>
      </div>
    </section>
  );
}

function CanvasDialog({ idol, onClose, onSaved }) {
  const c = canvasOf(idol);
  const [w, setW] = useState(String(c.width)); const [h, setH] = useState(String(c.height));
  const { busy, error, run } = useAction();
  const ok = (v) => /^\d+$/.test(v) && Number(v) >= 64 && Number(v) <= 4096;
  const valid = ok(w) && ok(h);
  const changed = Number(w) !== c.width || Number(h) !== c.height;
  const save = (e) => {
    e.preventDefault();
    if (!valid || !changed) return;
    run(async () => {
      try { await adminApi.updateIdol(idol.key, { canvasWidth: Number(w), canvasHeight: Number(h) }); } catch (err) { throw new Error(errorMessage(err)); }
      onSaved(`Canvas of ${idol.name.en} is now ${w}×${h}`);
    });
  };
  return (
    <Modal title={`Canvas size of ${idol.name.en}`} onClose={() => { if (!busy) onClose(); }}>
      <form onSubmit={save} noValidate>
        <div className="form-grid">
          <label>Width (px)<input inputMode="numeric" value={w} onChange={(e) => setW(e.target.value.trim())} aria-invalid={!ok(w) || undefined} /></label>
          <label>Height (px)<input inputMode="numeric" value={h} onChange={(e) => setH(e.target.value.trim())} aria-invalid={!ok(h) || undefined} /></label>
        </div>
        {!valid && <span className="field-error" role="alert">Width and height must be whole numbers from 64 to 4096.</span>}
        <p className="hint">The base image and every item PNG must then be exactly this size. The placeholders are redrawn; once real artwork is uploaded the size is locked.</p>
        <Err error={error} />
        <div className="modal-foot">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" disabled={busy || !valid || !changed}>{busy ? 'Saving…' : 'Save canvas size'}</button>
        </div>
      </form>
    </Modal>
  );
}

// ---------- categories ----------

function CategoriesCard({ idol, onEdit, onSaved }) {
  const saved = categoriesOf(idol).map((c) => c.key);
  const [draft, setDraft] = useState(saved);
  useEffect(() => setDraft(saved), [saved.join(), idol.key]);   // eslint-disable-line react-hooks/exhaustive-deps
  const { busy, error, run } = useAction();
  const byKey = new Map(idol.categories.map((c) => [c.key, c]));
  const changed = !sameList(draft, saved);
  const save = () => run(async () => {
    try { await adminApi.reorderCategories(idol.key, draft); } catch (e) { throw new Error(errorMessage(e)); }
    onSaved('Layer order saved');
  });
  return (
    <section className="card flush" aria-label="Categories">
      <div className="card-head"><div><h3>Categories (layer order)</h3><p className="muted">First = lowest layer (drawn just above the base); the last is drawn on top.</p></div></div>
      <div className="table-scroll">
        <table aria-label="Categories">
          <thead><tr><th className="num">Layer</th><th>Name</th><th className="num">Items</th><th>Order</th><th className="num">Actions</th></tr></thead>
          <tbody>
            {draft.filter((k) => byKey.has(k)).map((k, i) => {
              const c = byKey.get(k);
              return (
                <tr key={k} className={k !== saved[i] ? 'row-changed' : undefined}>
                  <td className="num">{i + 1}</td>
                  <td><div className="cell-main">{c.name.en}</div>{c.name.gu ? <div className="cell-sub" lang="gu">{c.name.gu}</div> : <div className="cell-sub">No Gujarati name (English shown)</div>}</td>
                  <td className="num">{c.items?.length || 0}</td>
                  <td><OrderButtons i={i} n={draft.length} name={c.name.en} disabled={busy} onMove={(d) => setDraft(move(draft, i, d))} /></td>
                  <td className="num"><button type="button" className="link" onClick={() => onEdit(c)} aria-label={`Edit names of ${c.name.en}`}><Icon name="edit" size={16} />Names</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {(changed || error) && <div className="card-foot">
        <Err error={error} />
        <div className="row">
          <button type="button" onClick={save} disabled={!changed || busy}><Icon name="check" size={16} />{busy ? 'Saving…' : 'Save layer order'}</button>
          {changed && <button type="button" className="btn-secondary" onClick={() => setDraft(saved)} disabled={busy}>Undo</button>}
        </div>
      </div>}
    </section>
  );
}

function OrderButtons({ i, n, name, disabled, onMove }) {
  return (
    <div className="order-btns">
      <button type="button" className="btn-secondary icon-btn btn-sm" disabled={disabled || i === 0} onClick={() => onMove(-1)} aria-label={`Move ${name} up`}><span aria-hidden="true">↑</span></button>
      <button type="button" className="btn-secondary icon-btn btn-sm" disabled={disabled || i === n - 1} onClick={() => onMove(1)} aria-label={`Move ${name} down`}><span aria-hidden="true">↓</span></button>
    </div>
  );
}

function CategoryDialog({ idol, category, onClose, onSaved }) {
  return <NamesDialog title={`Names of ${category.name.en}`} name={category.name} max={NAME_MAX.category} onClose={onClose}
    save={(patch) => adminApi.updateCategory(idol.key, category.key, patch)} onSaved={() => onSaved('Category names saved')} />;
}

function NamesDialog({ title, name, max, save, onClose, onSaved }) {
  const [en, setEn] = useState(name.en); const [gu, setGu] = useState(name.gu || '');
  const { busy, error, run } = useAction();
  const patch = { ...(en.trim() !== name.en ? { nameEn: en.trim() } : {}), ...(gu.trim() !== (name.gu || '') ? { nameGu: gu.trim() || null } : {}) };
  const changed = Object.keys(patch).length > 0;
  const submit = (e) => { e.preventDefault(); if (!en.trim() || !changed) return; run(async () => { await save(patch); onSaved(); }); };
  return (
    <Modal title={title} onClose={() => { if (!busy) onClose(); }}>
      <form onSubmit={submit} noValidate>
        <NameFields en={en} gu={gu} setEn={setEn} setGu={setGu} max={max} disabled={busy} />
        <Err error={error} />
        <div className="modal-foot">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" disabled={busy || !en.trim() || !changed}>{busy ? 'Saving…' : 'Save names'}</button>
        </div>
      </form>
    </Modal>
  );
}

function NameFields({ en, gu, setEn, setGu, max, disabled, touched = true }) {
  return <>
    <label>English name
      <input value={en} onChange={(e) => setEn(e.target.value)} maxLength={max} disabled={disabled} aria-invalid={(touched && !en.trim()) || undefined} />
      {touched && !en.trim() && <span className="field-error" role="alert">English name is required.</span>}
    </label>
    <label>Gujarati name (optional)
      <input lang="gu" value={gu} onChange={(e) => setGu(e.target.value)} maxLength={max} disabled={disabled} />
      <span className="hint">Empty: the app shows the English name.</span>
    </label>
  </>;
}

// ---------- items ----------

function ItemsCard({ idol, category, worn, nudging, onWear, onNudge, onAdd, onEdit, onReplace, onDelete, onSaved }) {
  const items = itemsOf(category);
  const saved = items.map((i) => i.id);
  const [draft, setDraft] = useState(saved);
  useEffect(() => setDraft(saved), [saved.join()]);   // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = useAction();
  const order = useAction();
  const byId = new Map(items.map((i) => [i.id, i]));
  const rows = draft.map((id) => byId.get(id)).filter(Boolean);
  const changed = !sameList(draft, saved);
  const saveOrder = () => order.run(async () => {
    try { await adminApi.reorderItems(idol.key, category.key, draft); } catch (e) { throw new Error(errorMessage(e)); }
    onSaved(`Order of ${category.name.en} saved`);
  });
  const setActive = (it, active) => toggle.run(async () => {
    await adminApi.updateItem(it.id, { active });
    onSaved(active ? `“${it.name.en}” is active` : `“${it.name.en}” is inactive`);
  });
  return (
    <section className="card flush" aria-label={`${category.name.en} items`}>
      <div className="card-head">
        <div><h3>{category.name.en} {category.name.gu && <span className="muted" lang="gu">· {category.name.gu}</span>}</h3>
          <p className="muted">{items.length} item{items.length === 1 ? '' : 's'} · {items.filter((i) => i.active).length} active</p></div>
        <button type="button" className="btn-sm" onClick={onAdd} aria-label={`Add item to ${category.name.en}`}><Icon name="plus" size={16} />Add item</button>
      </div>
      <div className="table-scroll">
        <table aria-label={`${category.name.en} items`}>
          <thead><tr><th>Item</th><th className="num">Price</th><th>Status</th><th className="num">Owned by</th><th>Order</th><th className="num">Actions</th></tr></thead>
          <tbody>
            {rows.length === 0 && <EmptyRow cols={6} icon="plus">No items yet. Add one with a transparent PNG of the canvas size.</EmptyRow>}
            {rows.map((it, i) => (
              <tr key={it.id} className={[worn[category.key] === it.id ? 'row-worn' : '', it.id !== saved[i] ? 'row-changed' : ''].join(' ').trim() || undefined}>
                <td>
                  <div className="item-cell">
                    <div className="dress-thumb">{it.thumbnail?.url ? <img src={it.thumbnail.url} alt="" /> : null}</div>
                    <div><div className="cell-main">{it.name.en} {it.placeholder && <span className="pill warn">Placeholder</span>}</div>
                      {it.name.gu ? <div className="cell-sub" lang="gu">{it.name.gu}</div> : <div className="cell-sub">No Gujarati name</div>}
                      {(it.offset?.x || it.offset?.y) ? <div className="cell-sub">Offset {it.offset.x}, {it.offset.y}</div> : null}</div>
                  </div>
                </td>
                <td className="num">{fmtPrice(it.price)}</td>
                <td>{it.active ? <span className="pill ok">Active</span> : <span className="pill muted">Inactive</span>}</td>
                <td className="num">{isFree(it) ? <span title="Free items belong to every profile">Everyone (free)</span>
                  : <span>{it.ownedCount.toLocaleString()} profile{it.ownedCount === 1 ? '' : 's'}</span>}</td>
                <td><OrderButtons i={i} n={rows.length} name={it.name.en} disabled={order.busy} onMove={(d) => setDraft(move(draft, i, d))} /></td>
                <td className="num">
                  <div className="row-actions">
                    <button type="button" className="link" aria-pressed={worn[category.key] === it.id} onClick={() => onWear(it)} aria-label={`Try on ${it.name.en}`}><Icon name="eye" size={16} />{worn[category.key] === it.id ? 'Wearing' : 'Try on'}</button>
                    <button type="button" className="link" disabled={nudging === it.id} onClick={() => onNudge(it)} aria-label={`Nudge ${it.name.en}`}><Icon name="refresh" size={16} />Nudge</button>
                    <button type="button" className="link" onClick={() => onEdit(it)} aria-label={`Edit ${it.name.en}`}><Icon name="edit" size={16} />Edit</button>
                    <button type="button" className="link" onClick={() => onReplace(it)} aria-label={`Replace image of ${it.name.en}`}><Icon name="plus" size={16} />Image</button>
                    {it.active
                      ? <button type="button" className="link" disabled={toggle.busy} onClick={() => setActive(it, false)} aria-label={`Deactivate ${it.name.en}`}><Icon name="eye-off" size={16} />Deactivate</button>
                      : <button type="button" className="link" disabled={toggle.busy} onClick={() => setActive(it, true)} aria-label={`Activate ${it.name.en}`}><Icon name="eye" size={16} />Activate</button>}
                    <button type="button" className="link danger" onClick={() => onDelete(it)} aria-label={`Delete ${it.name.en}`}><Icon name="trash" size={16} />Delete</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(changed || order.error || toggle.error) && <div className="card-foot">
        <Err error={order.error || toggle.error} />
        {changed && <div className="row">
          <button type="button" onClick={saveOrder} disabled={order.busy}><Icon name="check" size={16} />{order.busy ? 'Saving…' : 'Save order'}</button>
          <button type="button" className="btn-secondary" onClick={() => setDraft(saved)} disabled={order.busy}>Undo</button>
        </div>}
      </div>}
    </section>
  );
}

// The file rules shown next to every PNG picker.
export function PngRules({ canvas, requireAlpha, limits }) {
  return (
    <ul className="png-rules" aria-label="Image rules">
      <li>PNG, exactly <b>{canvas.width}×{canvas.height}</b> pixels (the idol canvas), at most {limits.maxMb} MB.</li>
      {requireAlpha
        ? <li><b>Transparent background</b> (alpha channel). Draw the item already in place on the full canvas: the app stacks every layer at the top-left corner.</li>
        : <li>Transparency is optional for the base image.</li>}
    </ul>
  );
}

// Upload the base (mode 'base'), a new item ('new') or a new image for an item ('replace'): file check against the
// canvas and transparency before sending, a progress bar and Cancel.
function ImageDialog({ mode, idol, category, item, isFull, limits, onClose, onDone }) {
  const canvas = canvasOf(idol);
  const requireAlpha = mode !== 'base';
  const [file, setFile] = useState(null);
  const [check, setCheck] = useState(null);           // null | 'checking' | { error, info }
  const [en, setEn] = useState(''); const [gu, setGu] = useState('');
  const [price, setPrice] = useState('0');
  const [active, setActive] = useState(false);
  const [touched, setTouched] = useState(false);
  const [progress, setProgress] = useState(null);
  const abort = useRef(null);
  const { busy, error, run } = useAction();
  const isNew = mode === 'new';
  const priceOk = /^\d+$/.test(price) && Number(price) <= limits.maxPrice;
  const fileErr = check && check !== 'checking' ? check.error : (touched && !file ? 'Choose a PNG image.' : null);
  const valid = file && check && check !== 'checking' && !check.error && (!isNew || (en.trim() && (!isFull || priceOk)));

  const pick = async (e) => {
    const f = e.target.files?.[0] || null;
    setFile(f);
    if (!f) { setCheck(null); return; }
    if (isNew && !en.trim()) setEn(f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, NAME_MAX.item));
    setCheck('checking');
    setCheck(await checkPng(f, canvas, { requireAlpha, limits }));
  };
  const submit = (e) => {
    e?.preventDefault();
    setTouched(true);
    if (!valid || busy) return;
    abort.current = new AbortController();
    setProgress(0);
    run(async () => {
      const opts = { onProgress: setProgress, signal: abort.current.signal };
      try {
        if (mode === 'base') await adminApi.uploadBase(idol.key, file, opts);
        else if (mode === 'replace') await adminApi.replaceItemImage(item.id, file, opts);
        else await adminApi.createItem(file, { idol: idol.key, category: category.key, nameEn: en.trim(), nameGu: gu.trim() || undefined,
          price: isFull ? String(Number(price)) : undefined, active: String(active) }, opts);
      } catch (err) {
        setProgress(null);
        throw new Error(errorMessage(err, { limits, canvas }));
      }
      onDone(mode === 'base' ? `Base image of ${idol.name.en} ${idol.base ? 'replaced' : 'uploaded'}` : mode === 'replace' ? `Image of “${item.name.en}” replaced` : `“${en.trim()}” added`);
    });
  };
  const cancel = () => { if (busy) abort.current?.abort(); else onClose(); };
  const title = mode === 'base' ? `${idol.base ? 'Replace' : 'Upload'} the base image of ${idol.name.en}`
    : mode === 'replace' ? `Replace the image of “${item.name.en}”` : `Add an item to ${category.name.en}`;

  return (
    <Modal title={title} onClose={() => { if (!busy) onClose(); }}>
      <form onSubmit={submit} noValidate>
        <PngRules canvas={canvas} requireAlpha={requireAlpha} limits={limits} />
        <label>PNG image
          <input type="file" accept={ACCEPT} onChange={pick} disabled={busy} aria-invalid={!!fileErr || undefined} />
          {fileErr ? <span className="field-error" role="alert">{fileErr}</span>
            : <span className="hint" role="status">{check === 'checking' ? 'Checking the image…'
              : check?.info ? `${file.name} · ${check.info.width}×${check.info.height} · ${check.info.alpha ? 'transparent' : 'no transparency'} · ${fmtSize(file.size)}`
                : file ? `${file.name} · ${fmtSize(file.size)}` : 'Choose a .png file.'}</span>}
        </label>
        {isNew && <>
          <NameFields en={en} gu={gu} setEn={setEn} setGu={setGu} max={NAME_MAX.item} disabled={busy} touched={touched} />
          {isFull
            ? <label>Price (Sparks)
              <input inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.trim())} disabled={busy} aria-invalid={!priceOk || undefined} />
              {!priceOk ? <span className="field-error" role="alert">A whole number from 0 to {limits.maxPrice.toLocaleString()}.</span>
                : <span className="hint">0 = free: every profile owns it, and it can never be given a price later.</span>}
            </label>
            : <p className="hint">New items are free (0 Sparks). Only a Full Admin can set prices.</p>}
          <label className="inline check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} disabled={busy} />Active: offer it in the app now</label>
        </>}
        {mode === 'replace' && <p className="hint">The item keeps its name, price, owners and saved looks; the app downloads the new image. {item.placeholder ? 'The placeholder badge is removed.' : ''} If the upload fails, the current image stays.</p>}
        {mode === 'base' && idol.base && <p className="hint">If the upload fails, the current base image stays.</p>}
        {progress !== null && (
          <div className="upload-progress">
            <progress max={100} value={progress} aria-label="Upload progress" />
            <span>{progress < 100 ? `Uploading… ${progress}%` : 'Checking the image…'}</span>
          </div>
        )}
        <Err error={error} />
        <div className="modal-foot">
          <button type="button" className="btn-secondary" onClick={cancel}>{busy ? 'Cancel upload' : 'Cancel'}</button>
          <button type="submit" disabled={busy || !valid}>{busy && <span className="spinner" aria-hidden="true" />}{busy ? 'Uploading…' : isNew ? 'Add item' : 'Upload'}</button>
        </div>
      </form>
    </Modal>
  );
}

// Names, price (Full Admin; a free item's price is locked) and active. Only changed fields are sent.
function ItemDialog({ item, isFull, limits, onClose, onSaved }) {
  const [en, setEn] = useState(item.name.en); const [gu, setGu] = useState(item.name.gu || '');
  const [price, setPrice] = useState(String(item.price));
  const [active, setActive] = useState(item.active);
  const { busy, error, run } = useAction();
  const free = isFree(item);
  const priceOk = /^\d+$/.test(price) && Number(price) <= limits.maxPrice;
  const patch = {
    ...(en.trim() !== item.name.en ? { nameEn: en.trim() } : {}),
    ...(gu.trim() !== (item.name.gu || '') ? { nameGu: gu.trim() || null } : {}),
    ...(isFull && !free && priceOk && Number(price) !== item.price ? { price: Number(price) } : {}),
    ...(active !== item.active ? { active } : {}),
  };
  const changed = Object.keys(patch).length > 0;
  const submit = (e) => {
    e.preventDefault();
    if (!en.trim() || !changed || (isFull && !free && !priceOk)) return;
    run(async () => {
      try { await adminApi.updateItem(item.id, patch); } catch (err) { throw new Error(errorMessage(err, { limits })); }
      onSaved(`“${en.trim()}” saved`);
    });
  };
  return (
    <Modal title={`Edit “${item.name.en}”`} onClose={() => { if (!busy) onClose(); }}>
      <form onSubmit={submit} noValidate>
        <NameFields en={en} gu={gu} setEn={setEn} setGu={setGu} max={NAME_MAX.item} disabled={busy} />
        {isFull && !free
          ? <label>Price (Sparks)
            <input inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.trim())} disabled={busy} aria-invalid={!priceOk || undefined} />
            {!priceOk ? <span className="field-error" role="alert">A whole number from 0 to {limits.maxPrice.toLocaleString()}.</span>
              : <span className="hint">Players who already own it keep it. 0 makes it free for everyone (and then it stays free).</span>}
          </label>
          : <p className="hint">Price: <b>{fmtPrice(item.price)}</b>. {!isFull ? 'Only a Full Admin can change prices.' : 'A free item cannot be given a price (every profile already owns it): add a new item with the price instead.'}</p>}
        <label className="inline check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} disabled={busy} />Active: offered in the app</label>
        {!active && item.ownedCount > 0 && <p className="hint">Profiles that own it keep it; the app stops offering it.</p>}
        <Err error={error} />
        <div className="modal-foot">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" disabled={busy || !en.trim() || !changed}>{busy ? 'Saving…' : 'Save item'}</button>
        </div>
      </form>
    </Modal>
  );
}

function DeleteItem({ item, onClose, onDone }) {
  const { busy, error, run } = useAction();
  const inUse = item.ownedCount > 0;
  const del = () => run(async () => {
    const r = await adminApi.deleteItem(item.id);
    onDone(r.deactivated ? `“${item.name.en}” is in use, so it was deactivated instead (owners keep it)` : `“${item.name.en}” deleted`);
  });
  return (
    <Modal title={`Delete “${item.name.en}”?`} tone="danger" onClose={() => { if (!busy) onClose(); }}>
      {inUse
        ? <p><b>{item.ownedCount.toLocaleString()} profile{item.ownedCount === 1 ? ' owns' : 's own'} this item</b>, so it will be <b>deactivated</b> instead of deleted: owners keep it, the app stops offering it.</p>
        : <p>The item and its image are deleted. If a saved look uses it, it is deactivated instead.</p>}
      <p className="muted">Recorded in the audit log.</p>
      <Err error={error} />
      <div className="modal-foot">
        <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="danger-btn" disabled={busy} onClick={del}>{busy && <span className="spinner" aria-hidden="true" />}{busy ? 'Working…' : inUse ? 'Deactivate item' : 'Delete item'}</button>
      </div>
    </Modal>
  );
}
