import { useRef, useState } from 'react';
import { adminApi } from '../api';
import { Icon } from './icons';
import {
  differenceErrors, DIFFERENCES, hitIndex, IMAGE_SIDES, imageSrc, overlapsWith, pointFromClick, RADIUS, round4, scaleOf, shapeProblem,
} from '../differences';
import { imageError, LIMITS as Q_LIMITS, uploadErrorMessage } from '../questions';

// Guess the Difference (Milestone 3, Puzzles part 2): the two pictures (uploaded straight away, for a saved puzzle) and the
// differences. Click on picture B to add a circle, drag a circle to move it, a size slider and Delete per circle; the
// numbered circles are drawn on both pictures at the same spot. Test mode taps like the app (the server's hit rule).

/** Pictures A and B: upload, replace, remove, with previews and a warning when they are not the same shape. */
export function PicturePickers({ puzzle, disabled, onUploaded }) {
  if (!puzzle) return <p className="hint">Save the draft first, then upload the two pictures.</p>;
  const c = puzzle.content || {};
  const shape = shapeProblem(c.imageA, c.imageB);
  return (
    <>
      <div className="gd-pickers">
        {IMAGE_SIDES.map((s) => <PicturePicker key={s.side} puzzle={puzzle} s={s} disabled={disabled} onUploaded={onUploaded} />)}
      </div>
      {shape && <p className="notice danger" role="alert"><Icon name="alert" size={16} />{shape}. Upload pictures of the same size.</p>}
    </>
  );
}

/** One picture. s = { side, key, label, role? }; side null = the Jigsaw's only picture (content.image). */
export function PicturePicker({ puzzle, s, disabled, onUploaded }) {
  const [progress, setProgress] = useState(null);
  const [problem, setProblem] = useState(null);
  const abort = useRef(null);
  const input = useRef(null);
  const img = puzzle.content?.[s.key];
  const published = puzzle.status === 'published';
  const busy = disabled || progress !== null;
  const choose = async (file) => {
    setProblem(null);
    const bad = imageError(file);
    if (bad) { setProblem(bad); return; }
    abort.current = new AbortController();
    setProgress(0);
    try {
      const { puzzle: p } = await adminApi.uploadPuzzleImage(puzzle.id, s.side, file, { onProgress: setProgress, signal: abort.current.signal });
      onUploaded(p, `${s.label} uploaded`);
    } catch (e) {
      if (e.code !== 'ABORTED') setProblem(uploadErrorMessage(e));
    } finally { setProgress(null); if (input.current) input.current.value = ''; }
  };
  const remove = async () => {
    setProblem(null);
    try { onUploaded((await adminApi.deletePuzzleImage(puzzle.id, s.side)).puzzle, `${s.label} removed`); } catch (e) { setProblem(e.message); }
  };
  return (
    <section className="q-image gd-picker" aria-label={s.label}>
      <b>{s.label}</b>{s.role && <> <span className="hint">({s.role})</span></>}
      {img
        ? <><img src={imageSrc(img)} alt={`${s.label} preview`} /><p className="hint">{img.fileName || 'Picture'} · {img.width}×{img.height}</p></>
        : <p className="missing">No {s.label.toLowerCase()} yet</p>}
      <div className="row">
        <label className="btn-secondary btn-sm file-btn">
          <Icon name="upload" size={14} />{img ? 'Replace' : 'Upload'}
          <input ref={input} type="file" accept=".png,.jpg,.jpeg,image/png,image/jpeg" disabled={busy}
            onChange={(e) => choose(e.target.files?.[0])} aria-label={`${s.label} file`} />
        </label>
        {img && <button type="button" className="link danger" disabled={busy || published} title={published ? `Unpublish first: a published puzzle needs ${s.side ? 'both pictures' : 'its picture'}` : undefined}
          onClick={remove} aria-label={`Remove ${s.label}`}>Remove</button>}
      </div>
      <p className="hint">PNG or JPEG, up to {Q_LIMITS.imageMb} MB and 4096 px a side.</p>
      {progress !== null && (
        <div className="upload-progress">
          <progress max={100} value={progress} aria-label={`${s.label} upload progress`} />
          <span>{progress < 100 ? `Uploading… ${progress}%` : 'Checking the picture…'}</span>
          <button type="button" className="link" onClick={() => abort.current?.abort()}>Cancel</button>
        </div>
      )}
      {problem && <p className="field-error" role="alert">{problem}</p>}
    </section>
  );
}

