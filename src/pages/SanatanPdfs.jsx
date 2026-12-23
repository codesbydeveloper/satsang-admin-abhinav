import { useEffect, useRef, useState } from 'react';
import { adminApi } from '../api';
import { Drawer, EmptyRow, Err, Modal, PageHead, RefreshButton, useAction, useToast } from '../components/ui';
import { Icon } from '../components/icons';
import {
  cleanText, COVER_ACCEPT, coverFileError, DEFAULT_PDF_LIMITS, enFileOf, guFileOf, pdfFileError, pdfForm, serverMessage, textErrors, textPatch, TEXTS,
} from '../learn';
import { fmtSize } from '../music';
import { lengthTone } from '../questions';

// Learn tab, part 1: the Sanatan PDF library (Full Admin + Content Editor; backend /admin/learn/sanatan-pdfs, audited
// learn_pdf.*). The app lists the published PDFs in this order and shows English where a Gujarati text is empty.
const pages = (n) => `${n} ${n === 1 ? 'page' : 'pages'}`;

export default function SanatanPdfs() {
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(null);    // null | 'new' | pdf
  const [deleting, setDeleting] = useState(null);
  const [rowBusy, setRowBusy] = useState(false);
  const { busy, error, run, setError } = useAction();
  const toast = useToast();
  const load = () => run(async () => setData(await adminApi.sanatanPdfs()));
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);
  const list = data?.pdfs || [];
  const limits = { ...DEFAULT_PDF_LIMITS, ...data?.limits };
  const setList = (fn) => setData((d) => ({ ...d, pdfs: fn(d.pdfs) }));

  const done = (msg) => { setEditing(null); setDeleting(null); toast.show(msg); load(); };
  const act = async (fn) => {
    setRowBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(new Error(serverMessage(e))); } finally { setRowBusy(false); }
  };
  // Saves the new order at once (every PDF id); puts the old order back on an error.
  const move = (i, d) => act(async () => {
    const next = [...list];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setList(() => next);
    try { await adminApi.reorderSanatanPdfs(next.map((p) => p.id)); toast.show('Order saved'); } catch (e) { setList(() => list); throw e; }
  });
  const flip = (p, published) => act(async () => {
    const { pdf } = await adminApi.publishSanatanPdf(p.id, published);
    setList((l) => l.map((x) => (x.id === pdf.id ? pdf : x)));
    toast.show(published ? `“${p.title.en}” is published` : `“${p.title.en}” is hidden from the app`);
  });

  return (
    <div className="page">
      <PageHead title="Sanatan PDFs" subtitle="The PDF library of the app’s Learn tab (Sanatan). The app shows the published PDFs in this order.">
        <button type="button" onClick={() => setEditing('new')}><Icon name="plus" size={16} />Add PDF</button>
      </PageHead>
      <div className="card flush">
        <div className="toolbar">
          <div><b>PDFs</b> <span className="muted">· {data ? `${list.length} uploaded` : error ? 'Not loaded' : 'Loading…'}</span></div>
          <span style={{ marginLeft: 'auto' }}><RefreshButton loading={busy || rowBusy} onClick={load} /></span>
        </div>
        {error && <div style={{ padding: '12px 20px 0' }}><Err error={error} /></div>}
        <div className="table-scroll">
          <table aria-label="Sanatan PDFs">
            <thead><tr><th>Order</th><th>Title</th><th className="num">Size</th><th className="num">Pages</th><th>Published</th><th className="num">Actions</th></tr></thead>
            <tbody>
              {!data && !error && <EmptyRow cols={6} icon="file">Loading…</EmptyRow>}
              {data && list.length === 0 && <EmptyRow cols={6} icon="file">No PDFs yet. Add the first one with “Add PDF”.</EmptyRow>}
              {list.map((p, i) => (
                <tr key={p.id}>
                  <td><div className="order-btns">
                    <button type="button" className="btn-secondary icon-btn btn-sm" disabled={busy || rowBusy || i === 0} onClick={() => move(i, -1)} aria-label={`Move ${p.title.en} up`}><span aria-hidden="true">↑</span></button>
                    <button type="button" className="btn-secondary icon-btn btn-sm" disabled={busy || rowBusy || i === list.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${p.title.en} down`}><span aria-hidden="true">↓</span></button>
                  </div></td>
                  <td><div className="pdf-cell">
                    {p.cover ? <img src={p.cover.url} alt={`Cover of ${p.title.en}`} loading="lazy" /> : <span className="pdf-none" title="No cover"><Icon name="file" size={20} /></span>}
                    <div><div className="cell-main">{p.title.en}{guFileOf(p) && <> <span className="pill info" title="Has a Gujarati PDF file">GU</span></>}</div>
                      {p.title.gu && <div className="cell-sub" lang="gu">{p.title.gu}</div>}</div>
                  </div></td>
                  <td className="num">{guFileOf(p) ? <>{fmtSize(enFileOf(p).size)}<div className="cell-sub">GU {fmtSize(guFileOf(p).size)}</div></> : fmtSize(enFileOf(p).size)}</td>
                  <td className="num">{guFileOf(p) ? `EN ${enFileOf(p).pageCount} · GU ${guFileOf(p).pageCount}` : enFileOf(p).pageCount}</td>
                  <td>
                    <label className="switch">
                      <input type="checkbox" role="switch" checked={p.published} disabled={busy || rowBusy} onChange={(e) => flip(p, e.target.checked)} aria-label={`${p.title.en} published`} />
                      <span className="switch-track" aria-hidden="true" />
                    </label>
                  </td>
                  <td className="num"><div className="row-actions">
                    <PreviewLink pdf={p} />
                    {guFileOf(p) && <PreviewLink pdf={p} gu />}
                    <button type="button" className="link" disabled={rowBusy} onClick={() => setEditing(p)} aria-label={`Edit ${p.title.en}`}><Icon name="edit" size={16} />Edit</button>
                    <button type="button" className="link danger" disabled={rowBusy} onClick={() => setDeleting(p)} aria-label={`Delete ${p.title.en}`}><Icon name="trash" size={16} />Delete</button>
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {editing && <PdfEditor pdf={editing === 'new' ? null : editing} limits={limits} onClose={() => setEditing(null)} onSaved={done} onPartial={load} />}
      {deleting && <DeletePdf pdf={deleting} onClose={() => setDeleting(null)} onDeleted={done} />}
      {toast.element}
    </div>
  );
}

// Preview the English file, or (gu) the Gujarati file, in a new tab.
function PreviewLink({ pdf, gu = false }) {
  const f = gu ? guFileOf(pdf) : enFileOf(pdf);
  if (!f?.url) return null;
  return (
    <a className="pdf-preview" href={f.url} target="_blank" rel="noopener noreferrer"
      aria-label={`Preview ${pdf.title.en}, ${gu ? 'Gujarati' : 'English'} file (opens in a new tab)`}>
      <Icon name="external" size={16} />{gu ? 'Preview GU' : 'Preview'}</a>
  );
}

// Add: one upload with the texts, English PDF and cover; a chosen Gujarati PDF is uploaded right after. If that second
// step fails the entry is kept and the drawer turns into its Edit form with the Gujarati file still chosen, so "Save
// changes" retries just that. Edit: each changed part has its own endpoint (English file, Gujarati file, cover, texts),
// sent in that order. When a later part fails, the parts already saved are not sent again and the message names them.
function PdfEditor({ pdf: start, limits, onClose, onSaved, onPartial }) {
  const [pdf, setPdf] = useState(start);
  const [form, setForm] = useState(() => pdfForm(start));
  const [file, setFile] = useState(null);
  const [guFile, setGuFile] = useState(null);
  const [removeGu, setRemoveGu] = useState(false);
  const [cover, setCover] = useState(null);
  const [removeCover, setRemoveCover] = useState(false);
  const [touched, setTouched] = useState(false);
  const [progress, setProgress] = useState(null);   // null | { what, percent }
  const abort = useRef(null);
  const status = useRef(null);
  const { busy, error, run } = useAction();
  useEffect(() => { if (error || progress?.what) status.current?.scrollIntoView?.({ block: 'nearest' }); }, [error, progress?.what]);

  const saved = pdfForm(pdf);
  const patch = textPatch(saved, form);
  const errors = textErrors(form, limits);
  const fileErr = pdf && !file ? null : pdfFileError(file, limits);
  const guErr = guFile ? pdfFileError(guFile, limits) : null;
  const coverErr = coverFileError(cover, limits);
  const valid = !Object.keys(errors).length && !fileErr && !guErr && !coverErr;
  const changed = !pdf || !!file || !!guFile || removeGu || !!cover || removeCover || Object.keys(patch).length > 0;
  const savedGu = guFileOf(pdf);

  const save = (e) => {
    e?.preventDefault();
    setTouched(true);
    if (!valid || !changed || busy) return;
    abort.current = new AbortController();
    const { signal } = abort.current;
    const opts = (what) => { setProgress({ what, percent: 0 }); return { signal, onProgress: (percent) => setProgress({ what, percent }) }; };
    run(async () => {
      const parts = [];
      try {
        if (!pdf) {
          const created = (await adminApi.createSanatanPdf(file, cover, Object.fromEntries(TEXTS.map((t) => [t.key, cleanText(form[t.key]) || undefined])), opts('PDF'))).pdf;
          if (guFile) {
            try {
              await adminApi.uploadSanatanPdfGujarati(created.id, guFile, opts('Gujarati PDF'));
            } catch (err) {
              // Keep the new entry; switch to its Edit form with the Gujarati file still chosen, so a retry sends only that.
              setPdf(created); setForm(pdfForm(created)); setFile(null); setCover(null); setProgress(null);
              onPartial();
              throw new Error(`The PDF was added, but the Gujarati file was not saved: ${serverMessage(err)} Try again with “Save changes”, or later from Edit.`);
            }
          }
          onSaved(`PDF added${guFile ? ' with its Gujarati file' : ''}. It is unpublished: switch it on when it is ready.`);
          return;
        }
        if (file) { setPdf((await adminApi.replaceSanatanPdfFile(pdf.id, file, opts('PDF'))).pdf); setFile(null); parts.push('the new PDF file'); }
        if (guFile) { setPdf((await adminApi.uploadSanatanPdfGujarati(pdf.id, guFile, opts('Gujarati PDF'))).pdf); setGuFile(null); parts.push('the Gujarati PDF file'); }
        setProgress(null);
        if (removeGu) { setPdf((await adminApi.deleteSanatanPdfGujarati(pdf.id)).pdf); setRemoveGu(false); parts.push('the Gujarati file removal'); }
        if (cover) { setPdf((await adminApi.uploadSanatanPdfCover(pdf.id, cover, opts('cover'))).pdf); setCover(null); parts.push('the new cover'); }
        setProgress(null);
        if (removeCover) { setPdf((await adminApi.deleteSanatanPdfCover(pdf.id)).pdf); setRemoveCover(false); parts.push('the cover removal'); }
        if (Object.keys(patch).length) await adminApi.updateSanatanPdf(pdf.id, patch);
        onSaved('PDF saved');
      } catch (err) {
        setProgress(null);
        if (parts.length) onPartial();
        throw new Error(serverMessage(err) + (parts.length ? ` (Already saved: ${parts.join(' and ')}.)` : ''));
      }
    });
  };
  const uploading = progress !== null;

  return (
    <Drawer title={pdf ? 'Edit PDF' : 'Add PDF'} onClose={() => { if (!busy) onClose(); }} footer={<>
      <button type="button" className="btn-secondary" onClick={() => { if (uploading) abort.current?.abort(); else onClose(); }} disabled={busy && !uploading}>{uploading ? 'Cancel upload' : 'Cancel'}</button>
      <button type="button" onClick={save} disabled={busy || !changed || (touched && !valid)}>
        {busy && <span className="spinner" aria-hidden="true" />}{uploading ? 'Uploading…' : busy ? 'Saving…' : pdf ? 'Save changes' : 'Add PDF'}</button>
    </>}>
      <form onSubmit={save} noValidate>
        {!pdf && <p className="notice info">New PDFs start unpublished. Publish it from the list when it is ready.</p>}
        <h4 className="form-section">Texts</h4>
        {TEXTS.map((t) => {
          const n = cleanText(form[t.key]).length;
          const max = limits[t.max];
          const err = (touched || form[t.key] !== saved[t.key]) && errors[t.key];
          const Field = t.long ? 'textarea' : 'input';
          return (
            <div className="counted" key={t.key}>
              <label>{t.label}{t.key === 'titleEn' ? '' : ' (optional)'}
                <Field {...(t.long ? { rows: 4 } : {})} lang={t.gu ? 'gu' : undefined} value={form[t.key]} disabled={busy} onChange={(e) => setForm({ ...form, [t.key]: e.target.value })}
                  aria-label={t.label} aria-required={t.key === 'titleEn' || undefined} aria-describedby={`pdf-${t.key}-count`} aria-invalid={!!err || undefined} />
              </label>
              <span id={`pdf-${t.key}-count`} className={`text-count ${lengthTone(n, max)}`}>{n} / {max}</span>
              {err && <span className="field-error" role="alert">{err}</span>}
            </div>
          );
        })}

        <h4 className="form-section">PDF file (English)</h4>
        {pdf && !file && <p className="muted">Current file: {fmtSize(enFileOf(pdf).size)} · {pages(enFileOf(pdf).pageCount)} <PreviewLink pdf={pdf} /></p>}
        {file && <p>{file.name} · {fmtSize(file.size)}</p>}
        <div className="row">
          <FileButton label={pdf ? 'Replace PDF' : file ? 'Change PDF' : 'Choose PDF'} name="PDF file (English)" accept=".pdf,application/pdf" disabled={busy} onPick={setFile} />
          {pdf && file && <button type="button" className="link" disabled={busy} onClick={() => setFile(null)}>Keep the current PDF</button>}
        </div>
        {(file || touched) && fileErr ? <p className="field-error" role="alert">{fileErr}</p>
          : <p className="hint">PDF, at most {limits.maxMb} MB, without a password.{pdf && file ? ' It replaces the current file when you save.' : ''}</p>}

        <h4 className="form-section">PDF file (Gujarati) (optional)</h4>
        {savedGu && !guFile && !removeGu && <p className="muted">Current Gujarati file: {fmtSize(savedGu.size)} · {pages(savedGu.pageCount)} <PreviewLink pdf={pdf} gu /></p>}
        {!savedGu && !guFile && <p className="muted">No Gujarati file: the app opens the English PDF in Gujarati too.</p>}
        {guFile && <p>{guFile.name} · {fmtSize(guFile.size)}</p>}
        {removeGu && <p className="muted">The Gujarati file is removed when you save. The app then opens the English PDF.</p>}
        <div className="row">
          <FileButton label={guFile ? 'Change Gujarati PDF' : savedGu && !removeGu ? 'Replace Gujarati PDF' : 'Upload Gujarati PDF'} name="PDF file (Gujarati)"
            accept=".pdf,application/pdf" disabled={busy} onPick={(f) => { setGuFile(f); setRemoveGu(false); }} />
          {guFile ? <button type="button" className="link" disabled={busy} onClick={() => setGuFile(null)}>{savedGu ? 'Keep the current Gujarati PDF' : 'Do not add a Gujarati PDF'}</button>
            : savedGu && (removeGu
              ? <button type="button" className="link" disabled={busy} onClick={() => setRemoveGu(false)}>Keep the Gujarati PDF</button>
              : <button type="button" className="link danger" disabled={busy} onClick={() => setRemoveGu(true)}>Remove Gujarati PDF</button>)}
        </div>
        {guErr ? <p className="field-error" role="alert">{guErr}</p>
          : <p className="hint">Optional. The same rules: PDF, at most {limits.maxMb} MB, without a password, not a file already in the library.{savedGu && guFile ? ' It replaces the current Gujarati file when you save.' : ''}</p>}

        <h4 className="form-section">Cover image (optional)</h4>
        <CoverPreview file={coverErr ? null : cover} url={!cover && !removeCover ? pdf?.cover?.url : null} />
        {cover && <p>{cover.name} · {fmtSize(cover.size)}</p>}
        {removeCover && <p className="muted">The cover is removed when you save.</p>}
        <div className="row">
          <FileButton label={cover || (pdf?.cover && !removeCover) ? 'Change cover' : 'Choose cover'} name="Cover image" accept={COVER_ACCEPT} disabled={busy}
            onPick={(f) => { setCover(f); setRemoveCover(false); }} />
          {cover ? <button type="button" className="link danger" disabled={busy} onClick={() => setCover(null)}>{pdf?.cover ? 'Keep the current cover' : 'Remove cover'}</button>
            : pdf?.cover && (removeCover
              ? <button type="button" className="link" disabled={busy} onClick={() => setRemoveCover(false)}>Keep the current cover</button>
              : <button type="button" className="link danger" disabled={busy} onClick={() => setRemoveCover(true)}>Remove cover</button>)}
        </div>
        {coverErr ? <p className="field-error" role="alert">{coverErr}</p> : <p className="hint">PNG or JPEG, at most {limits.coverMaxMb} MB and 4096 px a side.</p>}

        <div ref={status}>
          {uploading && (
            <div className="upload-progress">
              <progress max={100} value={progress.percent} aria-label="Upload progress" />
              <span>{progress.percent < 100 ? `Uploading the ${progress.what}… ${progress.percent}%` : `Checking the ${progress.what}…`}</span>
            </div>
          )}
          <Err error={error} />
        </div>
      </form>
    </Drawer>
  );
}

function FileButton({ label, name, accept, disabled, onPick }) {
  return (
    <label className="btn-secondary btn-sm file-btn">
      <Icon name="upload" size={14} />{label}
      <input type="file" accept={accept} disabled={disabled} aria-label={name}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onPick(f); e.target.value = ''; }} />
    </label>
  );
}

// The chosen picture (before it is uploaded) or the saved cover.
function CoverPreview({ file, url }) {
  const [local, setLocal] = useState(null);
  useEffect(() => {
    if (!file) { setLocal(null); return undefined; }
    const u = URL.createObjectURL(file);
    setLocal(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  const src = file ? local : url;
  return src ? <img className="pdf-cover" src={src} alt="Cover preview" /> : null;
}

function DeletePdf({ pdf, onClose, onDeleted }) {
  const { busy, error, run } = useAction();
  return (
    <Modal title="Delete this PDF?" tone="danger" onClose={() => { if (!busy) onClose(); }}>
      <p><b>{pdf.title.en}</b>, its {guFileOf(pdf) ? 'English and Gujarati files' : 'file'} and its cover are deleted. This cannot be undone; {pdf.published ? 'unpublish it instead to hide it from the app.' : 'it is unpublished, so the app does not show it now.'}</p>
      <p className="muted">Recorded in the audit log.</p>
      <Err error={error} />
      <div className="modal-foot">
        <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="danger-btn" disabled={busy} onClick={() => run(async () => { await adminApi.deleteSanatanPdf(pdf.id); onDeleted('PDF deleted'); })}>
          {busy && <span className="spinner" aria-hidden="true" />}{busy ? 'Deleting…' : 'Delete PDF'}</button>
      </div>
    </Modal>
  );
}
