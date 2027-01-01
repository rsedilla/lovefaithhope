'use client';

import { useId, useState, type ReactNode } from 'react';
import { ADULT_911, CHILD_SAFE } from '@/content/safety';
import { SERVICES, type ServiceKey } from '@/content/services';
import { Flag } from './Flag';
import { Icon } from './Icon';
import { MessengerLink } from './Messenger';
import { ServiceCard } from './ServiceCard';

// "Who is this for?" picker (PRD FR-02), ported from design/launch-1/mockup.html.
// A guide, not a test: it only filters which service cards show. The eligibility table and
// concern mapping are NEEDS SLP APPROVAL (design notes P6, clinical/booking-rules.md).
// Answers stay in memory only (SKILL.md §9.9).

type AgeBand = '0-2' | '3-5' | '6-12' | '13-17';
type Who = 'child' | 'self' | 'adult';

const AGES: readonly (readonly [AgeBand, string])[] = [
  ['0-2', 'Under 3'],
  ['3-5', '3 to 5'],
  ['6-12', '6 to 12'],
  ['13-17', '13 to 17'],
];
const AGE_TXT: Record<AgeBand, string> = {
  '0-2': 'children under 3',
  '3-5': 'ages 3 to 5',
  '6-12': 'ages 6 to 12',
  '13-17': 'ages 13 to 17',
};
// One patient per session: no group services (SKILL.md §5.30, ADR 0019). The 13 to 17 note
// is new wording, NEEDS CLINIC APPROVAL (shown with a flag in the result).
const AGE_NOTE: Partial<Record<AgeBand, string>> = {
  '13-17': 'For other concerns at this age, please message us.',
};
const ELIG: Record<AgeBand, readonly ServiceKey[]> = {
  '0-2': ['coaching', 'aac'],
  '3-5': ['coaching', 'speech', 'aac'],
  '6-12': ['speech', 'aac'],
  '13-17': ['aac'],
};
const CONCERN: readonly (readonly [string, string, readonly ServiceKey[] | null])[] = [
  ['talk', 'Not talking yet, or fewer words than expected', ['coaching', 'speech']],
  ['clarity', 'Others find their speech hard to understand', ['speech', 'coaching']],
  ['understand', 'Has trouble understanding, answering questions or telling stories', ['speech', 'coaching']],
  // No service is mapped to this concern now (its two were group services), so it shows
  // everything for the age. NEEDS SLP APPROVAL: which service fits this concern.
  ['social', 'Has trouble playing, taking turns or chatting with others', []],
  ['aac', 'Needs another way to communicate, like pictures or a device', ['aac']],
  ['home', 'I want to learn how to help at home', ['coaching']],
  ['unsure', 'Not sure yet', null],
];
const ACONCERN: readonly (readonly [string, string])[] = [
  ['words', 'Finding words or being understood'],
  ['aac', 'Needs another way to communicate'],
  ['unsure', 'Not sure yet'],
];

