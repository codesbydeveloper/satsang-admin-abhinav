import { useEffect, useRef, useState } from 'react';
import { adminApi } from '../api';
import { EmptyRow, Err, fmt, Modal, PageHead, RefreshButton, useAction, useToast } from '../components/ui';
import { Icon } from '../components/icons';
import { ACCEPT, cap, DEFAULT_LIMITS, fileError, fmtDuration, fmtSize, sameSlots, slotsOf, soundOf, SOUNDS, TITLE_MAX, uploadErrorMessage } from '../music';

// Background music, the opening jingle, the setup (onboarding) background loop and the congrats sound (Full Admin +
// Content Editor; backend /admin/music, every change audited: music.uploaded / updated / deleted / featured_changed,
// <sound>.uploaded / replaced / removed). The app offers only the active tracks in the 3 featured slots, in slot order;
// nothing featured = "No Music" only.

export function Player({ src, label }) {
  // preload="none": the list does not download every file just to show the players.
  return <audio className="mini-player" controls preload="none" src={src} aria-label={label} />;
}

export default function Music() {
  const [data, setData] = useState(null);
  const [uploading, setUploading] = useState(null);   // null | 'track' | a sound key (SOUNDS)
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [removing, setRemoving] = useState(null);     // null | a sound key
  const { busy, error, run } = useAction();
  const toggle = useAction();
  const toast = useToast();
  const load = () => run(async () => setData(await adminApi.music()));
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);
  const limits = data?.limits || DEFAULT_LIMITS;
  const tracks = data?.tracks || [];

  const done = (msg) => { setUploading(null); setEditing(null); setDeleting(null); setRemoving(null); toast.show(msg); load(); };
  const setActive = (t, active) => toggle.run(async () => {
    try {
      await adminApi.updateTrack(t.id, { active });
      done(active ? `“${t.title.en}” is active` : `“${t.title.en}” is inactive`);
    } catch (e) { toast.show(e.message, 'error'); }
  });

  return (
    <div className="page">
      <PageHead title="Music" subtitle={`Background music for the app, the opening jingle, the setup music and the congratulations sound.${limits.extensions.map((x) => x.toUpperCase()).join(', ')}, at most ${limits.maxMb} MB each. The app offers only the active tracks in the featured slots.`}>
        <button type="button" onClick={() => setUploading('track')}><Icon name="plus" size={16} />Upload track</button>
      </PageHead>
      {error && <Err error={error} />}

      {data && <Featured tracks={tracks} count={limits.featuredSlots} onSaved={done} />}

      <div className="card flush">
        <div className="toolbar">
          <div><b>Tracks</b> <span className="muted">· {data ? `${tracks.length} uploaded` : 'Loading…'}</span></div>
          <span style={{ marginLeft: 'auto' }}><RefreshButton loading={busy} onClick={load} /></span>
        </div>
        <div className="table-scroll">
          <table aria-label="Music tracks">
            <thead><tr><th>Title</th><th>Preview</th><th className="num">Duration</th><th className="num">Size</th><th>Status</th><th>Featured</th><th className="num">Actions</th></tr></thead>
            <tbody>
              {!data && !error && <EmptyRow cols={7} icon="music">Loading…</EmptyRow>}
              {data && tracks.length === 0 && <EmptyRow cols={7} icon="music">No tracks yet. Until tracks are uploaded and featured, the app offers “No Music” only.</EmptyRow>}
              {tracks.map((t) => (
                <tr key={t.id}>
                  <td><div className="cell-main">{t.title.en}</div>
                    {t.title.gu ? <div className="cell-sub" lang="gu">{t.title.gu}</div> : <div className="cell-sub">No Gujarati title (English shown)</div>}</td>
                  <td><Player src={t.url} label={`Play ${t.title.en}`} /></td>
                  <td className="num">{fmtDuration(t.duration)}</td>
                  <td className="num">{fmtSize(t.size)}</td>
                  <td>{t.active ? <span className="pill ok">Active</span> : <span className="pill muted">Inactive</span>}</td>
                  <td>{t.slot ? <span className="pill brand">Slot {t.slot}</span> : <span className="muted">—</span>}</td>
                  <td className="num">
                    <div className="row-actions">
                      <button type="button" className="link" onClick={() => setEditing(t)} aria-label={`Edit titles of ${t.title.en}`}><Icon name="edit" size={16} />Edit</button>
                      {t.active
                        ? <button type="button" className="link" disabled={!!t.slot || toggle.busy} onClick={() => setActive(t, false)} aria-label={`Deactivate ${t.title.en}`}
                          title={t.slot ? `In featured slot ${t.slot}: take it out of the slot first` : undefined}><Icon name="eye-off" size={16} />Deactivate</button>
                        : <button type="button" className="link" disabled={toggle.busy} onClick={() => setActive(t, true)} aria-label={`Activate ${t.title.en}`}><Icon name="eye" size={16} />Activate</button>}
                      <button type="button" className="link danger" disabled={!!t.slot} onClick={() => setDeleting(t)} aria-label={`Delete ${t.title.en}`}
                        title={t.slot ? `In featured slot ${t.slot}: take it out of the slot first` : undefined}><Icon name="trash" size={16} />Delete</button>
                    </div>
                    {t.slot && <div className="cell-sub row-reason">Featured in slot {t.slot}: take it out of the slot to deactivate or delete it.</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {data && SOUNDS.map((s) => <Sound key={s.key} sound={s} file={data[s.key]} onUpload={() => setUploading(s.key)} onRemove={() => setRemoving(s.key)} />)}

      {uploading && <UploadDialog kind={uploading} replacing={uploading !== 'track' && !!data?.[uploading]} limits={limits} onClose={() => setUploading(null)} onDone={done} />}
      {editing && <EditTitles track={editing} onClose={() => setEditing(null)} onSaved={done} />}
      {deleting && <DeleteTrack track={deleting} onClose={() => setDeleting(null)} onDeleted={done} />}
      {removing && <RemoveSound sound={soundOf(removing)} onClose={() => setRemoving(null)} onRemoved={done} />}
      {toast.element}
    </div>
  );
}

// The 3 featured slots: one dropdown each (active tracks only, a track in one slot at most), saved together.
function Featured({ tracks, count, onSaved }) {
  const saved = slotsOf(tracks, count);
  const savedKey = saved.join(',');
  const [draft, setDraft] = useState(saved);
  useEffect(() => setDraft(saved), [savedKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  const { busy, error, run } = useAction();
  const active = tracks.filter((t) => t.active);
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const changed = !sameSlots(draft, saved);
  const playing = draft.map((id, i) => ({ slot: i + 1, track: byId.get(id) })).filter((x) => x.track);
  const save = () => run(async () => { await adminApi.saveFeatured(draft); onSaved('Featured tracks saved'); });

  return (
    <div className="card">
      <div className="card-head">
        <div><h3>Featured tracks</h3><p className="muted">The app offers these tracks in this order, plus “No Music”. Only active tracks can be chosen.</p></div>
      </div>
      <div className="slot-grid">
        {draft.map((id, i) => (
          <label key={i}>Slot {i + 1}
            <select value={id ?? ''} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? (e.target.value ? Number(e.target.value) : null) : x)))}
              className={id !== saved[i] ? 'cell-changed' : undefined}>
              <option value="">Empty</option>
              {active.filter((t) => t.id === id || !draft.includes(t.id)).map((t) => <option key={t.id} value={t.id}>{t.title.en}</option>)}
            </select>
          </label>
        ))}
      </div>
      {active.length === 0 && <p className="hint">No active tracks yet: upload a track first.</p>}
      <h4 className="form-section">{changed ? 'The app will play (after you save)' : 'The app plays'}</h4>
      {playing.length === 0
        ? <p className="muted" role="status">No music: the app offers “No Music” only.</p>
        : <ol className="app-playlist" aria-label="What the app will play">
          {playing.map(({ slot, track }) => (
            <li key={slot}>
              <span className="pill brand">Slot {slot}</span>
              <div><div className="cell-main">{track.title.en}</div>{track.title.gu && <div className="cell-sub" lang="gu">{track.title.gu}</div>}</div>
              <span className="muted">{fmtDuration(track.duration)}</span>
              <Player src={track.url} label={`Play ${track.title.en}`} />
            </li>
          ))}
        </ol>}
      <Err error={error} />
      <div className="row">
        <button type="button" onClick={save} disabled={!changed || busy}>{busy && <span className="spinner" aria-hidden="true" />}<Icon name="check" size={16} />{busy ? 'Saving…' : 'Save featured'}</button>
        {changed && <button type="button" className="btn-secondary" onClick={() => setDraft(saved)} disabled={busy}>Undo changes</button>}
      </div>
    </div>
  );
}

// One single sound (jingle, setup music, congrats sound): preview player, upload / replace / remove.
function Sound({ sound, file, onUpload, onRemove }) {
  return (
    <section className="card" aria-label={sound.title}>
      <div className="card-head">
        <div><h3>{sound.title}</h3><p className="muted">{sound.about}</p></div>
      </div>
      {file ? (
        <div className="jingle-row">
          <Player src={file.url} label={`Play ${sound.the}`} />
          <div className="muted">{fmtDuration(file.duration)} · {fmtSize(file.size)} · updated {fmt(file.updatedAt)}</div>
        </div>
      ) : <p className="muted" role="status">{sound.none}</p>}
      <div className="row">
        <button type="button" className={file ? 'btn-secondary' : undefined} onClick={onUpload}><Icon name={file ? 'refresh' : 'plus'} size={16} />{file ? `Replace ${sound.noun}` : `Upload ${sound.noun}`}</button>
        {file && <button type="button" className="btn-secondary danger" onClick={onRemove}><Icon name="trash" size={16} />Remove {sound.noun}</button>}
      </div>
    </section>
  );
}

// Upload a track (file + titles) or a single sound (file only), with a progress bar and a Cancel that stops the upload.
function UploadDialog({ kind, replacing, limits, onClose, onDone }) {
  const isTrack = kind === 'track';
  const sound = isTrack ? null : soundOf(kind);
  const [file, setFile] = useState(null);
  const [titleEn, setTitleEn] = useState(''); const [titleGu, setTitleGu] = useState('');
  const [touched, setTouched] = useState(false);
  const [progress, setProgress] = useState(null);
  const abort = useRef(null);
  const { busy, error, run } = useAction();
  const fErr = file || touched ? fileError(file, limits) : null;
  const tErr = isTrack && touched && !titleEn.trim() ? 'English title is required.' : null;
  const valid = !fileError(file, limits) && (!isTrack || titleEn.trim());

  const pick = (e) => {
    const f = e.target.files?.[0] || null;
    setFile(f);
    // Suggest a title from the file name ("morning-bhajan.mp3" → "morning bhajan").
    if (f && isTrack && !titleEn.trim()) setTitleEn(f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, TITLE_MAX));
  };
  const submit = (e) => {
    e?.preventDefault();
    setTouched(true);
    if (!valid || busy) return;
    abort.current = new AbortController();
    setProgress(0);
    run(async () => {
      try {
        const opts = { onProgress: setProgress, signal: abort.current.signal };
        if (isTrack) await adminApi.uploadTrack(file, { titleEn: titleEn.trim(), titleGu: titleGu.trim() }, opts);
        else await adminApi.uploadSound(kind, file, opts);
        onDone(isTrack ? 'Track uploaded' : `${cap(sound.noun)} ${replacing ? 'replaced' : 'uploaded'}`);
      } catch (err) {
        setProgress(null);
        throw new Error(uploadErrorMessage(err, limits));
      }
    });
  };
  const cancel = () => { if (busy) abort.current?.abort(); else onClose(); };
  const title = isTrack ? 'Upload a track' : `${replacing ? 'Replace' : 'Upload'} ${sound.the}`;

  return (
    <Modal title={title} onClose={() => { if (!busy) onClose(); }}>
      <form onSubmit={submit} noValidate>
        <label>Audio file
          <input type="file" accept={ACCEPT} onChange={pick} disabled={busy} aria-invalid={!!fErr || undefined} />
          {fErr ? <span className="field-error" role="alert">{fErr}</span>
            : <span className="hint">{file ? `${file.name} · ${fmtSize(file.size)}` : `${limits.extensions.map((x) => x.toUpperCase()).join(', ')}, at most ${limits.maxMb} MB.`}</span>}
        </label>
        {isTrack && <>
          <label>English title
            <input value={titleEn} onChange={(e) => setTitleEn(e.target.value)} maxLength={TITLE_MAX} disabled={busy} aria-invalid={!!tErr || undefined} />
            {tErr && <span className="field-error" role="alert">{tErr}</span>}
          </label>
          <label>Gujarati title (optional)
            <input lang="gu" value={titleGu} onChange={(e) => setTitleGu(e.target.value)} maxLength={TITLE_MAX} disabled={busy} />
            <span className="hint">Empty: the app shows the English title.</span>
          </label>
          <p className="hint">New tracks are active but not featured: choose a featured slot afterwards so the app offers it.</p>
        </>}
        {!isTrack && replacing && <p className="hint">The new file replaces the current {sound.noun}. If the upload fails, the current {sound.noun} stays.</p>}
        {progress !== null && (
          <div className="upload-progress">
            <progress max={100} value={progress} aria-label="Upload progress" />
            <span>{progress < 100 ? `Uploading… ${progress}%` : 'Checking the file…'}</span>
          </div>
        )}
        <Err error={error} />
        <div className="modal-foot">
          <button type="button" className="btn-secondary" onClick={cancel}>{busy ? 'Cancel upload' : 'Cancel'}</button>
          <button type="submit" disabled={busy || (touched && !valid)}>{busy && <span className="spinner" aria-hidden="true" />}{busy ? 'Uploading…' : 'Upload'}</button>
        </div>
      </form>
    </Modal>
  );
}

