import { useEffect, useState } from 'react';
import { adminApi } from '../api';
import { useAuth } from '../auth';
import { Err, PageHead, useAction } from '../components/ui';
import { Icon } from '../components/icons';

// Quiz settings (Quizzes area): questions per quiz and the repeat reward %, stored as quizRules in the backend's
// GET/PUT /admin/sparks/config (audited sparks.config_changed). Only the changed rules are sent.
// Full Admin edits. A Content Editor (no access to /admin/sparks/config) reads the same quizRules from
// GET /admin/questions/config (backend 7e84fd3) and sees them read only: inputs disabled, no Save.
export const QUIZ_RULES = [
  { key: 'questionsPerQuiz', label: 'Questions per quiz', min: 5, max: 50,
    hint: 'Questions in each quiz or practice session. Groups with fewer usable questions give all of them.' },
  { key: 'quizRepeatRewardPercent', label: 'Repeat reward percent', min: 0, max: 100,
    hint: 'Sparks given when a user replays a quiz they already finished.' },
];

const parse = (v) => (/^\d+$/.test(String(v ?? '').trim()) ? Number(String(v).trim()) : NaN);
export const validRule = (r, v) => { const n = parse(v); return Number.isInteger(n) && n >= r.min && n <= r.max; };

export default function QuizSettings() {
  const { isFull } = useAuth();
  const [saved, setSaved] = useState(null);   // quizRules from the server
  const [form, setForm] = useState({});       // rule key → input text
  const [ok, setOk] = useState('');
  const load = useAction();
  const save = useAction();

  const fill = (rules) => {
    setSaved(rules);
    setForm(Object.fromEntries(QUIZ_RULES.map((r) => [r.key, rules?.[r.key] == null ? '' : String(rules[r.key])])));
  };
  useEffect(() => {
    load.run(async () => {
      const { quizRules } = await (isFull ? adminApi.sparksConfig() : adminApi.questionConfig());
      if (!quizRules) throw new Error('The server did not send the quiz settings.');
      fill(quizRules);
    });
  /* eslint-disable-next-line */ }, [isFull]);

  const bad = QUIZ_RULES.filter((r) => !validRule(r, form[r.key]));
  const changes = QUIZ_RULES.filter((r) => validRule(r, form[r.key]) && parse(form[r.key]) !== saved?.[r.key]);
  const readOnly = !isFull;

  const submit = (e) => {
    e.preventDefault();
    setOk('');
    if (readOnly || bad.length || !changes.length) return;
    save.run(async () => {
      const r = await adminApi.saveSparksConfig({ quizRules: Object.fromEntries(changes.map((c) => [c.key, parse(form[c.key])])) });
      fill(r.quizRules || { ...saved, ...Object.fromEntries(changes.map((c) => [c.key, parse(form[c.key])])) });
      setOk('Quiz settings saved.');
    });
  };

  return (
    <div className="page">
      <PageHead title="Quiz settings" subtitle="How long a quiz is and what a replay earns. Changes apply to quizzes started from now on." />
      {readOnly && !load.error && (
        <p className="notice info" role="note"><Icon name="lock" size={16} /><span>Read only: only a Full Admin can change the quiz settings.</span></p>
      )}
      <div className="card">
        {load.error ? (
          <div>
            <p><strong>Could not load the quiz settings.</strong> Refresh the page to try again.</p>
            <Err error={load.error} />
          </div>
        )
          : !saved ? <p className="muted">Loading…</p>
          : (
            <form onSubmit={submit} noValidate aria-label="Quiz settings">
              <div className="puzzle-rules" style={{ padding: 0, borderTop: 0 }}>
                {QUIZ_RULES.map((r) => {
                  const invalid = !readOnly && bad.includes(r);
                  const errId = `${r.key}-error`;
                  return (
                    <div key={r.key}>
                      <label>{r.label}
                        <input type="number" inputMode="numeric" min={r.min} max={r.max} step={1} value={form[r.key]} disabled={readOnly || save.busy}
                          aria-invalid={invalid || undefined} aria-describedby={invalid ? errId : undefined}
                          className={changes.includes(r) ? 'cell-changed' : undefined}
                          onChange={(e) => { setOk(''); setForm({ ...form, [r.key]: e.target.value }); }} />
                      </label>
                      {invalid ? <span className="field-error" id={errId}>Use a whole number from {r.min} to {r.max}.</span> : <p className="hint">{r.hint}</p>}
                    </div>
                  );
                })}
              </div>
              {!readOnly && (
                <>
                  <Err error={save.error} />
                  <div className="row" style={{ marginTop: 14 }}>
                    <button disabled={save.busy || bad.length > 0 || !changes.length}>
                      {save.busy ? <span className="spinner" aria-hidden="true" /> : <Icon name="check" size={16} />}{save.busy ? 'Saving…' : 'Save'}
                    </button>
                    {changes.length > 0 && <button type="button" className="btn-secondary" onClick={() => { setOk(''); fill(saved); }} disabled={save.busy}>Undo changes</button>}
                    <span className="muted" role="status">{bad.length ? 'Fix the values marked in red before saving.'
                      : ok || (changes.length ? `${changes.length} unsaved change${changes.length === 1 ? '' : 's'}` : 'Every change is recorded in the audit log.')}</span>
                  </div>
                </>
              )}
            </form>
          )}
      </div>
    </div>
  );
}
