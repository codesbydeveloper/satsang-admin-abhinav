import { useEffect, useState } from 'react';
import { adminApi } from '../api';
import { ageGroupLabel } from '../ageGroups';
import { Err, fmt, Modal, PageHead, useAction, useToast } from '../components/ui';
import { Icon } from '../components/icons';
import { gridOf, JIGSAW_PIECES, jigsawAges, jigsawChanges, jigsawRulesBody, piecesFor } from '../jigsaw';
import { PUZZLE_RULES } from '../puzzles';
import { MAX_REWARD, REWARD_ACTIVITIES } from '../sparks';

// Sparks settings (Full Admin): the reward per activity and age group that Quizzes, Games, Puzzles and Learn give
// from Milestone 3 (backend GET/PUT /admin/sparks/config, audited sparks.config_changed). Only changed cells are sent.
// Plus the puzzle rules (puzzleRules) and the Jigsaw pieces / rotation per age group, when the backend sends them.
const cellKey = (activity, ageGroup) => `${activity}|${ageGroup}`;

export default function SparksSettings() {
  const [config, setConfig] = useState(null);   // the server's answer
  const [form, setForm] = useState({});         // cellKey → input text
  const [rules, setRules] = useState({});       // puzzle rule key → input text
  const [jigsaw, setJigsaw] = useState({});     // { jigsawPieces, jigsawRotation }: ageGroup → value
  const [confirming, setConfirming] = useState(false);
  const load = useAction();
  const save = useAction();
  const toast = useToast();

  const fill = (c) => {
    setConfig(c);
    setForm(Object.fromEntries(c.rewards.map((r) => [cellKey(r.activity, r.ageGroup), String(r.sparks)])));
    setRules(Object.fromEntries(PUZZLE_RULES.filter((r) => c.puzzleRules?.[r.key] != null).map((r) => [r.key, String(c.puzzleRules[r.key])])));
    setJigsaw({ jigsawPieces: { ...c.puzzleRules?.jigsawPieces }, jigsawRotation: { ...c.puzzleRules?.jigsawRotation } });
  };
  useEffect(() => { load.run(async () => fill(await adminApi.sparksConfig())); /* eslint-disable-next-line */ }, []);

  const saved = Object.fromEntries((config?.rewards || []).map((r) => [cellKey(r.activity, r.ageGroup), r]));
  const activities = config?.activities || Object.keys(REWARD_ACTIVITIES);
  const groups = config?.ageGroups || [];
  const parse = (v) => (/^\d+$/.test(String(v ?? '').trim()) ? Number(String(v).trim()) : NaN);
  const validCell = (k) => { const n = parse(form[k]); return Number.isInteger(n) && n >= 0 && n <= MAX_REWARD; };
  const keys = Object.keys(form);
  const invalid = keys.filter((k) => !validCell(k));
  const changes = keys.filter((k) => validCell(k) && saved[k] && parse(form[k]) !== saved[k].sparks)
    .map((k) => { const [activity, ageGroup] = k.split('|'); return { activity, ageGroup, from: saved[k].sparks, to: parse(form[k]) }; });
  const shownRules = PUZZLE_RULES.filter((r) => r.key in rules);
  const validRule = (r) => { const n = parse(rules[r.key]); return n >= r.min && n <= r.max; };
  const badRules = shownRules.filter((r) => !validRule(r));
  const ruleChanges = shownRules.filter((r) => validRule(r) && parse(rules[r.key]) !== config.puzzleRules[r.key])
    .map((r) => ({ ...r, from: config.puzzleRules[r.key], to: parse(rules[r.key]) }));
  const jigAges = jigsawAges(config?.puzzleRules);
  const jigChanges = jigsawChanges(config?.puzzleRules, jigsaw);
  const total = changes.length + ruleChanges.length + jigChanges.length;
  const blocked = invalid.length > 0 || badRules.length > 0;

  const submit = () => save.run(async () => {
    const r = await adminApi.saveSparksConfig({
      ...(changes.length ? { rewards: changes.map(({ activity, ageGroup, to }) => ({ activity, ageGroup, sparks: to })) } : {}),
      ...(ruleChanges.length || jigChanges.length
        ? { puzzleRules: { ...Object.fromEntries(ruleChanges.map((c) => [c.key, c.to])), ...jigsawRulesBody(jigChanges) } } : {}),
    });
    setConfirming(false); fill(r);
    const n = (r.changed?.length ?? changes.length) + (r.puzzleRulesChanged?.length ?? ruleChanges.length + jigChanges.length);
    toast.show(n ? `Sparks settings saved · ${n} change${n === 1 ? '' : 's'}` : 'No changes to save');
  });
  const label = (g) => groups.find((x) => x.key === g)?.label || ageGroupLabel(g) || g;
  const actLabel = (a) => REWARD_ACTIVITIES[a] || a;

  return (
    <div className="page">
      <PageHead title="Sparks settings" subtitle="How many Sparks each activity gives, per age group. Quizzes, Games, Puzzles and Learn use these values; changes apply from the next activity finished." />
      <p className="notice info" role="note"><Icon name="alert" size={16} /><span><strong>Values to be confirmed by Loyadham.</strong> The starting values are defaults; cells still on the default are marked “default”.</span></p>
      <div className="card flush">
        {load.error && <div style={{ padding: '12px 20px 0' }}><Err error={load.error} /></div>}
        {!config && !load.error && <p className="muted" style={{ padding: 20 }}>Loading…</p>}
        {config && (
          <form onSubmit={(e) => { e.preventDefault(); if (total && !blocked) setConfirming(true); }}>
            <div className="table-scroll">
              <table className="sparks-config">
                <thead><tr><th>Age group</th>{activities.map((a) => <th key={a} className="num">{actLabel(a)}</th>)}</tr></thead>
                <tbody>
                  {groups.map((g) => (
                    <tr key={g.key}>
                      <th scope="row">{g.label}</th>
                      {activities.map((a) => {
                        const k = cellKey(a, g.key); const s = saved[k];
                        if (!s) return <td key={a} className="num muted">—</td>;
                        const bad = !validCell(k); const changed = !bad && parse(form[k]) !== s.sparks;
                        return (
                          <td key={a} className={`num${changed ? ' cell-changed' : ''}`}>
                            <input type="number" inputMode="numeric" min={0} max={MAX_REWARD} step={1} value={form[k]} aria-invalid={bad || undefined}
                              aria-label={`${actLabel(a)} Sparks for ${g.label}`} onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                              title={s.updatedAt ? `Last changed ${fmt(s.updatedAt)}` : undefined} />
                            {s.isDefault && !changed && <span className="tag" title={`Default: ${s.defaultSparks}`}>default</span>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {shownRules.length > 0 && (
              <section className="puzzle-rules" aria-label="Puzzle rules">
                <h3>Puzzle rules</h3>
                {shownRules.map((r) => {
                  const bad = !validRule(r);
                  return (
                    <div key={r.key}>
                      <label>{r.label}
                        <input type="number" inputMode="numeric" min={r.min} max={r.max} step={1} value={rules[r.key]} aria-invalid={bad || undefined}
                          className={ruleChanges.some((c) => c.key === r.key) ? 'cell-changed' : undefined} onChange={(e) => setRules({ ...rules, [r.key]: e.target.value })} />
                      </label>
                      {bad ? <span className="field-error">Use a whole number from {r.min} to {r.max.toLocaleString()}.</span> : <p className="hint">{r.hint}</p>}
                    </div>
                  );
                })}
              </section>
            )}
            {jigAges.length > 0 && (
              <section className="jigsaw-rules" aria-label="Jigsaw pieces">
                <h3>Jigsaw pieces per age group</h3>
                <p className="hint">The pieces are for a Medium puzzle. Easy uses the next smaller count, Hard the next bigger one. With rotation on, pieces also have to be turned the right way.</p>
                <div className="table-scroll">
                  <table className="sparks-config">
                    <thead><tr><th>Age group</th><th>Pieces (Medium)</th><th>Easy</th><th>Hard</th><th>Rotation</th></tr></thead>
                    <tbody>{jigAges.map(({ key: g, label: name }) => {
                      const changed = (key) => (jigChanges.some((c) => c.key === key && c.ageGroup === g) ? 'cell-changed' : undefined);
                      const setAge = (key, value) => setJigsaw({ ...jigsaw, [key]: { ...jigsaw[key], [g]: value } });
                      const pieces = jigsaw.jigsawPieces[g]; const on = !!jigsaw.jigsawRotation[g];
                      return (
                        <tr key={g}>
                          <th scope="row">{name}</th>
                          <td className={changed('jigsawPieces')}>
                            <select value={pieces} onChange={(e) => setAge('jigsawPieces', Number(e.target.value))} aria-label={`Jigsaw pieces for ${name}`}>
                              {JIGSAW_PIECES.map((n) => <option key={n} value={n}>{n} ({gridOf(n).rows} × {gridOf(n).cols})</option>)}
                            </select>
                          </td>
                          <td>{piecesFor(pieces, 'easy')}</td>
                          <td>{piecesFor(pieces, 'hard')}</td>
                          <td className={changed('jigsawRotation')}>
                            <label className="switch">
                              <input type="checkbox" role="switch" checked={on} onChange={(e) => setAge('jigsawRotation', e.target.checked)} aria-label={`Jigsaw rotation for ${name}`} />
                              <span className="switch-track" aria-hidden="true" />{on ? 'On' : 'Off'}
                            </label>
                          </td>
                        </tr>
                      );
                    })}</tbody>
                  </table>
                </div>
              </section>
            )}
            <div className="row" style={{ padding: '14px 20px' }}>
              <button disabled={!total || blocked || save.busy}><Icon name="check" size={16} />Save</button>
              {(total > 0 || blocked) && <button type="button" className="btn-secondary" onClick={() => fill(config)} disabled={save.busy}>Undo changes</button>}
              <span className="muted">{invalid.length ? `Each value must be a whole number from 0 to ${MAX_REWARD.toLocaleString()}.`
                : badRules.length ? 'Check the puzzle rules.'
                : total ? `${total} unsaved change${total === 1 ? '' : 's'}` : 'Every change is recorded in the audit log.'}</span>
            </div>
          </form>
        )}
      </div>

      {confirming && (
        <Modal title="Save Sparks settings?" onClose={() => { if (!save.busy) setConfirming(false); }}>
          <p>{total} value{total === 1 ? '' : 's'} will change:</p>
          <ul className="change-list">
            {changes.map((c) => <li key={cellKey(c.activity, c.ageGroup)}>{actLabel(c.activity)} · {label(c.ageGroup)}: <b>{c.from}</b> → <b>{c.to}</b></li>)}
            {ruleChanges.map((c) => <li key={c.key}>{c.label}: <b>{c.from}</b> → <b>{c.to}</b></li>)}
            {jigChanges.map((c) => <li key={`${c.key}|${c.ageGroup}`}>{c.key === 'jigsawPieces'
              ? <>Jigsaw pieces · {label(c.ageGroup)}: <b>{c.from}</b> → <b>{c.to}</b></>
              : <>Jigsaw rotation · {label(c.ageGroup)}: <b>{c.from ? 'On' : 'Off'}</b> → <b>{c.to ? 'On' : 'Off'}</b></>}</li>)}
          </ul>
          <p className="muted">Applies to activities finished from now on. Sparks already given are not changed. Recorded in the audit log.</p>
          <Err error={save.error} />
          <div className="modal-foot">
            <button type="button" className="btn-secondary" onClick={() => setConfirming(false)} disabled={save.busy}>Cancel</button>
            <button type="button" onClick={submit} disabled={save.busy}>{save.busy && <span className="spinner" aria-hidden="true" />}{save.busy ? 'Saving…' : 'Save changes'}</button>
          </div>
        </Modal>
      )}
      {toast.element}
    </div>
  );
}
