'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Flag } from './Flag';

// Learning Center list with a topic filter. Only "What is AAC?" has a draft page; the other
// starter titles are shown as "coming soon" without a link (the clinic picks the final ones).

type Topic = 'aac' | 'pc';
const ARTICLES: readonly { topic: Topic; title: string; summary: string; href?: string }[] = [
  {
    topic: 'aac',
    title: 'What is AAC? A short guide for families',
    summary: 'Pictures, signs, apps and devices that help people communicate.',
    href: '/learn/what-is-aac',
  },
  { topic: 'aac', title: 'Will AAC stop my child from talking?', summary: 'A common worry, and what research says.' },
  { topic: 'pc', title: 'Talking during everyday routines', summary: 'Simple ideas for meals, bath time and play.' },
  {
    topic: 'pc',
    title: 'What happens in a Parent Coaching session?',
    summary: 'What you do, what the therapist does, and what you take home.',
  },
];
const LABEL: Record<Topic, string> = { aac: 'AAC', pc: 'Parent Coaching' };

export function LearnList() {
  const [topic, setTopic] = useState<'all' | Topic>('all');
  const shown = ARTICLES.filter((a) => topic === 'all' || a.topic === topic);
  return (
    <>
      <div className="topic-chips" role="group" aria-label="Show articles about">
        {(
          [
            ['all', 'All'],
            ['pc', 'Parent Coaching'],
            ['aac', 'AAC'],
          ] as const
        ).map(([v, label]) => (
          <button key={v} type="button" aria-pressed={topic === v} onClick={() => setTopic(v)}>
            {label}
          </button>
        ))}
      </div>
      <p className="sr" aria-live="polite">
        {topic === 'all' ? '' : `${shown.length} articles shown`}
      </p>
      <div className="articles">
        {shown.map((a) => (
          <article className="art" key={a.title}>
            <span className="topic">{LABEL[a.topic]}</span>
            <h3>{a.href ? <Link href={a.href}>{a.title}</Link> : a.title}</h3>
            <p>{a.summary}</p>
            <span>
              {a.href ? null : <span className="note-muted">Coming soon. </span>}
              <Flag kind="slp" />
            </span>
          </article>
        ))}
      </div>
    </>
  );
}