function EditTitles({ track, onClose, onSaved }) {
  const [titleEn, setTitleEn] = useState(track.title.en);
  const [titleGu, setTitleGu] = useState(track.title.gu || '');
  const { busy, error, run } = useAction();
  const en = titleEn.trim(); const gu = titleGu.trim();
  const patch = {
    ...(en !== track.title.en ? { titleEn: en } : {}),
    ...(gu !== (track.title.gu || '') ? { titleGu: gu || null } : {}),
  };
  const changed = Object.keys(patch).length > 0;
  const save = (e) => {
    e.preventDefault();
    if (!en || !changed) return;
    run(async () => { await adminApi.updateTrack(track.id, patch); onSaved('Titles saved'); });
  };
  return (
    <Modal title="Edit titles" onClose={() => { if (!busy) onClose(); }}>
      <form onSubmit={save} noValidate>
        <label>English title
          <input value={titleEn} onChange={(e) => setTitleEn(e.target.value)} maxLength={TITLE_MAX} aria-invalid={!en || undefined} />
          {!en && <span className="field-error" role="alert">English title is required.</span>}
        </label>
        <label>Gujarati title (optional)
          <input lang="gu" value={titleGu} onChange={(e) => setTitleGu(e.target.value)} maxLength={TITLE_MAX} />
          <span className="hint">Empty: the app shows the English title.</span>
        </label>
        <Err error={error} />
        <div className="modal-foot">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" disabled={busy || !en || !changed}>{busy && <span className="spinner" aria-hidden="true" />}{busy ? 'Saving…' : 'Save titles'}</button>
        </div>
      </form>
    </Modal>
  );
}

