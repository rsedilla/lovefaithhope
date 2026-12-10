'use client';

import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Icon } from './Icon';

// Hero carousel (design/emc-style/spec-option-b.md §3.1, notes.md "Hero carousel"), built on the WAI-ARIA APG
// carousel pattern. Only pictures and captions are inside it: the heading, the button, the Messenger link, the
// facts and the therapist card stay fixed outside, so the main action never rotates away.
//
// - Auto-advance is OFF (spec, owner). There is no timer and so no Pause button; if the clinic ever asks for it,
//   it needs the Pause/Play control, the hover/focus/hidden-tab pauses and prefers-reduced-motion first (spec).
// - Controls under the picture: "1 of 4" (hidden from screen readers), Previous (48 px), one dot per slide
//   (44 × 44 px tap area), Next (48 px). Swiping 40 px or more also works; the buttons are always there.
// - The slide area becomes aria-live="polite" only after the visitor uses a control.
// - Hidden slides get aria-hidden and inert once the script runs. The static HTML leaves them reachable, and with
//   scripting off the CSS stacks them as a list of figures (@media (scripting: none)), so all stay reachable.
// - prefers-reduced-motion turns the slide animation off (globals.css).
// - With one slide only, it is a plain picture: no controls and no carousel roles.

export interface Slide {
  readonly id: string;
  readonly art: ReactNode;
  readonly tag: string;
  readonly caption: string;
  readonly flag?: ReactNode;
}

const SWIPE_PX = 40;

function SlideBody({ slide }: { slide: Slide }) {
  return (
    <>
      <div className="sl-img">
        {slide.art}
        <span className="ph-tag">
          <Icon name="image" />
          {slide.tag}
        </span>
      </div>
      <figcaption>
        {slide.caption}
        {slide.flag ? (
          <>
            <br />
            {slide.flag}
          </>
        ) : null}
      </figcaption>
    </>
  );
}

export function HeroCarousel({ slides, label }: { slides: readonly Slide[]; label: string }) {
  const [index, setIndex] = useState(0);
  const [acted, setActed] = useState(false);
  const [ready, setReady] = useState(false);
  const startX = useRef<number | null>(null);
  const n = slides.length;

  // After hydration the hidden slides are taken out of the reading order (see the note above).
  useEffect(() => {
    const t = window.setTimeout(() => setReady(true), 0);
    return () => window.clearTimeout(t);
  }, []);

  if (n === 1) {
    return (
      <figure className="slide single car-view">
        <SlideBody slide={slides[0]!} />
      </figure>
    );
  }

  function go(k: number) {
    setActed(true);
    setIndex(((k % n) + n) % n);
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    startX.current = e.clientX;
  }
  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    if (startX.current === null) return;
    const dx = e.clientX - startX.current;
    startX.current = null;
    if (Math.abs(dx) >= SWIPE_PX) go(index + (dx < 0 ? 1 : -1));
  }

  return (
    <section className="car" aria-roledescription="carousel" aria-label={label}>
      <div
        className="car-view"
        aria-live={acted ? 'polite' : 'off'}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (startX.current = null)}
      >
        <div className={`car-track pos-${index}`}>
          {slides.map((s, i) => {
            const hidden = ready && i !== index;
            return (
              <figure
                key={s.id}
                className="slide"
                role="group"
                aria-roledescription="slide"
                aria-label={`${i + 1} of ${n}`}
                aria-hidden={hidden || undefined}
                inert={hidden || undefined}
              >
                <SlideBody slide={s} />
              </figure>
            );
          })}
        </div>
      </div>
      <div className="car-ctl">
        <span className="car-count" aria-hidden="true">
          {index + 1} of {n}
        </span>
        <button className="car-btn" type="button" aria-label="Previous slide" onClick={() => go(index - 1)}>
          <Icon name="chevl" />
        </button>
        <div className="car-dots">
          {slides.map((s, i) => (
            <button
              key={s.id}
              type="button"
              aria-label={`Slide ${i + 1} of ${n}`}
              aria-current={i === index ? 'true' : undefined}
              onClick={() => go(i)}
            >
              <span />
            </button>
          ))}
        </div>
        <button className="car-btn" type="button" aria-label="Next slide" onClick={() => go(index + 1)}>
          <Icon name="chevr" />
        </button>
      </div>
    </section>
  );
}