function Chips({
  name,
  options,
  cls,
  legend,
  step,
  value,
  onChange,
}: {
  name: string;
  options: readonly (readonly [string, string, ...unknown[]])[];
  cls: string;
  legend: string;
  step: number;
  value: string | undefined;
  onChange: (v: string) => void;
}) {
  const base = useId();
  return (
    <fieldset>
      <legend>
        <span className="step" aria-hidden="true">
          {step}
        </span>
        {legend}
      </legend>
      <div className={`picker ${cls}`}>
        {options.map(([v, label], i) => {
          const id = `${base}-${name}-${i}`;
          return (
            <div className="chip" key={v}>
              <input
                type="radio"
                name={`${base}-${name}`}
                id={id}
                value={v}
                checked={value === v}
                onChange={() => onChange(v)}
              />
              <label htmlFor={id}>
                <b>{label}</b>
              </label>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

interface Result {
  readonly list: readonly ServiceKey[] | null;
  readonly msg: ReactNode;
  /** The message names services that may fit: a line under it and one SLP flag for both (SKILL.md §14.1). */
  readonly fit?: boolean;
  /** The AGE_NOTE line, on its own line with its own clinic flag, so each flag's text is clear. */
  readonly ageNote?: string;
  readonly safe?: string;
}

const adultMsg = (
  <>
    Right now, our service for adults is AAC, which starts with a screening. If you&apos;re asking about something
    else, <MessengerLink>message us</MessengerLink> and we&apos;ll tell you if we can help.{' '}
    <Flag kind="slp" />
  </>
);

export function Picker({ head }: { head?: ReactNode }) {
  const [who, setWho] = useState<Who>();
  const [age, setAge] = useState<AgeBand>();
  const [concern, setConcern] = useState<string>();
  const [adultConcern, setAdultConcern] = useState<string>();

  let result: Result = { list: null, msg: `Showing all ${SERVICES.length} services.` };
  if (who === 'child' && !age) {
    result = { list: null, msg: 'Choose an age to see matching services.' };
  } else if (who === 'self' || who === 'adult') {
    result = { list: ['aac'], msg: adultMsg, safe: ADULT_911 };
  } else if (who === 'child' && age) {
    const elig = ELIG[age];
    if (!concern) {
      result = {
        list: elig,
        msg: `${elig.length} ${elig.length === 1 ? 'service' : 'services'} for ${AGE_TXT[age]}.`,
        ageNote: AGE_NOTE[age],
        safe: CHILD_SAFE,
      };
    } else {
      const map = CONCERN.find((c) => c[0] === concern)?.[2] ?? null;
      let list = map ? elig.filter((k) => map.includes(k)) : elig;
      const fallback = list.length === 0;
      if (fallback) list = elig;
      result = {
        list,
        msg: fallback
          ? 'No exact match, so here is everything for this age.'
          : list.length === 1
            ? '1 service may fit.'
            : `${list.length} services may fit.`,
        fit: true,
        ageNote: AGE_NOTE[age],
        safe: CHILD_SAFE,
      };
    }
  }

  function reset() {
    setWho(undefined);
    setAge(undefined);
    setConcern(undefined);
    setAdultConcern(undefined);
  }

  return (
    <>
      <div className="pk-box pk">
        {head}
        <Chips
          name="who"
          options={[
            ['child', 'My child'],
            ['self', 'Myself'],
            ['adult', 'An adult I care for'],
          ]}
          cls=""
          legend="Who is this for?"
          step={1}
          value={who}
          onChange={(v) => {
            setWho(v as Who);
            setAge(undefined);
            setConcern(undefined);
            setAdultConcern(undefined);
          }}
        />
        {who === 'child' ? (
          <Chips
            name="age"
            options={AGES}
            cls="four"
            legend="How old is your child?"
            step={2}
            value={age}
            onChange={(v) => {
              setAge(v as AgeBand);
              setConcern(undefined);
            }}
          />
        ) : null}
        {who === 'child' && age ? (
          <Chips
            name="cc"
            options={CONCERN}
            cls="concern"
            legend="What's the concern?"
            step={3}
            value={concern}
            onChange={setConcern}
          />
        ) : null}
        {who === 'self' || who === 'adult' ? (
          <Chips
            name="ac"
            options={ACONCERN}
            cls="long"
            legend="What's the concern?"
            step={2}
            value={adultConcern}
            onChange={setAdultConcern}
          />
        ) : null}
        <div className="picker-result" aria-live="polite">
          {result.msg}
          {result.fit ? (
            <span className="note">
              The therapist helps you choose after the first visit. <Flag kind="slp" />
            </span>
          ) : null}
          {result.ageNote ? (
            <span className="note">
              {result.ageNote} <Flag kind="clinic" />
            </span>
          ) : null}
          {result.safe ? (
            <span className="pk-safe">
              <Icon name="alert" />
              <span>
                {result.safe} <Flag kind="slp" />
              </span>
            </span>
          ) : null}
          {result.list ? (
            <>
              {' '}
              <button className="link-btn" type="button" onClick={reset}>
                Start again
              </button>
            </>
          ) : null}
        </div>
      </div>
      <div className="services">
        {SERVICES.map((s) => {
          const shown = !result.list || result.list.includes(s.key);
          return <ServiceCard key={s.key} service={s} hidden={!shown} match={!!result.list && shown} />;
        })}
      </div>
    </>
  );
}
