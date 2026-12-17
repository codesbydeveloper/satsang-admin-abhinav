import { useState } from 'react';
import { adminApi } from '../api';
import { useAuth } from '../auth';
import { Drawer, Err, Modal, useAction } from './ui';
import { Icon } from './icons';
import { AgePicker } from './QuestionEditor';
import {
  emptyPuzzle, fromPuzzle, LANGS, lettersOf, LIMITS, newRow, publishProblems, PUZZLE_DIFFICULTIES, puzzleBody, puzzleName, puzzlePatch, puzzleStatus,
  saveProblems, wordErrors, WORDS,
} from '../puzzles';
import { differenceBody, differencePublishProblems, differenceSaveProblems, emptyDifferencePuzzle, fromDifferencePuzzle } from '../differences';
import { emptyJigsaw, fromJigsaw, jigsawBody, jigsawPublishProblems, jigsawSaveProblems } from '../jigsaw';
import { DifferencesBoard, PicturePicker, PicturePickers } from './DifferencesEditor';
import JigsawPreview from './JigsawPreview';

// What differs per puzzle type. saveProblems(form, saved, puzzle) stops even a draft; publishProblems(form, puzzle) stops publishing.
const KINDS = {
  word_search: {
    label: 'Word Search', empty: emptyPuzzle, from: fromPuzzle, body: puzzleBody,
    saveProblems: (f, saved) => saveProblems(f, saved), publishProblems: (f) => publishProblems(f),
  },
  guess_difference: {
    label: 'Guess the Difference', empty: emptyDifferencePuzzle, from: fromDifferencePuzzle, body: differenceBody,
    saveProblems: (f, saved, p) => differenceSaveProblems(f, saved, p?.content), publishProblems: (f, p) => differencePublishProblems(f, p?.content),
  },
  jigsaw: {
    label: 'Jigsaw', empty: emptyJigsaw, from: fromJigsaw, body: jigsawBody, titleOptional: true,
    saveProblems: (f, saved) => jigsawSaveProblems(f, saved), publishProblems: (f, p) => jigsawPublishProblems(f, p?.content),
  },
};
const JIGSAW_PICTURE = { side: null, key: 'image', label: 'Picture' };
export const kindLabel = (type) => KINDS[type]?.label || type;

