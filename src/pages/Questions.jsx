import { useEffect, useRef, useState } from 'react';
import { adminApi } from '../api';
import { AGE_GROUPS, ageGroupLabel, sortAgeKeys } from '../ageGroups';
import { Drawer, EmptyRow, Err, PageHead, Pager, RefreshButton, useAction, useToast } from '../components/ui';
import { Icon } from '../components/icons';
import QuestionEditor from '../components/QuestionEditor';
import {
  ageGroupsOf, correctPercent, DEFAULT_TEXT_LIMITS, DIFFICULTIES, difficultyLabel, EMPTY_FILTERS, filterParams, groupsOf, modeLabel, MODES, modesOf, saveBlob,
  questionLengthProblems, sheetError, skipReason,
  statusOf, STATUSES, textLimitsOf, typeLabel, TYPES, uploadErrorMessage, USE_IN, useInLabel,
} from '../questions';

// Question Bank (M3 chunk 3.1B; backend 3.1A /admin/questions). Full Admin + Content Editor; deleting is Full Admin only
// (in the editor). One bank for Quizzes, Bhakti Blast, Cricket Quest, Daily Challenges and Puzzles. Only published
// questions in an active quiz group reach the app.
const PAGE_SIZE = 25;
const BULK = [
  { action: 'publish', label: 'Publish', to: 'published', done: 'published' },
  { action: 'unpublish', label: 'Unpublish', to: 'draft', done: 'moved to draft' },
  { action: 'archive', label: 'Archive', to: 'archived', done: 'archived' },
];

// "Too long" has no server filter: every question of the other filters is read (100 a page, the server's most) and
// checked here, then paged like the server does.
async function tooLongPage(params, page, limits) {
  const all = [];
  for (let p = 1; ; p++) {
    const r = await adminApi.questions({ ...params, page: p, pageSize: 100 });
    all.push(...r.questions);
    if (!r.questions.length || all.length >= r.total) break;
  }
  const long = all.filter((q) => questionLengthProblems(q, limits).length > 0);
  const at = Math.min(page, Math.max(1, Math.ceil(long.length / PAGE_SIZE)));   // the last one of a page was shortened
  return { questions: long.slice((at - 1) * PAGE_SIZE, at * PAGE_SIZE), total: long.length, page: at };
}

