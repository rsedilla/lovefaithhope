# Add a family: what other tools do (2026-12-21)

Public help pages only (`SKILL.md` §13.14). No sign-up, trial, log-in or form. Patterns only: no words, pictures, colours or layouts were copied. Nothing about the clinic was typed into a search.

**How far each source was read:** "page" means the page itself was read. "Search extract" means only the summary a web search returned (the page refused our reader, or wasn't opened), so check it again before relying on it.

| Source | What it does | What we take | Used in |
|---|---|---|---|
| [GOV.UK Design System, email addresses](https://design-system.service.gov.uk/patterns/email-addresses/) (page) | Says why the email is needed. Plays the address back so it can be checked. Warns about likely misspellings of common providers, but lets the person go on. Allows paste. Typing it twice only if research supports it | The "Read it back" box, the "Did you mean" warning that never blocks, one email box only | A and B in the form; C on the check page |
| [drchrono, duplicate patient warnings](https://support.drchrono.com/home/pdfexport/id/668c77d95487e4c1a708a1e2) (search extract) | Warns while a new patient is being added, from the appointment window too. Matches on same full name plus same birth date. Records can't be merged afterwards | Warn before saving, with the same match rule the project already has (`SKILL.md` §3.22) | A, B |
| [Cliniko, merge duplicate patients](https://help.cliniko.com/en/articles/1024106-merge-duplicate-patients) (page) | For online bookings, compares email and mobile number with existing records. Flags near matches on both records | Also compare email and phone, because a second child has a different name and birth date | A, B, C |
| [Jane, merging patients](https://jane.app/guide/merging-patients) (search extract) | Says why it thinks two profiles match, and shows a full comparison before anything happens. Advises keeping the profile that has a log-in | Side-by-side comparison with "Same" and "Different", and special care when the parent has an account | A, B |
| [SimplePractice, adding minor clients](https://support.simplepractice.com/hc/en-us/articles/360020093651-Adding-minor-clients) (search extract; the page refused our reader) | Creates a client from the calendar. The guardian is a separate contact with name, email, phone and relationship. An existing contact can be picked instead of typed again | Contact and client are two groups. Email belongs to the contact, never the child. Existing contacts are reused for a second child | A, B, C |
| [Cliniko, relate patients](https://help.cliniko.com/en/articles/1024123-relate-patients-to-one-another) (search extract) | Links family members from one person's page | "Add another child" and "Add another parent or guardian" on the client page | A |
| [NPC draft circular on consent](https://privacy.gov.ph/wp-content/uploads/2023/05/DRAFT-Circular-Guidelines-on-Consent-For-Public-Consultation.pdf) (search extract, a **draft**) | Describes short notices shown just before details are collected, with a fuller notice behind them | Only the *place*: a spot just before Save. Whether it applies here, and the words, are questions for the clinic's lawyer | A, B, C |

## What we do differently, and why
- **No merge button.** The brief says never merge by itself, and the site has no merge. She picks the right record before anything is saved.
- **No email sent on saving.** The booking confirmation is the family's first email (ADR 0046).
- **Far fewer fields.** Clinic tools often collect address, insurance, history and notes. `SKILL.md` §1.2 and §16.49 rule those out here.
