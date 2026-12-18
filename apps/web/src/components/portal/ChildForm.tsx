'use client';

import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { type Box, type ChildForm as Form, type FormError, type Group, RELATIONSHIPS, checkForm, summaryTitle } from '@/lib/children';
import { MONTHS } from '@/lib/schedule';
import { Flag } from '../Flag';
import { Icon } from '../Icon';

// The form of "Add a child" and "Edit {child}'s details" (design/my-children/spec.md §3). It checks on Send, never
// while typing; the API checks again. The answers live in the page's memory only (SKILL.md §1.6, §9.9), and the
// boxes ask the browser not to fill in or remember them: this is the child's data, not the parent's.

const ID: Record<Box, string> = {
  given: 'mc-given',
  family: 'mc-family',
  nickname: 'mc-nickname',
  day: 'mc-day',
  month: 'mc-month',
  year: 'mc-year',
  relationship: `mc-rel-${RELATIONSHIPS[0]!.id}`,
};
const errId = (g: Group) => `mc-${g}-err`;

export interface Found {
  readonly n: number;
  readonly list: readonly FormError[];
}

export function ChildForm({
  form,
  onChange,
  edit,
  found,
  relationship,
  note,
  message,
  online,
  busy,
  button,
  working,
  onSend,
  after,
}: {
  form: Form;
  onChange: (f: Form) => void;
  edit: boolean;
  /** Field errors the API found, shown like the form's own. A new object for each answer. */
  found: Found | null;
  /** MC-30, on the edit page in place of the choices. */
  relationship?: ReactNode;
  /** The line above the button (MC-27). */
  note?: ReactNode;
  /** What the last press ended in (MC-53 to MC-58), above the button. */
  message: ReactNode;
  online: boolean;
  busy: boolean;
  button: string;
  working: { label: string; spoken: string };
  onSend: () => void;
  after?: ReactNode;
}) {
  const [checked, setChecked] = useState<Found>({ n: 0, list: [] });
  const [seen, setSeen] = useState(found);
  const summary = useRef<HTMLDivElement>(null);
  if (found !== seen) {
    setSeen(found);
    if (found) setChecked({ n: checked.n + 1, list: found.list });
  }
  const errors = checked.list;
  useEffect(() => {
    if (checked.list.length > 0) summary.current?.focus();
  }, [checked]);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !online) return;
    const list = checkForm(form, edit);
    setChecked((c) => ({ n: c.n + 1, list }));
    if (list.length === 0) onSend();
  }

  const set = (k: Box) => (value: string) => onChange({ ...form, [k]: value });
  const errorOf = (g: Group) => errors.find((e) => e.group === g) ?? null;
  const wrong = (b: Box) => errors.some((e) => e.marked.includes(b)) || undefined;
  const described = (g: Group, hint?: string) => [hint, errorOf(g) ? errId(g) : null].filter(Boolean).join(' ') || undefined;

  const error = (g: Group) => {
    const e = errorOf(g);
    return e ? (
      <p className="err" id={errId(g)}>
        <Icon name="alert" />
        <span>
          {e.text}
          {e.id === 'MC-49' ? (
            <>
              {' '}
              <Flag kind="open" note="§16.35, §16.45" />
            </>
          ) : null}
        </span>
      </p>
    ) : null;
  };

  const name = (g: 'given' | 'family' | 'nickname', label: ReactNode, help: string | null) => (
    <div className="field">
      <label htmlFor={ID[g]}>{label}</label>
      {help ? (
        <p className="hint" id={`${ID[g]}-hint`}>
          {help}
        </p>
      ) : null}
      {error(g)}
      <input
        className="input"
        type="text"
        id={ID[g]}
        value={form[g]}
        onChange={(e) => set(g)(e.target.value)}
        autoComplete="off"
        autoCapitalize="words"
        spellCheck={false}
        aria-invalid={wrong(g)}
        aria-describedby={described(g, help ? `${ID[g]}-hint` : undefined)}
      />
    </div>
  );

  const number = (b: 'day' | 'year', label: string) => (
    <label>
      {label}
      <input
        className="input"
        type="text"
        id={ID[b]}
        value={form[b]}
        onChange={(e) => set(b)(e.target.value)}
        inputMode="numeric"
        autoComplete="off"
        aria-invalid={wrong(b)}
        aria-describedby={wrong(b) ? errId('birth') : undefined}
      />
    </label>
  );

  return (
    <form className="card mc-form" onSubmit={submit} noValidate autoComplete="off">
      {errors.length > 0 ? (
        <div className="err-summary" role="alert" tabIndex={-1} ref={summary}>
          <h2>
            <Icon name="alert" />
            <span>{summaryTitle(errors.length)}</span>
          </h2>
          <ul>
            {errors.map((e) => (
              <li key={e.group}>
                <a
                  href={`#${ID[e.focus]}`}
                  onClick={(ev) => {
                    ev.preventDefault();
                    document.getElementById(ID[e.focus])?.focus();
                  }}
                >
                  {e.text}
                </a>
              </li>
            ))}
          </ul>
          <p>
            <Flag kind="clinic" note="error wording" />
          </p>
        </div>
      ) : null}

      {name('given', 'Child’s given name', 'All given names, like Maria Lia. No middle name.')}
      {name('family', 'Child’s family name', null)}
      {name(
        'nickname',
        <>
          Nickname <span className="mc-opt">(optional)</span>
        </>,
        'The name you use every day. We show it in this portal.',
      )}

      <fieldset className="field" aria-describedby={described('birth', 'mc-birth-hint')}>
        <legend>Child’s birth date</legend>
        <p className="hint" id="mc-birth-hint">
          For example, 3 May 2021.
        </p>
        {error('birth')}
        <div className="mc-dob">
          {number('day', 'Day')}
          <label>
            Month
            <select
              className="input"
              id={ID.month}
              value={form.month}
              onChange={(e) => set('month')(e.target.value)}
              autoComplete="off"
              aria-invalid={wrong('month')}
              aria-describedby={wrong('month') ? errId('birth') : undefined}
            >
              <option value="">Month</option>
              {MONTHS.map((m, i) => (
                <option key={m} value={String(i + 1)}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          {number('year', 'Year')}
        </div>
      </fieldset>

      <div className="info-box pb-box">
        <Icon name="shield" />
        <div>
          <b>Why we ask for the birth date</b>
          <p>
            It helps the clinic tell children with similar names apart, and shows the services for your child’s age. Please don’t send a diagnosis, school or
            medical details here.
          </p>
          {/* A new tab: this page keeps what was typed only while it stays open (MC-28). */}
          <p>
            <a className="link-btn" href="/privacy" target="_blank" rel="noopener">
              Read our privacy notice<span className="sr"> (opens in a new tab)</span>
            </a>
          </p>
          <p>
            <Flag kind="clinic" note="wording" /> <Flag kind="counsel" note="privacy wording" />
          </p>
        </div>
      </div>

      {edit ? (
        relationship
      ) : (
        <fieldset className="field" aria-describedby={described('relationship')}>
          <legend>You are the child’s…</legend>
          {error('relationship')}
          <div className="radios mc-rels">
            {RELATIONSHIPS.map((r) => (
              <div className="radio" key={r.id}>
                <input
                  type="radio"
                  name="mc-relationship"
                  id={`mc-rel-${r.id}`}
                  checked={form.relationship === r.id}
                  onChange={() => set('relationship')(r.id)}
                  aria-describedby={errorOf('relationship') ? errId('relationship') : undefined}
                />
                <label htmlFor={`mc-rel-${r.id}`}>{r.label}</label>
              </div>
            ))}
          </div>
        </fieldset>
      )}

      {note}
      {message}
      <p className="pb-offline" role="status">
        {online ? null : (
          <>
            <Icon name="wifioff" />
            <span>
              <b>You’re offline.</b> What you typed is still here. Send it when you’re back online. <Flag kind="clinic" note="wording" />
            </span>
          </>
        )}
      </p>
      <SendButton label={button} busy={busy} online={online} working={working} />
      {after}
    </form>
  );
}

/** The one main button of a page. It keeps focus while it works and ignores a second press (spec §5). */
export function SendButton({
  label,
  busy,
  online = true,
  working,
  onPress,
  ghost = false,
}: {
  label: string;
  busy: boolean;
  online?: boolean;
  working: { label: string; spoken: string };
  /** Left out: the button submits its form, which checks `busy` and `online` itself. */
  onPress?: () => void;
  ghost?: boolean;
}) {
  return (
    <div className="mc-send">
      <button
        className={`btn ${ghost ? 'btn-ghost' : 'btn-primary'}`}
        type={onPress ? 'button' : 'submit'}
        onClick={onPress}
        aria-disabled={busy || !online || undefined}
      >
        {busy ? <span className="spinner" aria-hidden="true" /> : null}
        {busy ? working.label : label}
      </button>
      <span className="sr" role="status">
        {busy ? working.spoken : ''}
      </span>
    </div>
  );
}
