'use client';

import { useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { firstOf } from '@/lib/children';
import { type FamilyForm, everydayPhone, familyCheckText } from '@/lib/families';
import { changedByParent } from '@/lib/account-details';
import { Flag } from '../Flag';
import { Icon } from '../Icon';
import { FieldError } from '../account/Fields';
import { leaveIfSignedOut } from './ScheduleParts';

// AF-50 to AF-55: a new child for a parent who has an account gets the same check as a direct link (SKILL.md §3.22).
// The office confirms it; the API and the database refuse the save without it. How the clinic checks a caller is open
// (§16.84), so the words name no method.

export const CHECK_BOX = 'af-check';

export function CheckParent({
  contact,
  child,
  relationship,
  ticked,
  error,
  onTick,
}: {
  contact: { id: string; name: string };
  /** Empty until a name is typed. */
  child: string;
  relationship: FamilyForm['relationship'];
  /** Never ticked in advance; the page clears it when the child or the relationship changes. */
  ticked: boolean;
  error: string | null;
  onTick: (on: boolean) => void;
}) {
  const first = firstOf(contact.name);
  const self = relationship === 'self'; // AF-131, AF-132: an adult who is their own contact
  return (
    <>
      <div className="info-box">
        <Icon name="info" />
        <div>
          <b>Check who {first} is first</b>
          <p>Use a number you already have on record, not one given to you now.</p>
          <ShowNumber guardianId={contact.id} name={first} />
          <p>
            <strong>{self ? 'Not sure? Don’t save this yet.' : 'Not sure? Don’t add the child.'}</strong> A mistake shows the {self ? 'client' : 'child'}’s name and sessions to the wrong person.
          </p>
          <p>
            <Flag kind="clinic" note="wording" /> <Flag kind="open" note="§16.84: how the clinic checks" />
          </p>
        </div>
      </div>
      <FieldError id={`${CHECK_BOX}-err`} text={error} />
      <label className="cl-tick" data-wrong={error ? true : undefined}>
        <input
          type="checkbox"
          id={CHECK_BOX}
          checked={ticked}
          onChange={(e) => onTick(e.target.checked)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${CHECK_BOX}-err` : undefined}
        />
        <span>{familyCheckText(contact.name, child, relationship)}</span>
      </label>
      <p>We keep your name, the time, and that you confirmed this.</p>
      <p>
        {first} will see {self ? 'these sessions' : 'the child'} in {first}’s account, and can book. No email is sent. <Flag kind="clinic" note="wording" />
      </p>
    </>
  );
}

/** The number on record, on the press only. The API logs each look (§10.5) and gives no email of an account. */
function ShowNumber({ guardianId, name }: { guardianId: string; name: string }) {
  const [state, setState] = useState<{ phone: string | null; phoneChangedAt: string | null } | 'busy' | 'error' | null>(null);
  const shown = useRef<HTMLParagraphElement>(null);
  const has = typeof state === 'object' && state !== null;
  useEffect(() => {
    if (has) shown.current?.focus();
  }, [has]);

  async function show() {
    if (state === 'busy') return;
    setState('busy');
    try {
      const { data, response } = await api.GET('/api/v1/staff/guardians/{guardianId}/contact', { params: { path: { guardianId } } });
      if (leaveIfSignedOut(response.status)) return;
      setState(data ? { phone: data.phone ?? null, phoneChangedAt: data.phoneChangedAt ?? null } : 'error');
    } catch {
      setState('error');
    }
  }

  if (has) {
    return (
      <p className="cl-phone af-read" tabIndex={-1} ref={shown}>
        {state.phone ? everydayPhone(state.phone) : 'No number on file.'}
        {state.phoneChangedAt ? (
          <>
            {' '}
            <span className="chip-status chip-a ad-chip">
              <Icon name="clock" />
              {changedByParent(state.phoneChangedAt)}
            </span>{' '}
            <Flag kind="open" note="§16.84, §16.90 K3" />
          </>
        ) : null}
      </p>
    );
  }
  return (
    <>
      {state === 'error' ? (
        <p className="err" role="alert">
          <Icon name="alert" />
          <span>The number didn’t load. Try again.</span>
        </p>
      ) : null}
      <button className="btn btn-ghost btn-sm" type="button" onClick={() => void show()} aria-disabled={state === 'busy' || undefined}>
        <Icon name="phone" />
        Show {name}’s number
      </button>
    </>
  );
}
