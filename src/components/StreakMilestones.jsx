import { useEffect, useRef, useState } from 'react';
import { adminApi } from '../api';
import { MILESTONE_LIMITS as L, milestoneChanges, milestoneErrors, parseMilestone, sortMilestoneRows } from '../home';
import { Icon } from './icons';
import { EmptyRow, Err, Modal, useAction, useToast } from './ui';

// Streak milestone bonuses (Full Admin; backend /admin/home/streak-milestones, audited streak.milestones_changed).
// Saving sends the whole list. The server pays each day once per profile ever and never retroactively.
const DEFAULT_NOTE = 'Each milestone is paid once per profile ever, when the streak reaches it. Changes do not apply to streaks already past the day.';
const value = (m) => `${m.sparks.toLocaleString()} Sparks${m.active ? '' : ' (not active)'}`;

export default function StreakMilestones() {
  const [saved, setSaved] = useState(null);   // the server's answer
  const [rows, setRows] = useState([]);       // [{ id, day, sparks, active }], day and sparks as typed
  const [confirming, setConfirming] = useState(false);
  const nextId = useRef(0);
  const load = useAction();
  const save = useAction();
  const toast = useToast();
  const row = (m) => ({ id: nextId.current++, day: String(m.day), sparks: String(m.sparks), active: m.active });
  const fill = (s) => { setSaved(s); setRows(sortMilestoneRows(s.milestones.map(row))); };
  useEffect(() => { load.run(async () => fill(await adminApi.streakMilestones())); /* eslint-disable-next-line */ }, []);

  const errors = milestoneErrors(rows);
  const valid = errors.every((e) => !e.day && !e.sparks);
  const list = sortMilestoneRows(rows).map(parseMilestone);
  const changes = saved && valid ? milestoneChanges(saved.milestones, list) : [];
  const edited = changes.length > 0 || !valid;

  const set = (id, patch) => setRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const add = () => setRows([...sortMilestoneRows(rows), { id: nextId.current++, day: '', sparks: '', active: true }]);
  // Sorted once the focus leaves the rows, so a row never moves while it is being edited. (The tbody takes focus, so a
  // click on a switch or an empty spot inside it does not count as leaving.)
  const onLeave = (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setRows(sortMilestoneRows); };
  const submit = () => save.run(async () => {
    const r = await adminApi.saveStreakMilestones(list);
    setConfirming(false); fill(r); toast.show('Milestone bonuses saved');
  });

  return (
    <section className="card flush" aria-label="Milestone bonuses">
      <div className="card-head"><div>
        <h3>Milestone bonuses</h3>
        <p className="muted">Extra Sparks on top of the daily amounts. {saved?.note || DEFAULT_NOTE}</p>
      </div></div>
      {load.error && <div style={{ padding: '0 20px' }}><Err error={load.error} /></div>}
      {!saved && !load.error && <p className="muted" style={{ padding: '0 20px' }}>Loading…</p>}
      {saved && (
        <form noValidate onSubmit={(e) => { e.preventDefault(); if (valid && changes.length) setConfirming(true); }}>
          <div className="table-scroll">
            <table className="milestone-table" aria-label="Milestones">
              <thead><tr><th>Day</th><th>Sparks</th><th>Active</th><th /></tr></thead>
              <tbody tabIndex={-1} onBlur={onLeave}>
                {rows.length === 0 && <EmptyRow cols={4} icon="flame">No milestones. Players get the daily amounts only.</EmptyRow>}
                {rows.map((r, i) => {
                  const err = errors[i]; const n = i + 1;
                  const input = (key, label, min, max) => (
                    <td>
                      <input type="number" inputMode="numeric" min={min} max={max} step={1} value={r[key]} onChange={(e) => set(r.id, { [key]: e.target.value })}
                        aria-label={`${label} for milestone ${n}`} aria-invalid={!!err[key] || undefined} aria-describedby={err[key] ? `milestone-${r.id}-${key}` : undefined} />
                      {err[key] && <span className="field-error" id={`milestone-${r.id}-${key}`}>{err[key]}</span>}
                    </td>
                  );
                  return (
                    <tr key={r.id}>
                      {input('day', 'Day', L.minDay, L.maxDay)}
                      {input('sparks', 'Sparks', 0, L.maxSparks)}
                      <td><label className="switch">
                        <input type="checkbox" role="switch" checked={r.active} onChange={(e) => set(r.id, { active: e.target.checked })} aria-label={`Active for milestone ${n}`} />
                        <span className="switch-track" aria-hidden="true" />
                      </label></td>
                      <td className="right"><button type="button" className="link danger" onClick={() => setRows(rows.filter((x) => x.id !== r.id))} aria-label={`Remove milestone ${n}`}><Icon name="trash" size={16} /></button></td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot><tr><td colSpan={4}><button type="button" className="link" onClick={add} disabled={rows.length >= L.maxCount}><Icon name="plus" size={16} />Add milestone</button></td></tr></tfoot>
            </table>
          </div>
          <div className="row" style={{ padding: '14px 20px' }}>
            <button disabled={!valid || !changes.length || save.busy}><Icon name="check" size={16} />Save milestones</button>
            {edited && <button type="button" className="btn-secondary" onClick={() => fill(saved)} disabled={save.busy}>Undo changes</button>}
            <span className="muted">{!valid ? 'Check the marked rows.' : changes.length ? `${changes.length} unsaved change${changes.length === 1 ? '' : 's'}` : 'Every change is recorded in the audit log.'}</span>
          </div>
        </form>
      )}

      {confirming && (
        <Modal title="Save the milestone bonuses?" onClose={() => { if (!save.busy) setConfirming(false); }}>
          <ul className="change-list">
            {changes.map(({ day, from, to }) => (
              <li key={day}>Day {day}: {!from ? <>added, <b>{value(to)}</b></> : !to ? <>removed (was <b>{value(from)}</b>)</> : <><b>{value(from)}</b> → <b>{value(to)}</b></>}</li>
            ))}
          </ul>
          <p className="muted">{saved.note || DEFAULT_NOTE} Recorded in the audit log.</p>
          <Err error={save.error} />
          <div className="modal-foot">
            <button type="button" className="btn-secondary" onClick={() => setConfirming(false)} disabled={save.busy}>Cancel</button>
            <button type="button" onClick={submit} disabled={save.busy}>{save.busy && <span className="spinner" aria-hidden="true" />}{save.busy ? 'Saving…' : 'Save changes'}</button>
          </div>
        </Modal>
      )}
      {toast.element}
    </section>
  );
}
