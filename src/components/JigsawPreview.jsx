import { useEffect, useState } from 'react';
import { adminApi } from '../api';
import { useAuth } from '../auth';
import { AGE_GROUPS } from '../ageGroups';
import { imageSrc } from '../differences';
import { cutFor, gridLines, smallPictureWarning } from '../jigsaw';
import { PUZZLE_DIFFICULTIES } from '../puzzles';
import { Icon } from './icons';

// Jigsaw (Milestone 3, Puzzles part 3): how the app will cut the picture for an age group and difficulty. The piece counts
// come from Sparks settings, which only a Full Admin may read; a Content Editor sees the starting values, and is told so.
export default function JigsawPreview({ image, ageGroups, difficulty }) {
  const { isFull } = useAuth();
  const [on, setOn] = useState(false);
  const [rules, setRules] = useState(null);        // the server's puzzleRules
  const [unread, setUnread] = useState(!isFull);   // the settings could not be read
  const [age, setAge] = useState(null);            // null: the puzzle's first age group
  const [level, setLevel] = useState(difficulty);

  useEffect(() => setLevel(difficulty), [difficulty]);   // follows the puzzle until another one is tried
  useEffect(() => {
    if (!on || !isFull || rules) return;
    adminApi.sparksConfig().then((c) => { setRules(c.puzzleRules || {}); setUnread(!c.puzzleRules?.jigsawPieces); }, () => setUnread(true));
  }, [on, isFull, rules]);

  const warning = smallPictureWarning(image);
  const ageGroup = age ?? ageGroups[0] ?? AGE_GROUPS[0].key;
  const ready = on && (rules || unread);
  const cut = cutFor(rules, ageGroup, level);
  const { width: w, height: h } = image;
  const { xs, ys } = gridLines(cut, w, h);
  const path = [...xs.map((x) => `M${x} 0V${h}`), ...ys.map((y) => `M0 ${y}H${w}`)].join('');
  return (
    <section className="jig-preview" aria-label="Preview pieces">
      {warning && <p className="notice danger" role="alert"><Icon name="alert" size={16} />{warning}</p>}
      <div className="gd-bar">
        <button type="button" className="btn-secondary btn-sm" aria-pressed={on} onClick={() => setOn(!on)}><Icon name="puzzle" size={14} />{on ? 'Hide pieces' : 'Preview pieces'}</button>
        {on && <>
          <label className="inline">Preview age group
            <select value={ageGroup} onChange={(e) => setAge(e.target.value)}>
              {AGE_GROUPS.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
            </select>
          </label>
          <label className="inline">Preview difficulty
            <select value={level} onChange={(e) => setLevel(e.target.value)}>
              {PUZZLE_DIFFICULTIES.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
            </select>
          </label>
        </>}
      </div>
      {on && !ready && <p className="muted">Loading the piece counts…</p>}
      {ready && <>
        <p role="status"><b>{cut.pieces} pieces</b> · {cut.rows} rows × {cut.cols} columns · each {Math.round(w / cut.cols)}×{Math.round(h / cut.rows)} px · rotation {cut.rotation ? 'on' : 'off'}</p>
        {unread && <p className="hint">{isFull ? 'The Sparks settings could not be read.' : 'Only a Full Admin can read the Sparks settings.'} This preview uses the starting piece counts; the app uses the current ones.</p>}
        <div className="gd-frame jig-frame">
          <img src={imageSrc(image)} alt="The picture with the cuts drawn on it" />
          <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
            <path className="jig-under" d={path} vectorEffect="non-scaling-stroke" />
            <path className="jig-cut" d={path} vectorEffect="non-scaling-stroke" />
          </svg>
        </div>
      </>}
    </section>
  );
}
