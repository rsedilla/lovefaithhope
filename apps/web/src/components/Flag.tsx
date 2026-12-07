// Visible approval placeholder (SKILL.md §1.9, §14.1, §14.3). Nothing tagged is approved.
// Remove a flag only when its line is signed off ("SLP APPROVED <date> <initials>" or the
// clinic's written approval), in the same change that replaces the placeholder.

const LABELS = {
  clinic: 'NEEDS CLINIC APPROVAL',
  slp: 'NEEDS SLP APPROVAL',
  counsel: 'NEEDS COUNSEL REVIEW',
} as const;

export type FlagKind = keyof typeof LABELS;

export function Flag({ kind }: { kind: FlagKind }) {
  return <span className="flag">{LABELS[kind]}</span>;
}

/** Several flags in a row, separated by a space. */
export function Flags({ kinds }: { kinds: readonly FlagKind[] }) {
  return (
    <>
      {kinds.map((k, i) => (
        <span key={k}>
          {i > 0 ? ' ' : null}
          <Flag kind={k} />
        </span>
      ))}
    </>
  );
}
