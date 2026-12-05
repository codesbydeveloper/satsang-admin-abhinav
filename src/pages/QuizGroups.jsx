import { useEffect, useState } from 'react';
import { adminApi } from '../api';
import { useAuth } from '../auth';
import { EmptyRow, Err, Modal, PageHead, RefreshButton, useAction, useToast } from '../components/ui';
import { Icon } from '../components/icons';
import { GROUP_TYPES, groupTypeLabel, LIMITS, MODES } from '../questions';

// Quiz groups of the Question Bank (M3 chunk 3.1B; backend 3.1A /admin/quiz-groups). Satsang = Sabha ranges,
// Sanatan = topics, ordered per mode. Full Admin + Content Editor; deleting is Full Admin only and refused (409
// QUIZ_GROUP_IN_USE) while any question uses the group. Questions of an inactive group never reach the app.
export default function QuizGroups() {
  const { isFull } = useAuth();
  const [mode, setMode] = useState('satsang');
  const [list, setList] = useState(null);
  const [editing, setEditing] = useState(null);    // null | 'new' | group
  const [deleting, setDeleting] = useState(null);
  const [rowBusy, setRowBusy] = useState(false);
  const { busy, error, run, setError } = useAction();
  const toast = useToast();

  const load = () => run(async () => setList((await adminApi.quizGroups(mode)).quizGroups));
  useEffect(() => { setList(null); load(); /* eslint-disable-next-line */ }, [mode]);

  const replace = (g) => setList((l) => l.map((x) => (x.id === g.id ? g : x)));
  const act = async (fn) => {
    setRowBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(e); } finally { setRowBusy(false); }
  };
  // Saves the new order at once (every id of the mode); puts the old order back on an error.
  const move = (i, d) => act(async () => {
    const before = list;
    const next = [...list];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setList(next);
    try { await adminApi.reorderQuizGroups(mode, next.map((g) => g.id)); toast.show('Order saved'); } catch (e) { setList(before); throw e; }
  });
  const flip = (g, active) => act(async () => {
    const { quizGroup } = await adminApi.updateQuizGroup(g.id, { active });
    replace(quizGroup);
    toast.show(active ? `${g.name.en} is active` : `${g.name.en} is inactive: its questions are hidden from the app`);
  });

  return (
    <div className="page">
      <PageHead title="Quiz groups" subtitle="Satsang questions are grouped by Sabha range, Sanatan questions by topic. The app lists them in this order; questions of an inactive group are hidden from the app.">
        <button type="button" onClick={() => setEditing('new')}><Icon name="plus" size={16} />New quiz group</button>
      </PageHead>
      <div className="card flush">
        <div className="toolbar">
          <div className="segmented" role="group" aria-label="Mode">
            {MODES.map((m) => <button key={m.key} type="button" aria-pressed={mode === m.key} onClick={() => setMode(m.key)}>{m.label}</button>)}
          </div>
          <RefreshButton loading={busy} onClick={load} />
        </div>
        {error && <div style={{ padding: '12px 20px 0' }}><Err error={error} /></div>}
        <div className="table-scroll">
          <table aria-label="Quiz groups">
            <thead><tr><th>Order</th><th>Name</th><th>Type</th><th className="num">Published</th><th className="num">All questions</th><th>Active</th><th className="num">Actions</th></tr></thead>
            <tbody>
              {!list && !error && <EmptyRow cols={7} icon="folder">Loading…</EmptyRow>}
              {list && list.length === 0 && <EmptyRow cols={7} icon="folder">No quiz groups in this mode yet.</EmptyRow>}
              {list && list.map((g, i) => (
                <tr key={g.id}>
                  <td><div className="order-btns">
                    <button type="button" className="btn-secondary icon-btn btn-sm" disabled={rowBusy || i === 0} onClick={() => move(i, -1)} aria-label={`Move ${g.name.en} up`}><span aria-hidden="true">↑</span></button>
                    <button type="button" className="btn-secondary icon-btn btn-sm" disabled={rowBusy || i === list.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${g.name.en} down`}><span aria-hidden="true">↓</span></button>
                  </div></td>
                  <td><div className="cell-main">{g.name.en}</div>{g.name.gu ? <div className="cell-sub" lang="gu">{g.name.gu}</div> : <div className="cell-sub">No Gujarati name</div>}</td>
                  <td>{groupTypeLabel(g.type)}</td>
                  <td className="num">{g.published}</td>
                  <td className="num">{g.questions}</td>
                  <td>
                    <label className="switch">
                      <input type="checkbox" role="switch" checked={g.active} disabled={rowBusy} onChange={(e) => flip(g, e.target.checked)} aria-label={`${g.name.en} active`} />
                      <span className="switch-track" aria-hidden="true" />
                    </label>
                  </td>
                  <td className="num"><div className="row-actions">
                    <button type="button" className="link" onClick={() => setEditing(g)} aria-label={`Edit ${g.name.en}`}><Icon name="edit" size={16} />Edit</button>
                    {isFull && <button type="button" className="link danger" onClick={() => setDeleting(g)} aria-label={`Delete ${g.name.en}`}><Icon name="trash" size={16} />Delete</button>}
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {editing && <GroupForm group={editing === 'new' ? null : editing} mode={mode} onClose={() => setEditing(null)}
        onSaved={(msg) => { setEditing(null); toast.show(msg); load(); }} />}
      {deleting && <DeleteGroup group={deleting} onClose={() => setDeleting(null)} onDeleted={(msg) => { setDeleting(null); toast.show(msg); load(); }} />}
      {toast.element}
    </div>
  );
}

function GroupForm({ group, mode, onClose, onSaved }) {
  const [form, setForm] = useState(() => ({
    nameEn: group?.name.en || '', nameGu: group?.name.gu || '',
    type: group?.type || (mode === 'satsang' ? 'sabha_range' : 'topic'), active: group ? group.active : true,
  }));
  const { busy, error, run } = useAction();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const body = { nameEn: form.nameEn.trim(), nameGu: form.nameGu.trim() || null, type: form.type, active: form.active };
  const before = group && { nameEn: group.name.en, nameGu: group.name.gu || null, type: group.type, active: group.active };
  const patch = group ? Object.fromEntries(Object.entries(body).filter(([k, v]) => v !== before[k])) : null;
  const ok = !!body.nameEn && (!group || Object.keys(patch).length > 0);
  const modeName = MODES.find((m) => m.key === (group?.mode || mode)).label;
  const save = (e) => {
    e?.preventDefault();
    if (!ok) return;
    run(async () => {
      if (group) await adminApi.updateQuizGroup(group.id, patch);
      else await adminApi.createQuizGroup({ mode, ...body });
      onSaved(group ? 'Quiz group saved' : `Quiz group “${body.nameEn}” added`);
    });
  };
  return (
    <Modal title={group ? 'Edit quiz group' : `New ${modeName} quiz group`} onClose={() => { if (!busy) onClose(); }}>
      <form onSubmit={save} noValidate>
        <label>Name (English)<input value={form.nameEn} onChange={set('nameEn')} maxLength={LIMITS.groupName} required /></label>
        <label>Name (Gujarati)<input lang="gu" value={form.nameGu} onChange={set('nameGu')} maxLength={LIMITS.groupName} /></label>
        <label>Type
          <select value={form.type} onChange={set('type')}>{GROUP_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select>
        </label>
        <label className="inline check"><input type="checkbox" checked={form.active} onChange={set('active')} />Active (shown in the app)</label>
        <Err error={error} />
        <div className="modal-foot">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button disabled={busy || !ok}>{busy && <span className="spinner" aria-hidden="true" />}{group ? 'Save' : 'Add quiz group'}</button>
        </div>
      </form>
    </Modal>
  );
}

function DeleteGroup({ group, onClose, onDeleted }) {
  const { busy, error, run } = useAction();
  return (
    <Modal title="Delete this quiz group?" tone="danger" onClose={() => { if (!busy) onClose(); }}>
      <p><b>{group.name.en}</b> is deleted for good. A group that questions still use cannot be deleted: move the questions or make the group inactive instead.</p>
      {group.questions > 0 && <p className="notice danger">{group.questions} {group.questions === 1 ? 'question uses' : 'questions use'} this group.</p>}
      <Err error={error} />
      <div className="modal-foot">
        <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="danger-btn" disabled={busy} onClick={() => run(async () => { await adminApi.deleteQuizGroup(group.id); onDeleted(`Quiz group “${group.name.en}” deleted`); })}>
          {busy && <span className="spinner" aria-hidden="true" />}Delete</button>
      </div>
    </Modal>
  );
}