export default function Questions() {
  const [tab, setTab] = useState('list');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [groups, setGroups] = useState([]);
  const [limits, setLimits] = useState(DEFAULT_TEXT_LIMITS);
  const [selected, setSelected] = useState(() => new Set());
  const [editing, setEditing] = useState(null);   // null | 'new' | question
  const [importing, setImporting] = useState(false);
  const [bulk, setBulk] = useState(null);         // { running, label, done, failed: [{ id, message }] }
  const [exporting, setExporting] = useState(false);
  const { busy, error, run } = useAction();
  const toast = useToast();

  const latest = useRef(0);   // a slow "Too long" read must not replace the list of a newer filter
  const load = () => run(async () => {
    const mine = ++latest.current;
    const params = filterParams(filters);
    const r = filters.tooLong ? await tooLongPage(params, page, limits) : await adminApi.questions({ ...params, page, pageSize: PAGE_SIZE });
    if (mine !== latest.current) return;
    setData(r);
    if (filters.tooLong && r.page !== page) setPage(r.page);
    setSelected((s) => new Set([...s].filter((id) => r.questions.some((q) => q.id === id))));
  });
  const loadGroups = () => adminApi.quizGroups().then((r) => setGroups(r.quizGroups)).catch(() => { /* the filter just lists no groups */ });
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [filters, page, filters.tooLong ? limits : null]);
  useEffect(() => {
    loadGroups();
    adminApi.questionConfig().then((r) => setLimits(textLimitsOf(r))).catch(() => { /* keep the defaults */ });
  }, []);

  const update = (patch) => { setFilters((f) => ({ ...f, ...patch })); setPage(1); };
  const clear = () => { setFilters(EMPTY_FILTERS); setSearch(''); setPage(1); };
  const filtered = Object.values(filters).some(Boolean);
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const rows = data?.questions || [];
  const allChecked = rows.length > 0 && rows.every((q) => selected.has(q.id));
  const toggle = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const groupChoices = groups.filter((g) => !filters.mode || g.mode === filters.mode);

  const changed = (msg) => { if (msg) toast.show(msg); load(); loadGroups(); };

  // One request per question (the backend has no bulk endpoint). Questions already in the target status are left alone.
  const runBulk = async (b) => {
    const chosen = rows.filter((q) => selected.has(q.id));
    const todo = chosen.filter((q) => q.status !== b.to);
    setBulk({ running: true, label: b.label, done: 0, unchanged: chosen.length - todo.length, failed: [] });
    let done = 0; const failed = [];
    for (const q of todo) {
      try { await adminApi.questionStatus(q.id, b.action); done += 1; } catch (e) { failed.push({ id: q.id, message: e.details?.[0]?.message || e.message }); }
      setBulk((s) => ({ ...s, done, failed: [...failed] }));
    }
    setBulk({ running: false, label: b.label, verb: b.done, done, unchanged: chosen.length - todo.length, failed });
    setSelected(new Set());
    load();
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { blob, filename } = await adminApi.exportQuestionsCsv(filterParams(filters));
      saveBlob(blob, filename);
      toast.show('CSV downloaded');
    } catch (e) { toast.show(e.message, 'error'); } finally { setExporting(false); }
  };

  return (
    <div className="page">
      <PageHead title="Questions" subtitle="One bank for Quizzes, Bhakti Blast, Cricket Quest, Daily Challenges and Puzzles. Only published questions in an active quiz group reach the app.">
        <button type="button" className="btn-secondary" onClick={() => setImporting(true)}><Icon name="upload" size={16} />Import</button>
        <button type="button" className="btn-secondary" onClick={exportCsv} disabled={exporting || !!filters.tooLong}
          title={filters.tooLong ? 'The export cannot use the “Too long” filter: clear it first' : 'Every question matching the current filters'}>
          <Icon name="download" size={16} />{exporting ? 'Exporting…' : 'Export CSV'}</button>
        <button type="button" onClick={() => setEditing('new')}><Icon name="plus" size={16} />New question</button>
      </PageHead>

      <div className="tabs card-tabs" role="group" aria-label="View">
        <button type="button" aria-pressed={tab === 'list'} onClick={() => setTab('list')}>Questions</button>
        <button type="button" aria-pressed={tab === 'counts'} onClick={() => setTab('counts')}>Published counts</button>
      </div>

      {tab === 'counts' ? <CountsPanel /> : (
        <div className="card flush">
          <form className="toolbar users-toolbar" onSubmit={(e) => { e.preventDefault(); update({ search: search.trim() }); }}>
            <div className="ut-search">
              <div className="search">
                <Icon name="search" size={16} />
                <input placeholder="Search question, options, explanation or #id" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search questions" />
              </div>
              <button disabled={busy}>Search</button>
            </div>
            <div className="q-filters">
              <Select label="Mode" value={filters.mode} onChange={(v) => update({ mode: v, quizGroupId: '' })} options={MODES} />
              <Select label="Age group" value={filters.ageGroup} onChange={(v) => update({ ageGroup: v })} options={AGE_GROUPS} />
              <label className="ut-field"><span className="ut-label">Quiz group</span>
                <select value={filters.quizGroupId} onChange={(e) => update({ quizGroupId: e.target.value })} aria-label="Quiz group">
                  <option value="">All</option>
                  <option value="none">No group</option>
                  {groupChoices.map((g) => <option key={g.id} value={String(g.id)}>{filters.mode ? '' : `${modeLabel(g.mode)} · `}{g.name.en}</option>)}
                </select>
              </label>
              <Select label="Type" value={filters.type} onChange={(v) => update({ type: v })} options={TYPES} />
              <Select label="Difficulty" value={filters.difficulty} onChange={(v) => update({ difficulty: v })} options={DIFFICULTIES} />
              <Select label="Status" value={filters.status} onChange={(v) => update({ status: v })} options={STATUSES} />
              <Select label="Use in" value={filters.useIn} onChange={(v) => update({ useIn: v })} options={USE_IN} />
              <Select label="Text length" value={filters.tooLong} onChange={(v) => update({ tooLong: v })} options={[{ key: 'yes', label: 'Too long' }]} />
              <div className="ut-actions">
                <RefreshButton loading={busy && !!data} onClick={load} />
                <button type="button" className="btn-secondary" onClick={clear} disabled={!filtered && !search}>Clear</button>
              </div>
            </div>
          </form>

          {selected.size > 0 && (
            <div className="bulk-bar" role="region" aria-label="Bulk actions">
              <b>{selected.size} selected</b>
              {BULK.map((b) => <button key={b.action} type="button" className="btn-secondary btn-sm" disabled={bulk?.running} onClick={() => runBulk(b)}>{b.label}</button>)}
              <button type="button" className="link" onClick={() => setSelected(new Set())}>Clear selection</button>
            </div>
          )}
          {bulk && <BulkResult bulk={bulk} onClose={() => setBulk(null)} />}
          {error && <div style={{ padding: '12px 20px 0' }}><Err error={error} /></div>}

          <div className="table-scroll">
            <table aria-label="Questions" className="q-table">
              <thead><tr>
                <th className="check-col"><input type="checkbox" aria-label="Select all on this page" checked={allChecked} disabled={!rows.length}
                  onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((q) => q.id)) : new Set())} /></th>
                <th>Question</th><th>Type</th><th>Quiz group</th><th>Age groups</th><th>Difficulty</th><th>Status</th>
                <th className="num" title="Share of answers in the app that were correct">Answered correctly</th><th className="num">Actions</th>
              </tr></thead>
              <tbody>
                {!data && !error && <EmptyRow cols={9} icon="quiz">Loading…</EmptyRow>}
                {data && rows.length === 0 && <EmptyRow cols={9} icon="quiz">No questions{filtered ? ' match these filters' : ' yet'}.</EmptyRow>}
                {rows.map((q) => <QuestionRow key={q.id} q={q} checked={selected.has(q.id)} onCheck={() => toggle(q.id)} onEdit={() => setEditing(q)} allGroups={groups} limits={limits} />)}
              </tbody>
            </table>
          </div>
          <Pager page={page} pages={pages} total={data?.total} noun="questions" onPage={setPage} />
        </div>
      )}

      {editing && <QuestionEditor question={editing === 'new' ? null : editing} groups={groups} mode={filters.mode || 'satsang'} limits={limits}
        onChanged={changed} onClose={() => setEditing(null)} />}
      {importing && <ImportDrawer onClose={() => setImporting(false)} onImported={(msg) => { setImporting(false); changed(msg); }} />}
      {toast.element}
    </div>
  );
}