function DeleteTrack({ track, onClose, onDeleted }) {
  const { busy, error, run } = useAction();
  return (
    <Modal title="Delete this track?" tone="danger" onClose={() => { if (!busy) onClose(); }}>
      <p><b>{track.title.en}</b> and its file are deleted. This cannot be undone; use “Deactivate” instead to keep the file.</p>
      <p className="muted">Recorded in the audit log.</p>
      <Err error={error} />
      <div className="modal-foot">
        <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="danger-btn" disabled={busy} onClick={() => run(async () => { await adminApi.deleteTrack(track.id); onDeleted('Track deleted'); })}>
          {busy && <span className="spinner" aria-hidden="true" />}{busy ? 'Deleting…' : 'Delete track'}</button>
      </div>
    </Modal>
  );
}

function RemoveSound({ sound, onClose, onRemoved }) {
  const { busy, error, run } = useAction();
  return (
    <Modal title={`Remove ${sound.the}?`} tone="danger" onClose={() => { if (!busy) onClose(); }}>
      <p>{sound.removed} The file is deleted.</p>
      <p className="muted">Recorded in the audit log.</p>
      <Err error={error} />
      <div className="modal-foot">
        <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="danger-btn" disabled={busy} onClick={() => run(async () => { await adminApi.deleteSound(sound.key); onRemoved(`${cap(sound.noun)} removed`); })}>
          {busy && <span className="spinner" aria-hidden="true" />}{busy ? 'Removing…' : `Remove ${sound.noun}`}</button>
      </div>
    </Modal>
  );
}
