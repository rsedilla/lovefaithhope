// Whether a form on this page holds answers that a reload would lose. The "new version" bar (SwRegister, SKILL.md §9.12)
// waits while it does. Only this yes or no is shared, never an answer (§9.9).

let held = false;
const listeners = new Set<() => void>();

export function holdAnswers(value: boolean): void {
  if (held === value) return;
  held = value;
  for (const l of listeners) l();
}

export function answersHeld(): boolean {
  return held;
}

export function onAnswersHeld(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