// Create / edit one puzzle in a side panel. A draft may be incomplete; publishing, and saving a published puzzle, needs both
// titles, an age group and the type's own content (Word Search: 5+ words per language; Guess the Difference: both pictures
// of the same shape and 3-10 differences). A Jigsaw needs an age group and its picture; its titles are optional.
// Props: type (for a new one), puzzle (backend view) or null for a new one; onChanged(message) after any save so the list reloads; onClose.
export default function PuzzleEditor({ type = 'word_search', puzzle: start, onChanged, onClose }) {
  const { isFull } = useAuth();
  const kind = KINDS[start?.type || type];
  const [puzzle, setPuzzle] = useState(start);
  const [initial, setInitial] = useState(() => (start ? kind.from(start) : kind.empty()));
  const [form, setForm] = useState(initial);
  const [problems, setProblems] = useState([]);    // from the last Save / Publish click
  const [notice, setNotice] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { busy, error, run } = useAction();

  const published = puzzle?.status === 'published';
  const patch = puzzle ? puzzlePatch(initial, form, kind.body) : null;
  const dirty = !puzzle || Object.keys(patch).length > 0;
  const status = puzzleStatus(puzzle?.status || 'draft');
  const draftProblems = kind.saveProblems(form, !!puzzle, puzzle);
  const blockers = [...draftProblems, ...kind.publishProblems(form, puzzle)];
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const adopt = (p, message) => {
    const f = kind.from(p);
    setPuzzle(p); setInitial(f); setForm(f);
    setNotice(message); onChanged?.(message);
  };
  // A picture was uploaded or removed: the saved puzzle changes, the unsaved edits stay.
  const pictureChanged = (p, message) => { setPuzzle(p); setNotice(message); setProblems([]); onChanged?.(message); };
  const persist = async () => {
    if (!puzzle) return (await adminApi.createPuzzle({ type: start?.type || type, ...kind.body(form) })).puzzle;
    if (!dirty) return puzzle;
    return (await adminApi.updatePuzzle(puzzle.id, patch)).puzzle;
  };
  const guard = (complete) => {
    const list = complete ? blockers : draftProblems;
    setProblems(list); setNotice(null);
    return list.length === 0;
  };

  const save = () => guard(published) && run(async () => {
    const p = await persist();
    adopt(p, puzzle ? 'Changes saved' : `Draft #${p.id} saved`);
  });
  const publish = () => guard(true) && run(async () => {
    const saved = await persist();
    if (saved !== puzzle) adopt(saved, null);   // kept as a draft if publishing fails
    const { puzzle: p } = await adminApi.puzzleStatus(saved.id, 'publish');
    adopt(p, `“${puzzleName(p)}” published`);
    onClose();
  });
  const unpublish = () => run(async () => {
    setProblems([]);
    adopt((await adminApi.puzzleStatus(puzzle.id, 'unpublish')).puzzle, 'Moved back to draft');
  });

  const common = (
    <>
      <h4 className="form-section">Puzzle</h4>
      <div className="form-grid">
        <label>Title (English)<input value={form.titleEn} onChange={set('titleEn')} maxLength={LIMITS.title} /></label>
        <label>Title (Gujarati)<input lang="gu" value={form.titleGu} onChange={set('titleGu')} maxLength={LIMITS.title} /></label>
        <label>Difficulty
          <select value={form.difficulty} onChange={set('difficulty')}>
            {PUZZLE_DIFFICULTIES.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
          </select>
        </label>
        <label>Sort order<input inputMode="numeric" value={form.sortOrder} onChange={set('sortOrder')} placeholder={puzzle ? undefined : 'Last'} /></label>
      </div>
      {kind.titleOptional && <p className="hint">The titles are optional for a {kind.label}.</p>}
      <AgePicker value={form.ageGroups} onChange={(ageGroups) => setForm({ ...form, ageGroups })} />
    </>
  );
  const blocking = (
    <>
      <h4 className="form-section">What still blocks publishing</h4>
      {blockers.length === 0
        ? <p className="notice success"><Icon name="check" size={16} />Nothing: this puzzle can be published.</p>
        : <ul className="problem-list" aria-label="What still blocks publishing">{blockers.map((m, i) => <li key={i}>{m}</li>)}</ul>}
    </>
  );

  const footer = (
    <div className="q-foot">
      <div className="row">
        {published && <button type="button" className="btn-secondary" disabled={busy || dirty} title={dirty ? 'Save your changes first' : undefined} onClick={unpublish}>Unpublish</button>}
        {puzzle && isFull && !published && <button type="button" className="link danger" disabled={busy} onClick={() => setConfirmDelete(true)}><Icon name="trash" size={16} />Delete</button>}
      </div>
      <div className="row">
        <button type="button" className="btn-secondary" onClick={save} disabled={busy || !dirty}>{published ? 'Save changes' : 'Save draft'}</button>
        {!published && <button type="button" onClick={publish} disabled={busy}>{busy && <span className="spinner" aria-hidden="true" />}Publish</button>}
      </div>
    </div>
  );

  return (
    <Drawer wide title={puzzle ? `${kind.label} #${puzzle.id}` : `New ${kind.label}`} onClose={() => { if (!busy) onClose(); }} footer={footer}>
      <div className="q-status">
        <span className={`pill ${status.tone}`}>{status.label}</span>
        {puzzle?.sample && <span className="pill info">Sample</span>}
        {dirty && puzzle && <span className="muted">Unsaved changes</span>}
      </div>
      {notice && <p className="notice success" role="status"><Icon name="check" size={16} />{notice}</p>}
      <Err error={error} />
      {Array.isArray(error?.details) && <ul className="problem-list" aria-label="Problems from the server">{error.details.map((d, i) => <li key={i}>{d.message}</li>)}</ul>}
      {problems.length > 0 && <ul className="problem-list" role="alert">{problems.map((m, i) => <li key={i}>{m}</li>)}</ul>}

      {kind === KINDS.word_search ? (
        <div className="q-editor">
          <div className="q-form">
            {common}
            {LANGS.map((l) => <WordList key={l.lang} l={l} rows={form[l.list]} onChange={(rows) => setForm({ ...form, [l.list]: rows })} />)}
            {blocking}
          </div>

          <div className="q-previews-wrap">
            <h4 className="form-section">Preview of the words</h4>
            <div className="q-previews">{LANGS.map((l) => <WordPreview key={l.lang} l={l} form={form} />)}</div>
            <p className="hint">Each box is one square of the grid. The app places the words.</p>
          </div>
        </div>
      ) : kind === KINDS.jigsaw ? (
        <div className="gd-editor">
          {common}
          <h4 className="form-section">Picture</h4>
          {puzzle ? <PicturePicker puzzle={puzzle} s={JIGSAW_PICTURE} disabled={busy} onUploaded={pictureChanged} />
            : <p className="hint">Save the draft first, then upload the picture.</p>}
          {puzzle?.content?.image && <JigsawPreview image={puzzle.content.image} ageGroups={form.ageGroups} difficulty={form.difficulty} />}
          {blocking}
        </div>
      ) : (
        <div className="gd-editor">
          {common}
          <h4 className="form-section">Pictures</h4>
          <PicturePickers puzzle={puzzle} disabled={busy} onUploaded={pictureChanged} />
          <h4 className="form-section">Differences</h4>
          <DifferencesBoard imageA={puzzle?.content?.imageA} imageB={puzzle?.content?.imageB} differences={form.differences} disabled={busy}
            onChange={(differences) => setForm({ ...form, differences })} />
          {blocking}
        </div>
      )}

      {confirmDelete && <DeletePuzzle puzzle={puzzle} onClose={() => setConfirmDelete(false)}
        onDone={(msg) => { setConfirmDelete(false); onChanged?.(msg); onClose(); }} />}
    </Drawer>
  );
}

function WordList({ l, rows, onChange }) {
  const errors = wordErrors(rows, l);
  const edit = (key, k) => (e) => onChange(rows.map((r) => (r.key === key ? { ...r, [k]: e.target.value } : r)));
  const n = rows.filter((r) => r.word.trim()).length;
  return (
    <section aria-label={`${l.name} words`}>
      <h4 className="form-section">{l.name} words <span className="hint">({n}; needs {WORDS.min} to {WORDS.max})</span></h4>
      <ol className="q-options">
        {rows.map((r, i) => (
          <li key={r.key}>
            <b className="q-pos">{i + 1}</b>
            <div>
              <div className="q-opt-texts">
                <input lang={l.lang} value={r.word} onChange={edit(r.key, 'word')} placeholder="Word" aria-label={`${l.name} word ${i + 1}`} aria-invalid={!!errors[r.key] || undefined} maxLength={LIMITS.word} />
                <input lang={l.lang} value={r.hint} onChange={edit(r.key, 'hint')} placeholder="Hint (optional)" aria-label={`${l.name} hint ${i + 1}`} maxLength={LIMITS.hint} />
              </div>
              {errors[r.key] && <span className="field-error">{errors[r.key]}</span>}
            </div>
            <button type="button" className="link danger" onClick={() => onChange(rows.filter((x) => x.key !== r.key))} aria-label={`Remove ${l.name} word ${i + 1}`} title="Remove"><Icon name="close" size={16} /></button>
          </li>
        ))}
      </ol>
      <button type="button" className="btn-secondary btn-sm" disabled={rows.length >= WORDS.max} onClick={() => onChange([...rows, newRow()])} aria-label={`Add ${l.name} word`}>
        <Icon name="plus" size={14} />Add word</button>
    </section>
  );
}

function WordPreview({ l, form }) {
  const words = form[l.list].filter((r) => r.word.trim());
  return (
    <section className="q-preview" aria-label={`${l.name} preview`}>
      <div className="q-preview-head"><b>{l.name}</b><span className="pill muted">{words.length} {words.length === 1 ? 'word' : 'words'}</span></div>
      <p className="q-preview-text" lang={l.lang}>{form[l.title].trim() || <span className="missing">{l.name} title missing</span>}</p>
      {words.length === 0 && <span className="missing">No {l.name} words</span>}
      <ul className="word-preview" lang={l.lang}>
        {words.map((r) => (
          <li key={r.key}>
            <span className="sr-only">{r.word.trim()}</span>
            <span className="word-letters" aria-hidden="true">{lettersOf(r.word).map((x, i) => <span key={i}>{x}</span>)}</span>
            {r.hint.trim() && <span className="hint">{r.hint.trim()}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function DeletePuzzle({ puzzle, onClose, onDone }) {
  const { busy, error, run } = useAction();
  return (
    <Modal title="Delete this puzzle?" tone="danger" onClose={() => { if (!busy) onClose(); }}>
      <p><b>{puzzleName(puzzle)}</b> is deleted for good, and removed from any day it is featured on. This cannot be undone.</p>
      <p className="muted">Recorded in the audit log.</p>
      <Err error={error} />
      <div className="modal-foot">
        <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="danger-btn" disabled={busy} onClick={() => run(async () => { await adminApi.deletePuzzle(puzzle.id); onDone(`“${puzzleName(puzzle)}” deleted`); })}>
          {busy && <span className="spinner" aria-hidden="true" />}Delete puzzle</button>
      </div>
    </Modal>
  );
}
