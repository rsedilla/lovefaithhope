// Visible approval placeholder (SKILL.md §1.9, §14.1, §14.3). Nothing tagged is approved.
// Remove a flag only when its line is signed off ("SLP APPROVED <date> <initials>" or the
// clinic's written approval), in the same change that replaces the placeholder.
//
// Flags show in every build, staging and production alike (ADR 0029 Decision 3, SKILL.md §2.7): a build never
// hides a flag while it still ships the flagged text. Production is not released while a flag remains (§14.14).

const LABELS: Record<FlagKind, string> = {
  clinic: 'NEEDS CLINIC APPROVAL',
  slp: 'NEEDS SLP APPROVAL',
  counsel: 'NEEDS COUNSEL REVIEW',
  owner: 'OWNER + CLINIC QUESTION',
  open: 'OPEN',
  sample: 'SAMPLE LAYOUT',
};

export type FlagKind = 'clinic' | 'slp' | 'counsel' | 'owner' | 'open' | 'sample';

/** One flag. `note` adds a short reason, as in the spec ("NEEDS CLINIC APPROVAL: clinic-room photo", "OPEN §16.58"). */
export function Flag({ kind, note }: { kind: FlagKind; note?: string }) {
  return (
    <span className="flag" data-flag={kind}>
      {LABELS[kind]}
      {note ? `${kind === 'open' ? ' ' : ': '}${note}` : null}
    </span>
  );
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