const pct = (n) => `${Math.round(n * 100)}%`;

/** The differences on both pictures, the list with a size slider per circle, and Test mode. */
export function DifferencesBoard({ imageA, imageB, differences, onChange, disabled }) {
  const [selected, setSelected] = useState(null);
  const [message, setMessage] = useState(null);   // { tone, text }
  const [testing, setTesting] = useState(false);
  const [found, setFound] = useState([]);
  const [taps, setTaps] = useState([]);           // test taps that missed: [{ x, y }]
  const [size, setSize] = useState(RADIUS.start); // for the next new circle
  const drag = useRef(null);                       // { index, moved } while a circle is held
  const justDragged = useRef(false);               // the click that ends a drag adds nothing
  const s = scaleOf(imageA, imageB);
  const errors = differenceErrors(differences, s);
  const n = differences.length;

  if (!imageB) return <p className="hint">Upload picture B (with the differences) to mark them.</p>;

  const tooClose = (j) => setMessage({ tone: 'danger', text: `Too close to difference ${j + 1}: circles cannot overlap. Choose another spot or a smaller size.` });
  const startTest = (on) => { setTesting(on); setFound([]); setTaps([]); setMessage(null); setSelected(null); };

  const add = (point) => {
    if (n >= DIFFERENCES.max) { setMessage({ tone: 'danger', text: `A puzzle has at most ${DIFFERENCES.max} differences.` }); return; }
    const circle = { ...point, r: size };
    const j = overlapsWith(s, differences, circle);
    if (j >= 0) { tooClose(j); return; }
    onChange([...differences, circle]);
    setSelected(n); setMessage(null);
  };
  const tap = (point) => {
    const i = hitIndex(s, differences, point);
    if (i < 0) { setTaps([...taps, point]); setMessage({ tone: 'danger', text: 'Miss: no difference there.' }); return; }
    const all = found.includes(i) ? found : [...found, i];
    setFound(all);
    setMessage({ tone: 'success', text: found.includes(i) ? `Difference ${i + 1} was already found.`
      : all.length === n ? `Hit: difference ${i + 1}. All ${n} found!` : `Hit: difference ${i + 1}.` });
  };
  const update = (i, next) => {
    const j = overlapsWith(s, differences, next, i);
    if (j >= 0) { tooClose(j); return false; }
    onChange(differences.map((d, k) => (k === i ? next : d)));
    return true;
  };
  const remove = (i) => {
    onChange(differences.filter((_, k) => k !== i));
    setSelected(null); setMessage(null);
  };
  const setRadius = (i, r) => { if (update(i, { ...differences[i], r: round4(r) })) { setSize(round4(r)); setMessage(null); } };

  const handlers = (svgRef, canAdd) => ({
    onClick: (e) => {
      const dragged = justDragged.current;
      justDragged.current = false;
      if (disabled || dragged || (!testing && e.target.closest?.('[data-diff]'))) return;
      const point = pointFromClick(e, svgRef.current.getBoundingClientRect());
      if (!point) return;
      if (testing) tap(point);
      else if (canAdd) add(point);
    },
    onPointerDown: (e) => {
      justDragged.current = false;
      const el = e.target.closest?.('[data-diff]');
      if (!el || testing || disabled) return;
      const index = Number(el.dataset.diff);
      setSelected(index);
      drag.current = { index, moved: false };
      svgRef.current.setPointerCapture?.(e.pointerId);
    },
    onPointerMove: (e) => {
      if (!drag.current) return;
      const point = pointFromClick(e, svgRef.current.getBoundingClientRect());
      if (!point) return;
      const d = differences[drag.current.index];
      if (update(drag.current.index, { ...d, ...point })) { drag.current.moved = true; setMessage(null); }
    },
    onPointerUp: () => { justDragged.current = !!drag.current?.moved; drag.current = null; },
    onPointerCancel: () => { drag.current = null; },
  });

  const shown = testing ? found : differences.map((_, i) => i);
  const props = { differences, shown, selected, found: testing ? found : null, taps: testing ? taps : [], errors, handlers };
  return (
    <section className="gd-board-wrap" aria-label="Differences">
      <div className="gd-bar">
        <span className={`pill ${n < DIFFERENCES.min || n > DIFFERENCES.max ? 'warn' : 'ok'}`} aria-label="Difference count">
          {n} {n === 1 ? 'difference' : 'differences'} · needs {DIFFERENCES.min} to {DIFFERENCES.max}</span>
        <div className="segmented" role="group" aria-label="Mode">
          <button type="button" aria-pressed={!testing} onClick={() => startTest(false)}>Edit</button>
          <button type="button" aria-pressed={testing} disabled={!n} onClick={() => startTest(true)}>Test</button>
        </div>
        {testing && <span aria-label="Test score">Found {found.length} of {n}</span>}
        {testing && <button type="button" className="link" onClick={() => startTest(true)}>Start again</button>}
      </div>
      <p className="hint">{testing
        ? 'Tap on a picture as a player would: the circles are hidden until found. Wrong taps are marked ×.'
        : 'Click on picture B to add a difference there. Drag a circle to move it. Circles cannot overlap.'}</p>
      {message && <p className={`notice ${message.tone}`} role="status">{message.text}</p>}
      <div className="gd-board">
        {imageA ? <Picture label="Picture A" img={imageA} canAdd={false} {...props} /> : <p className="missing">Upload picture A to see it here</p>}
        <Picture label="Picture B" img={imageB} canAdd {...props} />
      </div>

      {!testing && n > 0 && (
        <ol className="gd-list" aria-label="Difference list">
          {differences.map((d, i) => (
            <li key={i} className={selected === i ? 'selected' : undefined}>
              <button type="button" className="gd-num" onClick={() => setSelected(i)} aria-label={`Select difference ${i + 1}`}>{i + 1}</button>
              <span className="hint">x {pct(d.x)} · y {pct(d.y)}</span>
              <label className="gd-size">Size
                <input type="range" min={RADIUS.min} max={RADIUS.max} step={RADIUS.step} value={d.r} disabled={disabled}
                  onChange={(e) => setRadius(i, Number(e.target.value))} aria-label={`Size of difference ${i + 1}`} />
                <span className="hint">{d.r.toFixed(3)}</span>
              </label>
              <button type="button" className="link danger" disabled={disabled} onClick={() => remove(i)} aria-label={`Delete difference ${i + 1}`}>
                <Icon name="trash" size={16} />Delete</button>
              {errors[i] && <span className="field-error">{errors[i]}</span>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** One picture with the circles over it, in the picture's own pixels (r × the shorter side, so a circle stays round). */
function Picture({ label, img, canAdd, differences, shown, selected, found, taps, errors, handlers }) {
  const svg = useRef(null);
  const w = img.width; const h = img.height; const m = Math.min(w, h);
  return (
    <figure className="gd-picture">
      <figcaption>{label}</figcaption>
      <div className="gd-frame">
        <img src={imageSrc(img)} alt="" draggable={false} />
        <svg ref={svg} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-label={`${label}: the differences`} className={canAdd ? 'can-add' : undefined}
          {...handlers(svg, canAdd)}>
          {shown.map((i) => {
            const d = differences[i];
            const cls = ['gd-circle', selected === i && 'selected', found?.includes(i) && 'found', errors[i] && 'bad'].filter(Boolean).join(' ');
            return (
              <g key={i} data-diff={i} className={cls}>
                <circle cx={d.x * w} cy={d.y * h} r={d.r * m} vectorEffect="non-scaling-stroke" />
                <text x={d.x * w} y={d.y * h} fontSize={m * 0.05} textAnchor="middle" dominantBaseline="central">{i + 1}</text>
              </g>
            );
          })}
          {taps.map((t, k) => <text key={k} className="gd-miss" x={t.x * w} y={t.y * h} fontSize={m * 0.06} textAnchor="middle" dominantBaseline="central">×</text>)}
        </svg>
      </div>
    </figure>
  );
}
