import { type ParentStory, initialsOf } from '@/content/stories';
import { Flag } from './Flag';

// The parent stories heading and cards (design/emc-style/spec-option-b.md §3.1), shared by the real section and
// the staging-only sample preview.

export const MAX_ON_HOME = 3;


function QuoteMark() {
  return (
    <svg className="q" viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <path
        className="fill-peach-ink"
        d="M4 30V20c0-6 3-10 9-12l1 3c-3 1-5 3-5 7h5v12zm20 0V20c0-6 3-10 9-12l1 3c-3 1-5 3-5 7h5v12z"
      />
    </svg>
  );
}

export function StoryCards({
  stories,
  sample = false,
  max = MAX_ON_HOME,
}: {
  stories: readonly ParentStory[];
  sample?: boolean;
  max?: number;
}) {
  return (
    <ul className="tgrid">
      {stories.slice(0, max).map((s) => (
        <li key={s.id}>
          <figure className="card tcard">
            <QuoteMark />
            <blockquote>
              <p>{s.words}</p>
            </blockquote>
            <figcaption>
              <span className="ini" aria-hidden="true">
                {sample ? '?' : initialsOf(s.name)}
              </span>
              <span>
                <b>{s.name}</b>
                Parent
              </span>
            </figcaption>
          </figure>
        </li>
      ))}
    </ul>
  );
}

export function StoriesHead({ sample = false }: { sample?: boolean }) {
  return (
    <div className="sec-head">
      <p className="eyebrow">Parent stories</p>
      <h2 id="tst-h">
        In parents&apos; <span className="grad">own words</span>
      </h2>
      <p className="flags-row">
        {sample ? <Flag kind="sample" note="real, consented parent stories only" /> : null}
        <Flag kind="clinic" />
        <Flag kind="slp" note="each story (SKILL 14.17)" />
        {sample ? <Flag kind="counsel" note="PRC ethics check and consent form first (SKILL 16.51)" /> : null}
      </p>
    </div>
  );
}

