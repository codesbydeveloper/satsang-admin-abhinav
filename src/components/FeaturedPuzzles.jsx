import { useEffect, useState } from 'react';
import { adminApi } from '../api';
import { EmptyRow, Err, Modal, RefreshButton, useAction } from './ui';
import { Icon } from './icons';
import { addDays, dayLabel, isAllAges, puzzleName } from '../puzzles';

// Featured Today: one puzzle per New York day, today and later (past days cannot change). Only published puzzles can be
// chosen. The app shows no Featured puzzle to an age group the puzzle is not for, so that is warned about.
const PAGE_DAYS = 14;
const LAST_PAGE = 25;   // about a year ahead

/** Every puzzle: the featured list does not say which age groups a puzzle is for. */
async function allPuzzles() {
  const out = [];
  for (let page = 1; ; page++) {
    const r = await adminApi.puzzles({ page, pageSize: 100 });
    out.push(...r.puzzles);
    if (!r.puzzles.length || out.length >= r.total) return out;
  }
}

export default function FeaturedPuzzles({ toast }) {
  const [data, setData] = useState(null);         // { today, byDate, puzzles }
  const [pageNo, setPageNo] = useState(0);
  const [picking, setPicking] = useState(null);   // a date
  const { busy, error, run } = useAction();

  const fetchAll = async () => {
    const [f, puzzles] = await Promise.all([adminApi.featuredPuzzles(), allPuzzles()]);
    setData({ today: f.today, byDate: Object.fromEntries(f.featured.map((x) => [x.date, x.puzzle])), puzzles });
  };
  const load = () => run(fetchAll);
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const remove = (date) => run(async () => {
    await adminApi.clearFeaturedPuzzle(date);
    toast.show(`No Featured puzzle on ${dayLabel(date)}`);
    await fetchAll();
  });
  const days = data ? Array.from({ length: PAGE_DAYS }, (_x, i) => addDays(data.today, pageNo * PAGE_DAYS + i)) : [];

  return (
    <div className="card flush">
      <div className="toolbar">
        <button type="button" className="btn-secondary" disabled={pageNo === 0} onClick={() => setPageNo(pageNo - 1)}>Earlier</button>
        <button type="button" className="btn-secondary" disabled={pageNo >= LAST_PAGE} onClick={() => setPageNo(pageNo + 1)}>Later</button>
        <RefreshButton loading={busy} onClick={load} />
        <span className="info-note">Each day starts at midnight New York time.</span>
      </div>
      {error && <div style={{ padding: '12px 20px 0' }}><Err error={error} /></div>}
      <div className="table-scroll">
        <table aria-label="Featured Today">
          <thead><tr><th>Day</th><th>Puzzle</th><th className="num">Actions</th></tr></thead>
          <tbody>
            {!data && !error && <EmptyRow cols={3} icon="calendar">Loading…</EmptyRow>}
            {days.map((date) => {
              const p = data.byDate[date];
              const full = p && data.puzzles.find((x) => x.id === p.id);
              return (
                <tr key={date}>
                  <td>{dayLabel(date)}{date === data.today && <> <span className="pill brand">Today</span></>}</td>
                  <td>
                    {!p && <span className="muted">None</span>}
                    {p && <>
                      <div className="cell-main">{puzzleName(p)}</div>
                      {p.title.en && p.title.gu && <div className="cell-sub" lang="gu">{p.title.gu}</div>}
                      {p.status !== 'published' && <span className="pill err">Unpublished: not shown in the app</span>}
                      {full && !isAllAges(full.ageGroups) && <span className="pill warn">Not for all age groups</span>}
                    </>}
                  </td>
                  <td className="num"><div className="row-actions">
                    <button type="button" className="link" disabled={busy} onClick={() => setPicking(date)} aria-label={`${p ? 'Change' : 'Choose'} puzzle for ${dayLabel(date)}`}><Icon name="edit" size={16} />{p ? 'Change' : 'Choose'}</button>
                    {p && <button type="button" className="link danger" disabled={busy} onClick={() => remove(date)} aria-label={`Remove puzzle for ${dayLabel(date)}`}><Icon name="close" size={16} />Remove</button>}
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {picking && <PickPuzzle date={picking} current={data.byDate[picking]} puzzles={data.puzzles.filter((p) => p.status === 'published')}
        onClose={() => setPicking(null)} onSaved={(msg) => { setPicking(null); toast.show(msg); load(); }} />}
    </div>
  );
}

function PickPuzzle({ date, current, puzzles, onClose, onSaved }) {
  const [id, setId] = useState(() => (puzzles.some((p) => p.id === current?.id) ? String(current.id) : ''));
  const { busy, error, run } = useAction();
  const chosen = puzzles.find((p) => String(p.id) === id);
  const save = (e) => {
    e.preventDefault();
    if (!chosen) return;
    run(async () => {
      await adminApi.setFeaturedPuzzle(date, chosen.id);
      onSaved(`“${puzzleName(chosen)}” is featured on ${dayLabel(date)}`);
    });
  };
  return (
    <Modal title={`Featured on ${dayLabel(date)}`} onClose={() => { if (!busy) onClose(); }}>
      <form onSubmit={save}>
        <label>Puzzle
          <select value={id} onChange={(e) => setId(e.target.value)}>
            <option value="">Choose a puzzle</option>
            {puzzles.map((p) => <option key={p.id} value={String(p.id)}>{puzzleName(p)}{isAllAges(p.ageGroups) ? '' : ' (not all ages)'}</option>)}
          </select>
        </label>
        {puzzles.length === 0 && <p className="hint">No published puzzles yet. Publish one first.</p>}
        {chosen && !isAllAges(chosen.ageGroups) && (
          <p className="notice danger" role="alert"><Icon name="alert" size={16} /><span><b>This puzzle is not for all age groups.</b> Players in the other age groups will have no Featured puzzle that day.</span></p>
        )}
        <Err error={error} />
        <div className="modal-foot">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button disabled={busy || !chosen || chosen.id === current?.id}>{busy && <span className="spinner" aria-hidden="true" />}Save</button>
        </div>
      </form>
    </Modal>
  );
}
