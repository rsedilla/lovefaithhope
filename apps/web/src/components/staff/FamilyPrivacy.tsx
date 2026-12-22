import { Flag } from '../Flag';
import { Icon } from '../Icon';

// AF-30: the place for the privacy notice on "Add a family" (design/add-family/spec.md §9). What the clinic must tell,
// read out or record is open (SKILL.md §16.89, clinic questions 86 and 87), so this is a marked place only: no tick box,
// no link and no legal words. It is a block of its own, so the final words, or a tick box, go in here without moving the
// page. The placeholder stays off the live site: a production build has no staff page (scripts/gating.mjs), and no
// build with a flag is released (§2.7, ADR 0029).
export function FamilyPrivacy() {
  return (
    <section className="info-box" aria-labelledby="af-privacy-h">
      <Icon name="info" />
      <div>
        <b id="af-privacy-h">Before you save: the privacy notice</b>
        <p>What to tell the family about their details, and how, goes here. The words come from the clinic and its lawyer.</p>
        <p>
          <Flag kind="counsel" /> <Flag kind="open" note="§16.89" />
        </p>
      </div>
    </section>
  );
}