function Select({ label, value, onChange, options }) {
  return (
    <label className="ut-field"><span className="ut-label">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        <option value="">All</option>
        {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
      </select>
    </label>
  );
}

export function AgeChips({ keys }) {
  // One chip per name, in age order: both old Kishor keys read "Kishor/Kishori (old)". An unknown key is shown as is, last.
  const ordered = sortAgeKeys(keys);
  const labels = [...new Set([...ordered, ...keys.filter((k) => !ordered.includes(k))].map(ageGroupLabel))];
  if (!labels.length) return <span className="pill err">None</span>;
  if (AGE_GROUPS.every((g) => labels.includes(g.label)) && labels.length === AGE_GROUPS.length) return <span className="pill info">All ages</span>;
  const shown = labels.slice(0, 3);
  return (
    <div className="age-chips" title={labels.join(', ')}>
      {shown.map((l) => <span key={l} className="pill">{l}</span>)}
      {labels.length > 3 && <span className="pill muted">+{labels.length - 3}</span>}
    </div>
  );
}

function QuestionRow({ q, checked, onCheck, onEdit, allGroups, limits }) {
  const st = statusOf(q.status);
  const pct = correctPercent(q.stats);
  const blockers = q.status !== 'published' ? (q.publishProblems || []).length : 0;
  const groups = groupsOf(q, allGroups);
  const long = questionLengthProblems(q, limits);
  return (
    <tr className={checked ? 'selected' : undefined}>
      <td className="check-col"><input type="checkbox" checked={checked} onChange={onCheck} aria-label={`Select question ${q.id}`} /></td>
      <td className="q-cell">
        <div className="cell-main">{q.text.en || <span className="muted">No English</span>}</div>
        {q.text.gu ? <div className="cell-sub" lang="gu">{q.text.gu}</div> : <div className="cell-sub">No Gujarati</div>}
        <div className="cell-sub q-modes">{modesOf(q).map((m) => <span key={m} className="pill brand">{modeLabel(m)}</span>)}
          {' '}#{q.id} · {useInLabel(q.useIn)}{q.image ? ' · picture' : ''}{q.sample ? ' · sample' : ''}
          {long.length > 0 && <> <span className="pill err" title={long.map((p) => p.message).join('\n')}>Too long</span></>}</div>
      </td>
      <td>{typeLabel(q.type)}</td>
      <td>{groups.length === 0 ? <span className="muted">—</span>
        : groups.map((g) => <div key={g.id}>{g.name.en}</div>)}</td>
      <td><AgeChips keys={ageGroupsOf(q)} /></td>
      <td>{difficultyLabel(q.difficulty)}</td>
      <td><span className={`pill ${st.tone}`}>{st.label}</span>
        {blockers > 0 && <div className="cell-sub" title={q.publishProblems.map((p) => p.message).join('\n')}>{blockers} to fix before publishing</div>}</td>
      <td className="num">{pct == null ? <span className="muted">—</span> : <><b>{pct}%</b><div className="cell-sub">of {q.stats.timesAnswered.toLocaleString()}</div></>}</td>
      <td className="num"><button type="button" className="link" onClick={onEdit} aria-label={`Edit question ${q.id}`}><Icon name="edit" size={16} />Edit</button></td>
    </tr>
  );
}

function BulkResult({ bulk, onClose }) {
  if (bulk.running) return <p className="notice info bulk-note" role="status">{bulk.label}: {bulk.done} done{bulk.failed.length ? `, ${bulk.failed.length} failed` : ''}…</p>;
  return (
    <div className={`notice ${bulk.failed.length ? 'danger' : 'success'} bulk-note`} role="status">
      <div>
        <b>{bulk.done} {bulk.done === 1 ? 'question' : 'questions'} {bulk.verb}.</b>
        {bulk.unchanged > 0 && ` ${bulk.unchanged} already were.`}
        {bulk.failed.length > 0 && <>
          {` ${bulk.failed.length} could not be changed:`}
          <ul className="problem-list">{bulk.failed.map((f) => <li key={f.id}>#{f.id}: {f.message}</li>)}</ul>
        </>}
      </div>
      <button type="button" className="link" onClick={onClose}>Dismiss</button>
    </div>
  );
}

// Published questions per mode, age group and quiz group; below the threshold (20) is highlighted.
export function CountsPanel() {
  const [useIn, setUseIn] = useState('');
  const [data, setData] = useState(null);
  const { busy, error, run } = useAction();
  const load = () => run(async () => setData(await adminApi.questionCounts(useIn || undefined)));
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [useIn]);
  const cell = (c) => <td className={`num${c.warning ? ' count-warn' : ''}`}>{c.published}{c.warning && <span className="sr-only"> (below {data.threshold})</span>}</td>;
  return (
    <div className="counts">
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Count questions usable in">
          {[['', 'All'], ['quizzes', 'Quizzes'], ['games', 'Games']].map(([k, l]) => <button key={k} type="button" aria-pressed={useIn === k} onClick={() => setUseIn(k)}>{l}</button>)}
        </div>
        <RefreshButton loading={busy} onClick={load} />
        {data && <span className="info-note"><span className="count-warn legend-box" aria-hidden="true" />Fewer than {data.threshold} published questions</span>}
      </div>
      <Err error={error} />
      {!data && !error && <p className="muted">Loading…</p>}
      {data && data.modes.map((m) => (
        <section key={m.mode} className="panel counts-mode" aria-label={`${modeLabel(m.mode)} counts`}>
          <div className="panel-head">
            <h3>{modeLabel(m.mode)}</h3>
            <span className={`pill ${m.warning ? 'warn' : 'ok'}`}>{m.published} published</span>
          </div>
          {m.withoutGroup > 0 && <p className="hint">{m.withoutGroup} published without a quiz group.</p>}
          <div className="table-scroll">
            <table className="counts-table">
              <thead><tr><th>Quiz group</th><th className="num">All ages</th>{m.ageGroups.map((a) => <th key={a.key} className="num">{a.label}</th>)}</tr></thead>
              <tbody>
                <tr className="counts-total"><th scope="row">Every group</th>{cell(m)}{m.ageGroups.map((a) => <td key={a.key} className={`num${a.warning ? ' count-warn' : ''}`}>{a.published}</td>)}</tr>
                {m.quizGroups.map((g) => (
                  <tr key={g.id}>
                    <th scope="row">{g.name.en}{!g.active && <span className="pill muted tag">Inactive</span>}</th>
                    {cell(g)}
                    {g.ageGroups.map((a) => <td key={a.key} className={`num${a.warning ? ' count-warn' : ''}`}>{a.published}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}

// Group names of an import row (new layout: quizGroups; old layout: one quizGroup name), as " · a, b".
const importGroupNames = (q) => {
  const names = q.quizGroups?.length ? q.quizGroups : (q.quizGroup ? [q.quizGroup] : []);
  return names.length ? ` · ${names.join(', ')}` : '';
};
const ROW_TONES = { ready: ['Ready', 'ok'], error: ['Error', 'err'], skipped: ['Skipped', 'muted'] };

// Import: template → upload .xlsx / .csv → preview with row-by-row errors / warnings → confirm (arrives as drafts).
export function ImportDrawer({ onClose, onImported }) {
  const [preview, setPreview] = useState(null);
  const [show, setShow] = useState('all');
  const [progress, setProgress] = useState(null);
  const [problem, setProblem] = useState(null);
  const [result, setResult] = useState(null);
  const abort = useRef(null);
  const input = useRef(null);
  const confirm = useAction();

  const template = async (format) => {
    setProblem(null);
    try { const { blob, filename } = await adminApi.questionTemplate(format); saveBlob(blob, filename); } catch (e) { setProblem(e.message); }
  };
  const choose = async (file) => {
    setProblem(null); setPreview(null); confirm.setError(null);
    const bad = sheetError(file);
    if (bad) { setProblem(bad); return; }
    abort.current = new AbortController();
    setProgress(0);
    try { setPreview(await adminApi.previewQuestionImport(file, { onProgress: setProgress, signal: abort.current.signal })); setShow('all'); } catch (e) { if (e.code !== 'ABORTED') setProblem(uploadErrorMessage(e)); } finally { setProgress(null); if (input.current) input.current.value = ''; }
  };
  const doImport = () => confirm.run(async () => setResult(await adminApi.confirmQuestionImport(preview.importId)));
  const s = preview?.summary;
  const rows = (preview?.rows || []).filter((r) => show === 'all' || r.status === show || (show === 'warnings' && r.warnings.length));

  const footer = result
    ? <button type="button" onClick={() => onImported(`${result.imported} ${result.imported === 1 ? 'question' : 'questions'} imported as drafts`)}>Done</button>
    : <>
        <button type="button" className="btn-secondary" onClick={onClose} disabled={confirm.busy}>Cancel</button>
        <button type="button" onClick={doImport} disabled={!s || !s.ready || confirm.busy}>
          {confirm.busy && <span className="spinner" aria-hidden="true" />}{s ? `Import ${s.ready} ${s.ready === 1 ? 'question' : 'questions'} as drafts` : 'Import'}</button>
      </>;

  return (
    <Drawer wide title="Import questions" onClose={() => { if (!confirm.busy && progress === null) onClose(); }} footer={<div className="row" style={{ marginLeft: 'auto' }}>{footer}</div>}>
      {result ? (
        <div role="status">
          <p className="notice success"><Icon name="check" size={16} /><span><b>{result.imported}</b> {result.imported === 1 ? 'question' : 'questions'} imported as drafts. Review and publish them from the list.</span></p>
          {result.createdQuizGroups?.length > 0 && <p>New quiz groups: {result.createdQuizGroups.map((g) => `${g.name} (${modeLabel(g.mode)})`).join(', ')}. Add their Gujarati names on the Quiz groups page.</p>}
          {(result.summary.skipped > 0 || result.summary.errors > 0) && <p className="muted">{result.summary.skipped} skipped, {result.summary.errors} with errors (not imported).</p>}
        </div>
      ) : <>
        <h4 className="form-section">1. Template</h4>
        <p className="hint">Fill in the client’s question template: tab “Questions”, 27 columns (A to AA), matched by their header names. Only rows with Status “Reviewed - ready to import” are imported; everything arrives as a draft.</p>
        <p className="hint">MODE, QUIZ GROUP / TOPIC and AGE GROUPS are multi-select: put several values in one cell, separated by commas (for example “Satsang, Sanatan” or “All Age Groups”, which means all 8). One question can be in both modes; each quiz group must already exist and belong to one of the row’s modes. Sheets in the older layout still import as before.</p>
        <div className="row">
          <button type="button" className="btn-secondary btn-sm" onClick={() => template('xlsx')}><Icon name="download" size={14} />Template (.xlsx)</button>
          <button type="button" className="btn-secondary btn-sm" onClick={() => template('csv')}><Icon name="download" size={14} />Template (.csv)</button>
        </div>

        <h4 className="form-section">2. Upload the sheet</h4>
        <label className="btn-secondary btn-sm file-btn">
          <Icon name="upload" size={14} />{preview ? 'Upload another file' : 'Choose .xlsx or .csv'}
          <input ref={input} type="file" accept=".xlsx,.csv" disabled={progress !== null || confirm.busy} onChange={(e) => choose(e.target.files?.[0])} aria-label="Question sheet" />
        </label>
        <p className="hint">Up to 5 MB. Nothing is saved until you confirm.</p>
        {progress !== null && (
          <div className="upload-progress">
            <progress max={100} value={progress} aria-label="Upload progress" />
            <span>{progress < 100 ? `Uploading… ${progress}%` : 'Checking every row…'}</span>
            <button type="button" className="link" onClick={() => abort.current?.abort()}>Cancel</button>
          </div>
        )}
        {problem && <p className="field-error" role="alert">{problem}</p>}

        {preview && <>
          <h4 className="form-section">3. Check the rows</h4>
          <p className="muted">{preview.fileName} · {s.rows} rows · preview kept for 1 hour</p>
          <div className="import-summary">
            <span className="pill ok">{s.ready} ready</span>
            <span className={`pill ${s.errors ? 'err' : 'muted'}`}>{s.errors} with errors</span>
            <span className="pill muted">{s.skipped} skipped</span>
            {s.newQuizGroups.length > 0 && <span className="pill info">{s.newQuizGroups.length} new quiz {s.newQuizGroups.length === 1 ? 'group' : 'groups'}</span>}
          </div>
          {s.newQuizGroups.length > 0 && <p className="hint">Will be created: {s.newQuizGroups.map((g) => `${g.name} (${modeLabel(g.mode)})`).join(', ')}.</p>}
          {s.errors > 0 && <p className="hint">Rows with errors are left out. Fix them in the sheet and upload it again to include them.</p>}
          <div className="segmented" role="group" aria-label="Show rows">
            {[['all', 'All'], ['ready', 'Ready'], ['error', 'Errors'], ['warnings', 'Warnings'], ['skipped', 'Skipped']].map(([k, l]) =>
              <button key={k} type="button" aria-pressed={show === k} onClick={() => setShow(k)}>{l}</button>)}
          </div>
          <div className="table-scroll">
            <table className="import-table" aria-label="Import preview">
              <thead><tr><th>Row</th><th>Status</th><th>Question</th><th>Problems</th></tr></thead>
              <tbody>
                {rows.length === 0 && <EmptyRow cols={4}>No rows here.</EmptyRow>}
                {rows.map((r) => {
                  const [label, tone] = ROW_TONES[r.status] || [r.status, 'muted'];
                  return (
                    <tr key={r.row} className={`imp-${r.status}`}>
                      <td>{r.row}</td>
                      <td><span className={`pill ${tone}`}>{label}</span></td>
                      <td>{r.question ? <>
                        <div className="cell-main">{r.question.text.en || '—'}</div>
                        {r.question.text.gu && <div className="cell-sub" lang="gu">{r.question.text.gu}</div>}
                        <div className="cell-sub">{modesOf(r.question).map(modeLabel).join(' + ')} · {typeLabel(r.question.type)}{importGroupNames(r.question)}</div>
                      </> : <span className="muted">—</span>}</td>
                      <td>
                        {r.status === 'skipped' && <div className="muted">{skipReason(r)}</div>}
                        {r.errors.length > 0 && <ul className="problem-list">{r.errors.map((e, i) => <li key={i}>{e.column ? <b>{e.column}: </b> : null}{e.message}</li>)}</ul>}
                        {r.warnings.length > 0 && <ul className="warn-list">{r.warnings.map((w, i) => <li key={i}>{w.column ? <b>{w.column}: </b> : null}{w.message}</li>)}</ul>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>}
        <Err error={confirm.error} />
      </>}
    </Drawer>
  );
}
