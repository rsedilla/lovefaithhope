'use client';

import { type FormEvent, type ReactNode, useState } from 'react';
import { LINK_ERRORS, linkProblem, looksLikeZoom } from '@/lib/schedule';
import { Icon } from '../Icon';
import { FieldError } from '../account/Fields';

// The field for a Zoom link (design/staff-dashboard screens 50, 50b, 50c, 54, 54c). It always starts empty: a
// saved link is never shown again (SKILL.md §7.8). Paste and password managers work as usual. A link that is
// not https is refused here and again by the API and the database (§7.2); a link that is not on zoom.us gets a
// warning and can still be saved (§16.16). The value lives in this component only until it is sent.

export type SaveResult = { ok: true } | { ok: false; code: string };

export function LinkForm({
  id,
  label,
  hint,
  saveLabel,
  save,
  onCancel,
  children,
  extra,
}: {
  id: string;
  label: string;
  hint: string;
  saveLabel: string;
  save: (url: string) => Promise<SaveResult>;
  onCancel: () => void;
  children?: ReactNode;
  /** A further action next to Save and Cancel, e.g. "Use your usual link again". */
  extra?: ReactNode;
}) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const url = value.trim();
  const warn = url !== '' && linkProblem(url) === null && !looksLikeZoom(url);
  const described = [`${id}-hint`, error ? `${id}-err` : null, warn ? `${id}-warn` : null].filter(Boolean).join(' ');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (url === '') {
      setError('Paste the link from Zoom first.');
      return;
    }
    const problem = linkProblem(url);
    if (problem) {
      setError(LINK_ERRORS[problem]!);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const result = await save(url);
      if (!result.ok && result.code !== 'signed_out') {
        setError(
          LINK_ERRORS[result.code] ??
            (result.code === 'appointment_not_online'
              ? 'Only an online session has a Zoom link.'
              : result.code === 'appointment_closed'
                ? 'This session is over or cancelled, so its link can’t be changed.'
                : 'The link wasn’t saved. Check your signal or Wi-Fi, then try again. Nothing was changed.'),
        );
      }
    } catch {
      setError('The link wasn’t saved. Check your signal or Wi-Fi, then try again. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="dlg-form" onSubmit={(e) => void submit(e)} noValidate>
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <input
          className="input"
          id={id}
          name={id}
          type="url"
          inputMode="url"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          maxLength={500}
          placeholder="https://"
          value={value}
          aria-invalid={error ? true : undefined}
          aria-describedby={described}
          onChange={(e) => {
            setValue(e.target.value);
            if (error) setError(null);
          }}
        />
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
        <FieldError id={`${id}-err`} text={error} />
        {warn ? (
          <p className="warn-line" id={`${id}-warn`} role="status">
            <Icon name="alert" />
            <span>This isn’t a zoom.us link. Check that it’s the right one. You can still save it.</span>
          </p>
        ) : null}
      </div>
      {children}
      <div className="dlg-actions">
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {saveLabel}
        </button>
        {extra}
        <button className="btn btn-ghost" type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
