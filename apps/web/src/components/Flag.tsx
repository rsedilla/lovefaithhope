import { SHOW_FLAGS } from '@/lib/site';

// Visible approval placeholder (SKILL.md §1.9, §14.1, §14.3). Nothing tagged is approved.
// Remove a flag only when its line is signed off ("SLP APPROVED <date> <initials>" or the
// clinic's written approval), in the same change that replaces the placeholder.
//
// Staging only (design/emc-style/spec-option-b.md §2 "Flag"): a production build renders nothing here
// (src/lib/site.ts). The tagged item itself must still stay out of production until approved (§14.14).

// Written out (not imported from site.ts) so the bundler folds it and a production build carries no labels.
const LABELS = (
  process.env.NEXT_PUBLIC_LFH_SITE === 'production'
    ? {}
    : {
        clinic: 'NEEDS CLINIC APPROVAL',
        slp: 'NEEDS SLP APPROVAL',
        counsel: 'NEEDS COUNSEL REVIEW',
        owner: 'OWNER + CLINIC QUESTION',
        open: 'OPEN',
        sample: 'SAMPLE LAYOUT',
      }
) as Record<FlagKind, string>;

export type FlagKind = 'clinic' | 'slp' | 'counsel' | 'owner' | 'open' | 'sample';

/** One flag. `note` adds a short reason, as in the spec ("NEEDS CLINIC APPROVAL: clinic-room photo", "OPEN §16.58"). */
export function Flag({ kind, note }: { kind: FlagKind; note?: string }) {
  if (!SHOW_FLAGS) return null;
  return (
    <span className="flag" data-flag={kind}>
      {LABELS[kind]}
      {note ? `${kind === 'open' ? ' ' : ': '}${note}` : null}
    </span>
  );
}

/** Several flags in a row, separated by a space. */
export function Flags({ kinds }: { kinds: readonly FlagKind[] }) {
  if (!SHOW_FLAGS) return null;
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
