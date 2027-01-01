'use client';

import { useState } from 'react';
import { Flag, type FlagKind } from '../Flag';
import { Icon } from '../Icon';

// Form fields for the account screens. Paste and password managers are welcome (SKILL.md §3.3): no paste
// blocking, standard autocomplete tokens, and a Show button. Errors are tied to their field (§13.4).

/** The shortest password the API takes (SKILL.md §3.3). The API checks it again; this only words the error. */
const MIN_PASSWORD = 15;

/**
 * The error for a refused password. It says what is new (how many characters are missing) instead of repeating
 * the hint under the field word for word (design/parent-account research, screen 06b).
 */
export function passwordProblemText(code: string, password: string): string {
  if (code === 'too_short') {
    const n = [...password].length;
    const more = Math.max(1, MIN_PASSWORD - n);
    return `Your password has ${n} character${n === 1 ? '' : 's'}. Add ${more} more, or try a short sentence.`;
  }
  if (code === 'too_long') return 'Use 256 characters or fewer.';
  if (code === 'breached') return 'This password is on a list of leaked passwords. Please choose another.';
  return 'Please choose another password.';
}

/** `flag` marks an error line that promises a step not built or approved yet (SKILL.md §1.9). */
export function FieldError({ id, text, flag }: { id: string; text: string | null; flag?: FlagKind }) {
  if (!text) return null;
  return (
    <p className="err" id={id}>
      <Icon name="alert" />
      <span>
        {text}
        {flag ? (
          <>
            {' '}
            <Flag kind={flag} />
          </>
        ) : null}
      </span>
    </p>
  );
}

interface TextFieldProps {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (v: string) => void;
  readonly type?: 'email' | 'text';
  readonly autoComplete: string;
  readonly error?: string | null;
  readonly errorFlag?: FlagKind;
  readonly hint?: string;
  /** Marks a hint whose words wait for approval (SKILL.md §1.9). */
  readonly hintFlag?: FlagKind;
  readonly inputMode?: 'text' | 'numeric' | 'email';
  readonly className?: string;
  readonly maxLength?: number;
  readonly disabled?: boolean;
  readonly autoCapitalize?: string;
  readonly placeholder?: string;
}

export function TextField(p: TextFieldProps) {
  const described = [p.hint ? `${p.id}-hint` : null, p.error ? `${p.id}-err` : null].filter(Boolean).join(' ');
  return (
    <div className="field">
      <label htmlFor={p.id}>{p.label}</label>
      <input
        className={`input${p.className ? ` ${p.className}` : ''}`}
        id={p.id}
        name={p.id}
        type={p.type ?? 'text'}
        autoComplete={p.autoComplete}
        inputMode={p.inputMode}
        value={p.value}
        maxLength={p.maxLength}
        disabled={p.disabled}
        autoCapitalize={p.autoCapitalize}
        placeholder={p.placeholder}
        spellCheck={false}
        aria-invalid={p.error ? true : undefined}
        aria-describedby={described || undefined}
        onChange={(e) => p.onChange(e.target.value)}
      />
      {p.hint ? (
        <p className="hint" id={`${p.id}-hint`}>
          {p.hint}
          {p.hintFlag ? (
            <>
              {' '}
              <Flag kind={p.hintFlag} />
            </>
          ) : null}
        </p>
      ) : null}
      <FieldError id={`${p.id}-err`} text={p.error ?? null} flag={p.errorFlag} />
    </div>
  );
}

interface PasswordFieldProps {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (v: string) => void;
  readonly autoComplete: 'current-password' | 'new-password';
  readonly error?: string | null;
  readonly hint?: string;
  readonly disabled?: boolean;
  readonly readOnly?: boolean;
}

export function PasswordField(p: PasswordFieldProps) {
  const [shown, setShown] = useState(false);
  const described = [p.hint ? `${p.id}-hint` : null, p.error ? `${p.id}-err` : null].filter(Boolean).join(' ');
  return (
    <div className="field">
      <label htmlFor={p.id}>{p.label}</label>
      <div className="pwrap">
        <input
          className="input"
          id={p.id}
          name={p.id}
          type={shown ? 'text' : 'password'}
          autoComplete={p.autoComplete}
          value={p.value}
          disabled={p.disabled}
          readOnly={p.readOnly}
          spellCheck={false}
          autoCapitalize="none"
          aria-invalid={p.error ? true : undefined}
          aria-describedby={described || undefined}
          onChange={(e) => p.onChange(e.target.value)}
        />
        <button
          className="link-btn show"
          type="button"
          aria-pressed={shown}
          aria-controls={p.id}
          onClick={() => setShown((s) => !s)}
        >
          {shown ? 'Hide' : 'Show'}
          <span className="sr"> password</span>
        </button>
      </div>
      {p.hint ? (
        <p className="hint" id={`${p.id}-hint`}>
          {p.hint}
        </p>
      ) : null}
      <FieldError id={`${p.id}-err`} text={p.error ?? null} />
    </div>
  );
}
