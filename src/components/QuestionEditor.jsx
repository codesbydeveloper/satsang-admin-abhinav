import { useEffect, useMemo, useRef, useState } from 'react';
import { adminApi } from '../api';
import { useAuth } from '../auth';
import { AGE_GROUPS } from '../ageGroups';
import { Drawer, Err, Modal, useAction } from './ui';
import { Icon } from './icons';
import {
  addOption, changeType, DEFAULT_TEXT_LIMITS, DIFFICULTIES, emptyForm, fromQuestion, imageError, lengthProblems, lengthTone, LIMITS, markCorrect, modeGroupWarning, modeLabel, MODES,
  moveOption, patchOf, removeOption, shuffleItems, statusOf, structureProblems, textLength, toBody, toggleGroup, toggleMode, typeLabel, typeLimits,
  TYPES, uploadErrorMessage, USE_IN,
} from '../questions';

// Create / edit one question in a side panel (M3 chunk 3.1B). Save draft, Publish, Duplicate, picture, bilingual preview and
// the server's "what still blocks publishing" list. Props: question (backend view) or null for a new one; groups (every quiz
// group, both modes); mode (default for a new one); limits ({ question, option }: most characters per text); onChanged(message) after any save so the list reloads; onClose.
export default function QuestionEditor({ question: start, groups, mode = 'satsang', limits = DEFAULT_TEXT_LIMITS, onChanged, onClose }) {
  const { isFull } = useAuth();
  const [question, setQuestion] = useState(start);
  const [initial, setInitial] = useState(() => (start ? fromQuestion(start) : emptyForm(mode)));
  const [form, setForm] = useState(initial);
  const [touched, setTouched] = useState(false);
  const [notice, setNotice] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { busy, error, run, setError } = useAction();

  const patch = question ? patchOf(initial, form) : null;
  const dirty = !question || Object.keys(patch).length > 0;
  const problems = structureProblems(form);
  const tooLong = lengthProblems(form, limits);   // the server refuses these on every save, drafts too
  const longTitle = tooLong.map((p) => p.message).join('\n') || undefined;
  const status = statusOf(question?.status || 'draft');
  // Only the groups of the ticked modes, Satsang first (MODES order), then the page's own order.
  const modeGroups = MODES.flatMap((m) => (form.modes.includes(m.key) ? groups.filter((g) => g.mode === m.key) : []));
  const bothModes = form.modes.length > 1;
  const groupWarning = modeGroupWarning(form, groups);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const setOpt = (i, k) => (e) => setForm({ ...form, options: form.options.map((o, j) => (j === i ? { ...o, [k]: e.target.value } : o)) });

  // Opening an existing question: load it fresh from the server (the list row may be older or shorter), unless the
  // admin has already started editing. A failed load keeps the list row's values.
  const formRef = useRef(form); formRef.current = form;
  const initialRef = useRef(initial); initialRef.current = initial;
  const questionRef = useRef(question); questionRef.current = question;
  useEffect(() => {
    if (!start?.id) return undefined;
    let live = true;
    adminApi.question(start.id).then((r) => {
      // skip if the admin has edited, or a save / status change already replaced the question
      if (!live || !r?.question || formRef.current !== initialRef.current || questionRef.current !== start) return;
      const f = fromQuestion(r.question);
      setQuestion(r.question); setInitial(f); setForm(f);
    }).catch(() => { /* keep the list row */ });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start?.id]);

  const adopt = (q, message) => {
    const f = fromQuestion(q);
    setQuestion(q); setInitial(f); setForm(f); setTouched(false);
    setNotice(message); onChanged?.(message);
  };
  // Saves the form (create or the changed fields) and returns the saved question.
  const persist = async () => {
    if (!question) return (await adminApi.createQuestion(toBody(form))).question;
    if (!dirty) return question;
    return (await adminApi.updateQuestion(question.id, patch)).question;
  };
  const guard = () => { setTouched(true); setNotice(null); return problems.length === 0 && tooLong.length === 0; };

  const saveDraft = () => guard() && run(async () => {
    const q = await persist();
    adopt(q, question ? 'Changes saved' : `Draft #${q.id} saved`);
  });
  const publish = () => guard() && run(async () => {
    const saved = await persist();
    if (saved !== question) adopt(saved, null);
    try {
      const { question: q } = await adminApi.questionStatus(saved.id, 'publish');
      adopt(q, `Question #${q.id} published`);
      onClose();
    } catch (e) {
      if (e.code === 'QUESTION_NOT_PUBLISHABLE' && saved !== question) {
        setNotice('Saved as a draft. It cannot be published yet: see “What still blocks publishing”.');
      }
      throw e;
    }
  });
  const setStatus = (action, msg) => run(async () => { const { question: q } = await adminApi.questionStatus(question.id, action); adopt(q, msg); });
  const duplicate = () => run(async () => {
    const { question: q } = await adminApi.duplicateQuestion(question.id);
    adopt(q, `Copy saved as draft #${q.id} (you are now editing the copy)`);
  });

  const footer = (
    <div className="q-foot">
      <div className="row">
        {question && <button type="button" className="btn-secondary" onClick={duplicate} disabled={busy || dirty}
          title={dirty ? 'Save your changes first' : 'Make a draft copy of this question'}><Icon name="copy" size={16} />Duplicate</button>}
        {question?.status === 'published' && <button type="button" className="btn-secondary" disabled={busy || dirty} onClick={() => setStatus('unpublish', 'Moved back to draft')}>Unpublish</button>}
        {question && question.status !== 'archived' && <button type="button" className="btn-secondary" disabled={busy || dirty} onClick={() => setStatus('archive', 'Question archived')}>Archive</button>}
        {question && isFull && <button type="button" className="link danger" disabled={busy} onClick={() => setConfirmDelete(true)}><Icon name="trash" size={16} />Delete</button>}
      </div>
      <div className="row">
        {tooLong.length > 0 && <span className="field-error" role="status">Shorten the texts marked “Too long” to save.</span>}
        <button type="button" className="btn-secondary" onClick={saveDraft} disabled={busy || !dirty || tooLong.length > 0} title={longTitle}>
          {question && question.status !== 'draft' ? 'Save changes' : 'Save draft'}</button>
        {question?.status !== 'published' && <button type="button" onClick={publish} disabled={busy || tooLong.length > 0} title={longTitle}>
          {busy && <span className="spinner" aria-hidden="true" />}Publish</button>}
      </div>
    </div>
  );

  return (
    <Drawer wide title={question ? `Question #${question.id}` : 'New question'} onClose={() => { if (!busy) onClose(); }} footer={footer}>
      <div className="q-status">
        <span className={`pill ${status.tone}`}>{status.label}</span>
        {question?.sample && <span className="pill info">Sample</span>}
        {dirty && question && <span className="muted">Unsaved changes</span>}
      </div>
      {notice && <p className="notice success" role="status"><Icon name="check" size={16} />{notice}</p>}
      <Err error={error} />
      {error?.details?.length > 0 && (
        <ul className="problem-list" aria-label="Problems from the server">{error.details.map((d, i) => <li key={i}>{d.message}</li>)}</ul>
      )}

      <div className="q-editor">
        <div className="q-form">
          <h4 className="form-section">Where it is used</h4>
          <div className="form-grid">
            <fieldset className="full mode-picks">
              <legend>Modes <span className="hint">(at least one; a question can be in both)</span></legend>
              {MODES.map((m) => {
                const on = form.modes.includes(m.key);
                const last = on && form.modes.length === 1;
                return (
                  <label key={m.key} className="inline check" title={last ? 'At least one mode is needed' : undefined}>
                    <input type="checkbox" checked={on} disabled={last}
                      onChange={(e) => setForm(toggleMode(form, m.key, e.target.checked, groups))} />{m.label}
                  </label>
                );
              })}
            </fieldset>
            <fieldset className="full group-picks">
              <legend>Quiz groups <span className="hint">({form.quizGroupIds.length} chosen{bothModes ? ', from both modes' : ''})</span></legend>
              {modeGroups.length === 0 && <p className="hint">No quiz groups in {form.modes.map(modeLabel).join(' or ')} yet.</p>}
              {modeGroups.map((g) => (
                <label key={g.id} className="inline check">
                  <input type="checkbox" checked={form.quizGroupIds.includes(Number(g.id))}
                    onChange={(e) => setForm(toggleGroup(form, g.id, e.target.checked))} />
                  {bothModes ? `${modeLabel(g.mode)} · ` : ''}{g.name.en}{g.active ? '' : ' (inactive)'}
                </label>
              ))}
            </fieldset>
            {groupWarning && <p className="notice warn full" role="status">{groupWarning}</p>}
            <label>Type
              <select value={form.type} onChange={(e) => setForm(changeType(form, e.target.value))}>
                {TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </select>
            </label>
            <label>Difficulty
              <select value={form.difficulty} onChange={set('difficulty')}>
                {DIFFICULTIES.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
              </select>
            </label>
            <label className="full">Use in
              <select value={form.useIn} onChange={set('useIn')}>
                {USE_IN.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}
              </select>
            </label>
          </div>
          <AgePicker value={form.ageGroups} onChange={(ageGroups) => setForm({ ...form, ageGroups })} />

          <h4 className="form-section">Question</h4>
          <div className="counted">
            <label>English<textarea rows={2} value={form.textEn} onChange={set('textEn')} maxLength={LIMITS.text} {...counted('q-count-en', form.textEn, limits.question)} /></label>
            <TextCounter id="q-count-en" text={form.textEn} max={limits.question} />
          </div>
          <div className="counted">
            <label>Gujarati<textarea rows={2} lang="gu" value={form.textGu} onChange={set('textGu')} maxLength={LIMITS.text} {...counted('q-count-gu', form.textGu, limits.question)} /></label>
            <TextCounter id="q-count-gu" text={form.textGu} max={limits.question} />
          </div>

          <OptionsEditor form={form} setForm={setForm} setOpt={setOpt} max={limits.option} />
          {touched && problems.length > 0 && (
            <ul className="problem-list" role="alert">{problems.map((p, i) => <li key={i}>{p.message}</li>)}</ul>
          )}

          <h4 className="form-section">Picture (optional)</h4>
          <ImagePicker question={question} disabled={busy} onUploaded={(q, msg) => adopt(q, msg)} setError={setError} />

          <h4 className="form-section">Explanation (optional, shown after answering)</h4>
          <label>English<textarea rows={2} value={form.explanationEn} onChange={set('explanationEn')} maxLength={LIMITS.explanation} /></label>
          <label>Gujarati<textarea rows={2} lang="gu" value={form.explanationGu} onChange={set('explanationGu')} maxLength={LIMITS.explanation} /></label>

          <h4 className="form-section">What still blocks publishing</h4>
          <Blockers question={question} dirty={dirty} />
        </div>

        <div className="q-previews-wrap">
          <h4 className="form-section">Preview in the app</h4>
          <QuestionPreview form={form} image={question?.image} />
        </div>
      </div>

      {confirmDelete && <DeleteQuestion question={question} onClose={() => setConfirmDelete(false)}
        onDone={(msg) => { setConfirmDelete(false); onChanged?.(msg); onClose(); }} />}
    </Drawer>
  );
}

// "87 / 120" under a text: grey, amber above 90 % of the limit, red with "Too long" past it. Counted like the server.
function TextCounter({ id, text, max }) {
  const n = textLength(text);
  const tone = lengthTone(n, max);
  return <span id={id} className={`text-count ${tone}`}>{n} / {max}{tone === 'over' && ' · Too long'}</span>;
}
// Ties a field to its counter for screen readers.
const counted = (id, text, max) => ({ 'aria-describedby': id, 'aria-invalid': textLength(text) > max || undefined });

// Age-group ticks with All / None (also used by the puzzle editor). Keeps the list in age order.
export function AgePicker({ value, onChange }) {
  return (
    <fieldset className="age-picks">
      <legend>Age groups <span className="hint">({value.length} chosen)</span>
        <button type="button" className="link" onClick={() => onChange(AGE_GROUPS.map((g) => g.key))}>All</button>
        <button type="button" className="link" onClick={() => onChange([])}>None</button>
      </legend>
      {AGE_GROUPS.map((g) => (
        <label key={g.key} className="inline check">
          <input type="checkbox" checked={value.includes(g.key)} onChange={(e) => onChange(e.target.checked
            ? AGE_GROUPS.map((x) => x.key).filter((k) => k === g.key || value.includes(k)) : value.filter((k) => k !== g.key))} />
          {g.label}
        </label>
      ))}
    </fieldset>
  );
}

// The server's list (publishProblems on the saved question). The panel never guesses it for unsaved edits.
function Blockers({ question, dirty }) {
  if (!question) return <p className="hint">Save the draft to see what still blocks publishing.</p>;
  const list = question.publishProblems || [];
  return (
    <div>
      {list.length === 0
        ? <p className="notice success"><Icon name="check" size={16} />Nothing: this question can be published.</p>
        : <ul className="problem-list" aria-label="What still blocks publishing">{list.map((p, i) => <li key={i}>{p.message}</li>)}</ul>}
      {dirty && <p className="hint">From the last save. Save to check your changes.</p>}
    </div>
  );
}

function OptionsEditor({ form, setForm, setOpt, max }) {
  const lim = typeLimits(form.type);
  const drag = useRef(null);
  const [over, setOver] = useState(null);
  const tf = form.type === 'true_false';
  const arrange = form.type === 'arrange_order';
  const hint = {
    multiple_choice: 'Mark the one correct option.',
    multi_select: 'Tick every correct option (at least one).',
    true_false: 'Choose whether the answer is True or False.',
    arrange_order: 'Write the items in the correct order; drag them (or use the arrows) to change it. The app shows them shuffled.',
  }[form.type];
  return (
    <>
      <h4 className="form-section">{arrange ? 'Items' : 'Options'} <span className="hint">({form.options.length} of {lim.min === lim.max ? lim.max : `${lim.min}–${lim.max}`})</span></h4>
      <p className="hint">{hint}</p>
      <ol className={`q-options${arrange ? ' arrange' : ''}`}>
        {form.options.map((o, i) => (
          <li key={o.key} className={over === i ? 'drop' : undefined}
            draggable={arrange || undefined}
            onDragStart={arrange ? (e) => { drag.current = i; e.dataTransfer.effectAllowed = 'move'; } : undefined}
            onDragOver={arrange ? (e) => { e.preventDefault(); setOver(i); } : undefined}
            onDragLeave={arrange ? () => setOver(null) : undefined}
            onDrop={arrange ? (e) => { e.preventDefault(); setOver(null); if (drag.current != null) setForm(moveOption(form, drag.current, i)); drag.current = null; } : undefined}>
            <div className="q-opt-mark">
              {arrange && <><span className="grip" aria-hidden="true"><Icon name="grip" size={16} /></span><b className="q-pos">{i + 1}</b></>}
              {form.type === 'multi_select' && <input type="checkbox" checked={o.isCorrect} aria-label={`Option ${i + 1} is correct`} onChange={(e) => setForm(markCorrect(form, i, e.target.checked))} />}
              {(form.type === 'multiple_choice' || tf) && <input type="radio" name="q-correct" checked={o.isCorrect} aria-label={`Option ${i + 1} is correct`} onChange={() => setForm(markCorrect(form, i))} />}
            </div>
            {tf
              ? <div className="q-opt-fixed"><span>{o.textEn}</span><span lang="gu">{o.textGu}</span>
                  {[o.textEn, o.textGu].filter((x) => textLength(x) > max).map((x) => <TextCounter key={x} text={x} max={max} />)}</div>
              : <div className="q-opt-texts">
                  <div>
                    <input value={o.textEn} onChange={setOpt(i, 'textEn')} placeholder="English" aria-label={`Option ${i + 1} English`} maxLength={LIMITS.option} {...counted(`${o.key}-count-en`, o.textEn, max)} />
                    <TextCounter id={`${o.key}-count-en`} text={o.textEn} max={max} />
                  </div>
                  <div>
                    <input lang="gu" value={o.textGu} onChange={setOpt(i, 'textGu')} placeholder="ગુજરાતી" aria-label={`Option ${i + 1} Gujarati`} maxLength={LIMITS.option} {...counted(`${o.key}-count-gu`, o.textGu, max)} />
                    <TextCounter id={`${o.key}-count-gu`} text={o.textGu} max={max} />
                  </div>
                </div>}
            <div className="q-opt-actions">
              {arrange && <>
                <button type="button" className="btn-secondary icon-btn btn-sm" disabled={i === 0} onClick={() => setForm(moveOption(form, i, i - 1))} aria-label={`Move item ${i + 1} up`}><span aria-hidden="true">↑</span></button>
                <button type="button" className="btn-secondary icon-btn btn-sm" disabled={i === form.options.length - 1} onClick={() => setForm(moveOption(form, i, i + 1))} aria-label={`Move item ${i + 1} down`}><span aria-hidden="true">↓</span></button>
              </>}
              {!tf && <button type="button" className="link danger" disabled={form.options.length <= lim.min} onClick={() => setForm(removeOption(form, i))}
                aria-label={`Remove option ${i + 1}`} title={form.options.length <= lim.min ? `At least ${lim.min} needed` : 'Remove'}><Icon name="close" size={16} /></button>}
            </div>
          </li>
        ))}
      </ol>
      {!tf && <button type="button" className="btn-secondary btn-sm" disabled={form.options.length >= lim.max} onClick={() => setForm(addOption(form))}>
        <Icon name="plus" size={14} />Add {arrange ? 'item' : 'option'}</button>}
    </>
  );
}

// Uploads straight away (only for a saved question): PNG / JPEG ≤ 5 MB, progress + Cancel, Remove.
function ImagePicker({ question, disabled, onUploaded, setError }) {
  const [progress, setProgress] = useState(null);
  const [problem, setProblem] = useState(null);
  const abort = useRef(null);
  const input = useRef(null);
  if (!question) return <p className="hint">Save the draft first, then add a picture.</p>;
  const choose = async (file) => {
    setProblem(null); setError(null);
    const bad = imageError(file);
    if (bad) { setProblem(bad); return; }
    abort.current = new AbortController();
    setProgress(0);
    try {
      const { question: q } = await adminApi.uploadQuestionImage(question.id, file, { onProgress: setProgress, signal: abort.current.signal });
      onUploaded(q, 'Picture uploaded');
    } catch (e) {
      if (e.code !== 'ABORTED') setProblem(uploadErrorMessage(e));
    } finally { setProgress(null); if (input.current) input.current.value = ''; }
  };
  const remove = async () => {
    setProblem(null);
    try { const { question: q } = await adminApi.deleteQuestionImage(question.id); onUploaded(q, 'Picture removed'); } catch (e) { setProblem(e.message); }
  };
  const img = question.image;
  return (
    <div className="q-image">
      {img && <img src={`${img.url}${img.url.includes('?') ? '&' : '?'}v=${img.version}`} alt="Question picture" />}
      {!img && question.imageFileName && <p className="notice danger">The sheet names the picture “{question.imageFileName}”: upload it before publishing.</p>}
      {img && <p className="hint">{question.imageFileName || 'Picture'} · {img.width}×{img.height}</p>}
      <div className="row">
        <label className="btn-secondary btn-sm file-btn">
          <Icon name="upload" size={14} />{img ? 'Replace picture' : 'Upload picture'}
          <input ref={input} type="file" accept=".png,.jpg,.jpeg,image/png,image/jpeg" disabled={disabled || progress !== null}
            onChange={(e) => choose(e.target.files?.[0])} aria-label="Question picture" />
        </label>
        {(img || question.imageFileName) && <button type="button" className="link danger" disabled={disabled || progress !== null} onClick={remove}>Remove picture</button>}
      </div>
      <p className="hint">PNG or JPEG, up to {LIMITS.imageMb} MB and 4096 px a side.</p>
      {progress !== null && (
        <div className="upload-progress">
          <progress max={100} value={progress} aria-label="Upload progress" />
          <span>{progress < 100 ? `Uploading… ${progress}%` : 'Checking the picture…'}</span>
          <button type="button" className="link" onClick={() => abort.current?.abort()}>Cancel</button>
        </div>
      )}
      {problem && <p className="field-error" role="alert">{problem}</p>}
    </div>
  );
}

// How the question looks in the app before answering, English and Gujarati side by side. No answer is shown.
// Arrange items are shuffled (never the correct order), the same order in both languages.
export function QuestionPreview({ form, image }) {
  const [seed, setSeed] = useState(0);
  const keys = form.options.map((o) => o.key);
  const order = useMemo(() => (form.type === 'arrange_order' ? shuffleItems(keys) : keys),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [form.type, keys.join(), seed]);
  const options = order.map((k) => form.options.find((o) => o.key === k)).filter(Boolean);
  return (
    <>
      <div className="q-previews">
        {['en', 'gu'].map((lang) => <PreviewCard key={lang} lang={lang} form={form} options={options} image={image} />)}
      </div>
      {form.type === 'arrange_order' && <button type="button" className="btn-secondary btn-sm" onClick={() => setSeed(seed + 1)}>Shuffle again</button>}
    </>
  );
}

function PreviewCard({ lang, form, options, image }) {
  const gu = lang === 'gu';
  const k = gu ? 'textGu' : 'textEn';
  const missing = gu ? 'Gujarati missing' : 'English missing';
  const text = form[k].trim();
  const mark = { multiple_choice: '○', true_false: '○', multi_select: '☐', arrange_order: '≡' }[form.type];
  return (
    <section className="q-preview" aria-label={gu ? 'Gujarati preview' : 'English preview'}>
      <div className="q-preview-head"><b>{gu ? 'Gujarati' : 'English'}</b><span className="pill muted">{typeLabel(form.type)}</span></div>
      {image && <img src={image.url} alt="" />}
      <p className="q-preview-text" lang={lang}>{text || <span className="missing">{missing}</span>}</p>
      <ul className="q-preview-options">
        {options.map((o) => (
          <li key={o.key} lang={lang}><span aria-hidden="true">{mark}</span>{o[k].trim() || <span className="missing">{missing}</span>}</li>
        ))}
      </ul>
    </section>
  );
}

function DeleteQuestion({ question, onClose, onDone }) {
  const { busy, error, run } = useAction();
  const draft = question.status === 'draft';
  return (
    <Modal title={draft ? 'Delete this draft?' : 'Archive instead of delete'} tone="danger" onClose={() => { if (!busy) onClose(); }}>
      <p><b>#{question.id}</b> {question.text.en || question.text.gu}</p>
      <p>{draft ? 'The draft is deleted for good. This cannot be undone.'
        : 'Only drafts can be deleted. This question has been used, so it is archived instead: the app stops showing it and its statistics are kept.'}</p>
      <p className="muted">Recorded in the audit log.</p>
      <Err error={error} />
      <div className="modal-foot">
        <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="danger-btn" disabled={busy} onClick={() => run(async () => {
          const r = await adminApi.deleteQuestion(question.id);
          onDone(r.deleted ? `Question #${question.id} deleted` : `Question #${question.id} archived (it was ${question.status})`);
        })}>{busy && <span className="spinner" aria-hidden="true" />}{draft ? 'Delete draft' : 'Archive question'}</button>
      </div>
    </Modal>
  );
}
