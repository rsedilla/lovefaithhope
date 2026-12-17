'use client';

import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { leaveIfSignedOut } from '../staff/ScheduleParts';

// What the portal's pages read from the API and keep fresh while they are open (design/join-session/spec.md §6):
// the first load, "Try again", and a quiet read that changes nothing on the screen until its answer is in. Kept in
// memory only (SKILL.md §9.9).

/** `at`: the phone's time when this answer came in, also after it is read again (PB-35 or PB-36, PB-34). */
export type Load<T> = { state: 'loading' } | { state: 'error' } | { state: 'missing' } | { state: 'ready'; data: T; at: number };

export type Again<T> = { kind: 'ready'; data: T } | { kind: 'missing' } | { kind: 'unread' };

export interface Live<T> {
  readonly load: Load<T>;
  /** Reads again and shows the result, an error too. `blank`: show the loading state meanwhile. */
  readonly reload: (blank?: boolean) => void;
  /** Puts an answer the page already has on the screen; a read still on its way is then out of date. */
  readonly set: (data: T) => void;
  /** Reads again quietly: a read that fails keeps what shows. `merge` may keep parts of what shows. */
  readonly again: (merge?: (shown: T, fresh: T) => T) => Promise<Again<T>>;
  /** The quiet read on coming back into view; while a tap waits it is put off until `settle`. */
  readonly refresh: () => void;
  /** No tap waits any more: do the quiet read that was put off, if any. */
  readonly settle: () => void;
}

/**
 * `get` reads the data, or is null while it can't be asked for yet; `waiting` holds the sessions whose Join tap has
 * no answer yet. Only the latest read counts: an older answer that comes in later is dropped.
 */
export function useLive<T>(get: (() => Promise<{ data?: T; status: number }>) | null, waiting: RefObject<ReadonlySet<string>>): Live<T> {
  const [load, setLoad] = useState<Load<T>>({ state: 'loading' });
  const [tick, setTick] = useState(0);
  const latest = useRef(0);
  const loading = useRef(true);
  const owed = useRef(false);

  useEffect(() => {
    if (!get) return;
    latest.current += 1;
    const mine = latest.current;
    let on = true;
    loading.current = true;
    const done = (next: Load<T>) => {
      if (!on || latest.current !== mine) return;
      loading.current = false;
      setLoad(next);
    };
    void get()
      .then(({ data, status }) => {
        if (!on || leaveIfSignedOut(status)) return;
        done(data ? { state: 'ready', data, at: Date.now() } : { state: status === 404 || status === 400 ? 'missing' : 'error' });
      })
      .catch(() => done({ state: 'error' }));
    return () => {
      on = false;
    };
  }, [get, tick]);

  const reload = useCallback((blank = false) => {
    if (blank) setLoad({ state: 'loading' });
    setTick((t) => t + 1);
  }, []);

  const set = useCallback((data: T) => {
    latest.current += 1;
    loading.current = false;
    setLoad({ state: 'ready', data, at: Date.now() });
  }, []);

  /** `hold`: drop the answer (and read once more later) when a tap started waiting meanwhile. */
  const read = useCallback(
    async (merge: ((shown: T, fresh: T) => T) | undefined, hold: boolean): Promise<Again<T>> => {
      if (!get || loading.current) return { kind: 'unread' };
      latest.current += 1;
      const mine = latest.current;
      const answer = await get().catch(() => null);
      if (!answer || latest.current !== mine) return { kind: 'unread' };
      if (leaveIfSignedOut(answer.status)) return new Promise(() => undefined); // the page is on its way to sign-in
      if (hold && waiting.current.size > 0) {
        owed.current = true;
        return { kind: 'unread' };
      }
      const { data, status } = answer;
      if (data) {
        setLoad((shown) => ({ state: 'ready', data: merge && shown.state === 'ready' ? merge(shown.data, data) : data, at: Date.now() }));
        return { kind: 'ready', data };
      }
      if (status !== 404) return { kind: 'unread' };
      setLoad({ state: 'missing' });
      return { kind: 'missing' };
    },
    [get, waiting],
  );

  const again = useCallback((merge?: (shown: T, fresh: T) => T) => read(merge, false), [read]);
  const refresh = useCallback(() => {
    if (waiting.current.size > 0) owed.current = true;
    else void read(undefined, true);
  }, [read, waiting]);
  const settle = useCallback(() => {
    if (!owed.current) return;
    owed.current = false;
    refresh();
  }, [refresh]);

  return { load, reload, set, again, refresh, settle };
}
