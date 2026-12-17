import { useEffect, useState } from 'react';
import { adminApi } from '../api';
import { useAuth } from '../auth';
import { EmptyRow, Err, PageHead, Pager, RefreshButton, useAction, useToast } from '../components/ui';
import { Icon } from '../components/icons';
import FeaturedPuzzles from '../components/FeaturedPuzzles';
import PuzzleEditor, { DeletePuzzle, kindLabel } from '../components/PuzzleEditor';
import { differenceBlockers, imageSrc } from '../differences';
import { jigsawBlockers } from '../jigsaw';
import { AgeChips } from './Questions';
import { puzzleBlockers, puzzleDifficulty, puzzleName, PUZZLE_DIFFICULTIES, PUZZLE_STATUSES, puzzleStatus, PUZZLE_TYPES } from '../puzzles';

// Puzzles (Milestone 3, Puzzles parts 1-3; backend /admin/puzzles). Full Admin + Content Editor; deleting is Full Admin only
// and only while unpublished. Word Search, Guess the Difference and Jigsaw.
const PAGE_SIZE = 25;
const BLOCKERS = { word_search: puzzleBlockers, guess_difference: differenceBlockers, jigsaw: jigsawBlockers };

export default function Puzzles() {
  const [tab, setTab] = useState('word_search');   // a puzzle type, or 'featured'
  const [editing, setEditing] = useState(null);    // null | 'new' | puzzle
  const [version, setVersion] = useState(0);       // reloads the list
  const toast = useToast();
  const type = PUZZLE_TYPES.find((t) => t.key === tab);
  const changed = (msg) => { if (msg) toast.show(msg); setVersion((v) => v + 1); };

  return (
    <div className="page">
      <PageHead title="Puzzles" subtitle="Only published puzzles reach the app, for the age groups ticked. The Featured Today puzzle gives bonus Sparks.">
        {type && <button type="button" onClick={() => setEditing('new')}><Icon name="plus" size={16} />New {kindLabel(tab)}</button>}
      </PageHead>
      <div className="tabs card-tabs" role="group" aria-label="View">
        {PUZZLE_TYPES.map((t) => (
          <button key={t.key} type="button" aria-pressed={tab === t.key} onClick={() => setTab(t.key)}>{t.label}</button>
        ))}
        <button type="button" aria-pressed={tab === 'featured'} onClick={() => setTab('featured')}>Featured Today</button>
      </div>

      {tab === 'featured' && <FeaturedPuzzles toast={toast} />}
      {type && <p className="info-note"><Icon name="puzzle" size={16} />The app shows puzzles in a mixed order every day; sort order only affects this list.</p>}
      {type && <PuzzleList key={tab} type={tab} version={version} onEdit={setEditing} onChanged={changed} />}

      {editing && <PuzzleEditor type={tab} puzzle={editing === 'new' ? null : editing} onChanged={changed} onClose={() => setEditing(null)} />}
      {toast.element}
    </div>
  );
}

