'use client';

import { type InputHTMLAttributes, type ReactNode, useCallback, useEffect, useRef } from 'react';
import { summaryTitle } from '@/lib/children';
import { type Dated, type DatePart, type FamilyError, ageLine, everydayPhone, isPhone, storedPhone } from '@/lib/families';
import { MONTHS } from '@/lib/schedule';
import { Icon } from '../Icon';
import { FieldError } from '../account/Fields';
import { DialogBox } from './RecordSession';

// The boxes shared by "Add a family" and the correction dialogs (design/add-family/spec.md §2, §6). They hold another
// person's details, so the browser is asked not to fill in or remember any of them (WCAG 1.3.5 is about the user's own
// details). Label, hint, error, then the box; nothing is checked while she types.

/**
 * What follows leaving a box waits until a press that is under way has ended. Otherwise an error that appears on the
 * way to "Save" would move the button from under the pointer, and the press would be lost.
 */
export function useAfterPress(): (act: () => void) => void {
  const down = useRef(false);
  useEffect(() => {
    const press = () => {
      down.current = true;
    };
    const end = () => {
      down.current = false;
    };
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
    return () => {
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
    };
  }, []);
  return useCallback((act) => {
    const soon = () => window.setTimeout(act, 60);
    if (down.current) window.addEventListener('pointerup', soon, { once: true });
    else soon();
  }, []);
}

type InputProps = Pick<InputHTMLAttributes<HTMLInputElement>, 'type' | 'inputMode' | 'autoCapitalize'>;

export function TextBox({
  id,
  label,
  hint,
  error,
  value,
  onChange,
  onLeave,
  ...input
}: InputProps & {
  id: string;
  label: ReactNode;
  hint?: string;
  error: string | null;
  value: string;
  onChange: (v: string) => void;
  onLeave?: () => void;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {hint ? (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
      <FieldError id={`${id}-err`} text={error} />
      <input
        className="input"
        type="text"
        autoCapitalize="words"
        {...input}
        id={id}
        value={value}
        autoComplete="off"
        spellCheck={false}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hint ? `${id}-hint` : '', error ? `${id}-err` : ''].filter(Boolean).join(' ') || undefined}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onLeave}
      />
    </div>
  );
}

/** AF-22. A whole number goes back into the box in its everyday form. */
export function PhoneBox({
  id,
  optional,
  error,
  value,
  onChange,
  onLeave,
}: {
  id: string;
  optional: boolean;
  error: string | null;
  value: string;
  onChange: (v: string) => void;
  onLeave: () => void;
}) {
  const later = useAfterPress();
  return (
    <TextBox
      id={id}
      label={
        <>
          Phone{optional ? <span className="mc-opt"> (optional)</span> : null}
        </>
      }
      hint="Like 0917 000 0000. For a number outside the Philippines, start with +."
      type="tel"
      inputMode="tel"
      error={error}
      value={value}
      onChange={onChange}
      onLeave={() => {
        const stored = storedPhone(value);
        if (isPhone(stored) && everydayPhone(stored) !== value) later(() => onChange(everydayPhone(stored)));
        onLeave();
      }}
    />
  );
}

/** An address that breaks after the @ first, so it can be read back on a narrow screen. */
export function EmailText({ email }: { email: string }) {
  const at = email.indexOf('@') + 1;
  return (
    <>
      {email.slice(0, at)}
      <wbr />
      {email.slice(at)}
    </>
  );
}

/** AF-26 and AF-27. `onLeave`: focus left the whole date, not one of its boxes. */
export function BirthBoxes({
  idp,
  error,
  value,
  onChange,
  onLeave,
}: {
  idp: string;
  error: FamilyError | null;
  value: Dated;
  onChange: (part: DatePart, v: string) => void;
  onLeave: () => void;
}) {
  const errId = `${idp}-birth-err`;
  const wrong = (p: DatePart) => error?.marked?.includes(p) || undefined;
  const shared = (p: DatePart) => ({
    className: 'input',
    id: `${idp}-${p}`,
    value: value[p],
    autoComplete: 'off',
    'aria-invalid': wrong(p),
    'aria-describedby': wrong(p) ? errId : undefined,
  });
  const number = (p: 'day' | 'year', label: string) => (
    <label>
      {label}
      <input {...shared(p)} type="text" inputMode="numeric" onChange={(e) => onChange(p, e.target.value)} />
    </label>
  );
  return (
    <fieldset
      className="field"
      aria-describedby={`${idp}-birth-hint${error ? ` ${errId}` : ''}`}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) onLeave();
      }}
    >
      <legend>Birth date</legend>
      <p className="hint" id={`${idp}-birth-hint`}>
        For example, 3 May 2021.
      </p>
      <FieldError id={errId} text={error?.text ?? null} />
      <div className="mc-dob">
        {number('day', 'Day')}
        <label>
          Month
          <select {...shared('month')} onChange={(e) => onChange('month', e.target.value)}>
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
      <p className="af-age" aria-live="polite">
        {ageLine(value)}
      </p>
    </fieldset>
  );
}

/** AF-40. Takes focus each time Save finds something; each line goes to its box. */
export function ErrorSummary({ found, boxOf }: { found: { n: number; list: readonly FamilyError[] }; boxOf: (e: FamilyError) => string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), [found]);
  if (found.list.length === 0) return null;
  return (
    <div className="err-summary" role="alert" tabIndex={-1} ref={ref}>
      <h2>
        <Icon name="alert" />
        <span>{summaryTitle(found.list.length)}</span>
      </h2>
      <ul>
        {found.list.map((e) => (
          <li key={e.group}>
            <a
              href={`#${boxOf(e)}`}
              onClick={(ev) => {
                ev.preventDefault();
                document.getElementById(boxOf(e))?.focus();
              }}
            >
              {e.text}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** AF-56, AF-58. */
export function Trouble({ kind, busy, onRetry }: { kind: 'unsure' | 'refused'; busy: boolean; onRetry: () => void }): ReactNode {
  if (kind === 'refused') {
    return (
      <DialogBox title="It wasn’t saved">
        <p>Nothing was changed. Check the details, then try again.</p>
      </DialogBox>
    );
  }
  return (
    <DialogBox title="We couldn’t tell if it was saved">
      <p>Check the connection, then try again. It won’t be saved twice.</p>
      <p>
        <button className="btn btn-tonal btn-sm" type="button" aria-disabled={busy || undefined} onClick={onRetry}>
          Try again
        </button>
      </p>
    </DialogBox>
  );
}