function PuzzleList({ type, version, onEdit, onChanged }) {
  const { isFull } = useAuth();
  const [status, setStatus] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const { busy, error, run } = useAction();
  const action = useAction();

  const load = () => run(async () => {
    const r = await adminApi.puzzles({ type, status: status || undefined, difficulty: difficulty || undefined, page, pageSize: PAGE_SIZE });
    const last = Math.max(1, Math.ceil(r.total / PAGE_SIZE));
    if (page > last) setPage(last);   // the only row of the last page is gone
    else setData(r);
  });
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [type, status, difficulty, page, version]);

  const rows = data?.puzzles || [];
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const setPublished = (p, on) => action.run(async () => {
    await adminApi.puzzleStatus(p.id, on ? 'publish' : 'unpublish');
    onChanged(on ? `“${puzzleName(p)}” published` : `“${puzzleName(p)}” moved back to draft`);
  });

  return (
    <div className="card flush">
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Status">
          {[{ key: '', label: 'All' }, ...PUZZLE_STATUSES].map((s) => (
            <button key={s.key} type="button" aria-pressed={status === s.key} onClick={() => { setStatus(s.key); setPage(1); }}>{s.label}</button>
          ))}
        </div>
        <label className="inline">Difficulty
          <select value={difficulty} onChange={(e) => { setDifficulty(e.target.value); setPage(1); }}>
            <option value="">All</option>
            {PUZZLE_DIFFICULTIES.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
          </select>
        </label>
        <RefreshButton loading={busy && !!data} onClick={load} />
      </div>
      {(error || action.error) && <div style={{ padding: '12px 20px 0' }}><Err error={error || action.error} /></div>}
      <div className="table-scroll">
        <table aria-label="Puzzles" className="q-table">
          <thead><tr><th>Title</th><th>Difficulty</th><th>Age groups</th><th>Status</th><th className="num">Sort order</th><th className="num">Actions</th></tr></thead>
          <tbody>
            {!data && !error && <EmptyRow cols={6} icon="puzzle">Loading…</EmptyRow>}
            {data && rows.length === 0 && <EmptyRow cols={6} icon="puzzle">No puzzles{status || difficulty ? ' match these filters' : ' yet'}.</EmptyRow>}
            {rows.map((p) => {
              const name = puzzleName(p);
              const st = puzzleStatus(p.status);
              const level = puzzleDifficulty(p.difficulty);
              const published = p.status === 'published';
              const blockers = published ? [] : BLOCKERS[p.type](p);
              return (
                <tr key={p.id}>
                  <td className="q-cell">
                    {p.type === 'jigsaw' ? <JigsawCell p={p} name={name} /> : <>
                      <div className="cell-main">{p.title.en || <span className="muted">No English</span>}</div>
                      {p.title.gu ? <div className="cell-sub" lang="gu">{p.title.gu}</div> : <div className="cell-sub">No Gujarati</div>}
                    </>}
                    {p.type === 'guess_difference' && <div className="cell-sub">{p.content?.differences?.length || 0} differences
                      {!(p.content?.imageA && p.content?.imageB) && ' · pictures missing'}</div>}
                  </td>
                  <td><span className={`pill ${level.tone}`}>{level.label}</span></td>
                  <td><AgeChips keys={p.ageGroups} /></td>
                  <td><span className={`pill ${st.tone}`}>{st.label}</span>
                    {blockers.length > 0 && <div className="cell-sub" title={blockers.join('\n')}>{blockers.length} to fix before publishing</div>}</td>
                  <td className="num">{p.sortOrder}</td>
                  <td className="num"><div className="row-actions">
                    <button type="button" className="link" onClick={() => onEdit(p)} aria-label={`Edit ${name}`}><Icon name="edit" size={16} />Edit</button>
                    {published
                      ? <button type="button" className="link" disabled={action.busy} onClick={() => setPublished(p, false)} aria-label={`Unpublish ${name}`}>Unpublish</button>
                      : <button type="button" className="link" disabled={action.busy || blockers.length > 0} title={blockers.join('\n') || undefined} onClick={() => setPublished(p, true)} aria-label={`Publish ${name}`}>Publish</button>}
                    {isFull && !published && <button type="button" className="link danger" onClick={() => setDeleting(p)} aria-label={`Delete ${name}`}><Icon name="trash" size={16} />Delete</button>}
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pager page={page} pages={pages} total={data?.total} noun="puzzles" onPage={setPage} />
      {deleting && <DeletePuzzle puzzle={deleting} onClose={() => setDeleting(null)} onDone={(msg) => { setDeleting(null); onChanged(msg); }} />}
    </div>
  );
}

/** A Jigsaw's picture and titles. The titles are optional, so one without any shows its number. */
function JigsawCell({ p, name }) {
  const { en, gu } = p.title;
  const image = p.content?.image;
  return (
    <div className="jig-cell">
      {image ? <img src={imageSrc(image)} alt={`Picture of ${name}`} loading="lazy" /> : <span className="jig-none"><Icon name="puzzle" size={20} /></span>}
      <div>
        {en || gu ? <div className="cell-main" lang={en ? undefined : 'gu'}>{en || gu}</div> : <div className="cell-main muted">(no title)</div>}
        {en && gu && <div className="cell-sub" lang="gu">{gu}</div>}
        {!en && !gu && <div className="cell-sub">#{p.id}</div>}
        {!image && <div className="cell-sub">Picture missing</div>}
      </div>
    </div>
  );
}
