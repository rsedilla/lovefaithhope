# Form lists for the website: DRAFT

For: UI/UX & Content Designer (wording and layout), Full-Stack Developer (fields), clinic's licensed SLP (approval) · From: Speech Therapist Advisor (AI) · 2026-12-04
Status: **DRAFT. Everything in this file is `NEEDS SLP APPROVAL`.** Nothing here is approved for the live site.

Background: the clinic owner asked (2026-12-04) for an inquiry form where a family shares the child's concern and leaves a contact number and email, and mentioned "forms to fill in" (`clinical/booking-rules.md` section 0, F5 and F7). This file gives:
- (a) a draft "main concern" pick-list, with the safety lines that go above a form;
- (b) a list of the forms a speech therapy clinic **typically** uses, as a starting point until we have the clinic's own forms (S21).

**Two different forms, never one.**
- **Launch 1 inquiry form:** emailed to the clinic, not stored. Whether it may carry a concern field is for counsel + clinic. Until they decide, it has only: who it is for, contact details (phone and email), and the safety box below. No concern field.
- **Launch 2 Initial Assessment booking form:** stored in the system. Its "main concern" field is still open (SKILL.md §16.31, C15).

Rules followed: SKILL.md §14.8 (red flags), §14.12 (no diagnoses or medical history on booking/request forms), booking-rules section 2.

---

## (a) Draft "main concern" pick-list

A draft for whichever form counsel and the clinic allow it on (the booking form if C15 is approved; the inquiry form only if counsel + clinic allow a concern field there). It is not on the inquiry form for now.

`NEEDS SLP APPROVAL` for every line, the order, and the Filipino wording.

### Safety box: shown above both forms, before any field (needed even while the inquiry form has no concern field)

English (`NEEDS SLP APPROVAL`):
> **If an adult suddenly cannot speak, has slurred speech, a drooping face, or weakness in an arm or leg, call 911 or go to the nearest emergency room now. Do not wait for an appointment.**
>
> If a child is losing words or skills they already had, please contact us or your pediatrician promptly.
>
> If your child or family member chokes or coughs during most meals, please see a doctor promptly.

Filipino draft (`NEEDS SLP APPROVAL`; also needs a native-speaker check that the meaning is the same as the English):
> **Kung ang isang nasa hustong gulang ay biglang hindi makapagsalita, bulol o malabo ang pananalita, nakalaylay ang isang bahagi ng mukha, o nanghihina ang braso o binti, tumawag agad sa 911 o pumunta sa pinakamalapit na emergency room. Huwag nang hintayin ang appointment.**
>
> Kung ang bata ay nawawalan ng mga salita o kakayahang dati na niyang nagagawa, makipag-ugnayan agad sa amin o sa inyong pediatrician.
>
> Kung ang inyong anak o kapamilya ay nabubulunan o umuubo sa halos bawat kain, magpatingin agad sa doktor.

Why these are in a box and not in the pick-list: these situations need a doctor or emergency care first, not a booking. Putting them in the list would suggest that booking is the right next step. [SKILL.md §14.8]

### First question: who is this for? (on both forms)
- My child
- Myself (adult)
- An adult family member I care for

Adult options appear only if the clinic opens services to adults beyond AAC (booking-rules S17, S18). Until then, "Myself" and "An adult family member" lead to the AAC Screening request.

### Child concerns (tick all that apply)

Plain words, describing what the parent notices. No diagnosis names.

| # | Pick-list wording (English) | Notes for the SLP / Designer |
|---|---|---|
| C1 | Not talking yet, or uses fewer words than I expected | Common first concern for ages 0–5 |
| C2 | Hard for others to understand when they talk | Speech sounds; no label used |
| C3 | Has trouble understanding what we say or following simple instructions | Understanding (receptive language), explained in plain words |
| C4 | Has trouble answering questions or telling us what happened | Matches the FB focus areas "answering questions", "narrative" |
| C5 | Speaks in short or mixed-up sentences | Matches "grammar development" |
| C6 | Has trouble understanding or retelling stories | Matches "story comprehension" |
| C7 | Repeats sounds or words, or gets stuck when trying to talk | Described as behaviour, no label |
| C8 | Finds it hard to play, take turns or have a conversation with other children | Matches Socialization / Dyad |
| C9 | Needs another way to communicate, such as pictures, signs or a device | Leads toward AAC; links to the glossary entry for AAC |
| C10 | We speak more than one language at home and have questions about it | Leads to the bilingual FAQ ("keep your home language") |
| C11 | I want to learn how to help my child communicate at home | Matches Parent Coaching and the tagline |
| C12 | A teacher, doctor or therapist suggested a speech check | Neutral referral reason |

### Adult concerns (tick all that apply; shown only for "Myself" / "An adult family member")

The safety box above stays visible. Sudden changes always go to the emergency line, never to this list.

| # | Pick-list wording (English) | Notes |
|---|---|---|
| A1 | Has trouble finding words or putting sentences together | Description only; sudden onset = safety box |
| A2 | Speech is hard for others to understand | |
| A3 | Has trouble understanding what others say, or reading | |
| A4 | Repeats sounds or words, or gets stuck when speaking | |
| A5 | Needs another way to communicate, such as pictures, writing, an app or a device | Leads toward AAC |
| A6 | A doctor or therapist suggested a speech check | |

### Last options (always shown)
- **Other / not sure**: with an optional short text box (suggest max. 300 characters).
- Hint under the text box (`NEEDS SLP APPROVAL`): "A few words are enough. Please don't add medical reports or diagnoses here. The therapist will ask for details after we contact you."

### Notes for the Designer and Developer
- Tick boxes, several allowed. "Not sure" is a normal answer, not an error.
- No item is required except one tick (or "Other / not sure").
- Even a tick on this list says something about a person's health, so treat the answer as **sensitive personal information** under RA 10173 (for the QA & Privacy Reviewer). Status per form: on the Launch 2 booking form the stored field is open (SKILL.md §16.31, C15); on the Launch 1 inquiry form (emailed, not stored) there is no concern field until counsel + clinic decide.
- Order: we suggest the order above. The SLP may reorder.
- Filipino versions of C1–C12 and A1–A6: to be drafted after the SLP approves the English.

---

## (b) Forms a clinic like this typically uses

**International / typical reference, not the clinic's own forms.** This list comes from general professional practice (ASHA guidance on informed consent, telepractice and documentation) and Philippine privacy law. It is a checklist for comparison only. **Please send your current blank forms (S21);** your forms replace this list.

"Health info" = whether the completed form holds health information (sensitive personal information under RA 10173). If yes, it belongs in the portal after sign-in, never in email bodies or public pages.

| # | Form | What it is for | When in the flow | Health info? | Source tag |
|---|---|---|---|---|---|
| 1a | **Inquiry form (Launch 1)** | Who it is for + phone and email, so the clinic can reply. Emailed to the clinic, not stored. No concern field until counsel + clinic decide | Website, before anything else | None while it has no concern field; if a concern field is allowed later, treat it as sensitive | Clinic owner request (2026-12-04); [PH] RA 10173 |
| 1b | **Initial Assessment booking form (Launch 2)** | Contact details + main concern, to book the first visit. Stored. The "main concern" field is open (SKILL.md §16.31, C15) | When booking the first visit, after the account is created | Minimal, but the main concern is health-related: treat as sensitive | booking-rules section 2; [PH] RA 10173 |
| 2 | **Privacy notice and consent to process personal information** | Tells the family what data the clinic keeps, why, for how long, who sees it; records consent to process health information | When the account is created or the booking is made | No (but it covers health data) | [PH] RA 10173; wording for counsel (SKILL.md §16.38) |
| 3 | **Fee and cancellation policy acknowledgement** | Family confirms they read the fee, payment and cancellation rules | At booking, before confirmation | No | [Ops]; values from the clinic only (booking-rules S15, S16, S19) |
| 4 | **Case history / clinical intake (child version)** | Background the therapist needs before the assessment: pregnancy and birth (brief), development, health and hearing, languages at home, school or daycare, earlier reports, current communication, family's goals | After the booking is confirmed, before the first visit | **Yes** | [Ops] typical practice; [Intl] ASHA Practice Portal (assessment and documentation) |
| 5 | **Case history / clinical intake (adult version)** | Same purpose for adults: health background, how communication changed, languages, daily needs, devices already used | After confirmation, before the first visit; only if adults are served beyond AAC (S17, S18) | **Yes** | [Ops] typical practice |
| 6 | **Consent to assessment and therapy** | Parent/guardian (or the adult client) agrees to the assessment and therapy, understands what will happen and may stop at any time | Before the first visit | Little (names the service) | [Intl] ASHA Code of Ethics (informed consent) |
| 7 | **Telepractice consent** | Agreement for online sessions: Zoom, privacy, no recording by the website, connection problems, caregiver present, dyad includes another family | Before the first online session; once per client, again if the wording changes | No | booking-rules section 6; [Intl] ASHA Telepractice; open point SKILL.md §16.26 |
| 8 | **AAC screening request** | Short request so the coordinator can book an AAC Screening | Website, before the AAC Screening | Minimal: how the person communicates now | booking-rules section 5 |
| 9 | **Consent to share or request records** | Lets the therapist talk with or get reports from a school, pediatrician or other therapist | Only when needed, any time | **Yes** (records exchanged) | [PH] RA 10173; [Ops] typical practice |
| 10 | **Photo, video and testimonial consent** | Separate, optional consent before a story, quote, photo or video is used on the website or social media; can be withdrawn | Only when the clinic wants to use one; never a condition of service | **Yes**: it can show that someone is a client | SKILL.md §14.6, §14.12; [PH] RA 10173 |
| 11 | **Session recording consent** | Only if the therapist records a session (e.g. a speech sample) outside the website; says who keeps it and for how long | Before any recording | **Yes** | [Ops]; ask the clinic whether she records at all |
| 12 | **Emergency contact and pick-up authorization** | Who to call and who may collect the child at face-to-face sessions and Play Group; optional short "anything we should know for safety" (e.g. allergies) | Before the first face-to-face session | Possibly (safety notes) | [Ops] typical practice for in-person child services |
| 13 | **Home practice / parent coaching plan** | What the parent will try at home between sessions, and notes on how it went | During Parent Coaching and therapy | **Yes** | [Ops]; fits the tagline "Training Parents, Empowering Families" |
| 14 | **Assessment report and progress / end-of-program summary** | Clinic documents written by the therapist, not filled in by families; shared with the family in the portal | After the assessment; after session 24 (booking-rules S14) | **Yes** | [Ops] typical practice; [PH] RA 11249 (licensed SLP signs clinical reports) — to confirm with the SLP |
| 15 | **Feedback survey** | Optional, anonymous family feedback about the service (not a testimonial) | After the program or at intervals | No, if anonymous | [Ops] |

Not clinical, listed because the clinic owner's flow needs it: a **payment-proof screenshot upload**. The client uploads a screenshot of a GCash or bank transfer in the portal; the clinic approves it on the website before the client's seat is confirmed and the Zoom link is given (ADR 0011; booking-rules F8). It holds personal and financial data; treated as sensitive because it links the payer to the clinic (ADR 0011). Face-to-face visits answered: payment is strictly online, so they also pay by uploaded screenshot; no cash or paying at the clinic (ADR 0012; booking-rules F10). Still open: does it also apply to the AAC Screening (booking-rules S19), and is it uploaded for each program payment (S23)?

Not clinical, listed because the clinic owner asked for it: an **RSLP application by email (what to send)** (careers tab). No web form: a mailto link plus a list of what applicants should send, per SKILL.md §14.16. The list and wording belong to the Designer. Applicants send personal and professional details by email, including a PRC license number that the clinic verifies, and no health information. Title use follows SKILL.md §14.2–14.3.

### Questions for the clinic owner on (b)
- Which of forms 1–15 do you already use? Please send the blank versions (S21).
- Are any of your forms paper-only today, and should they stay that way for now?
- Do you record sessions at all (form 11)?
- Who signs reports (form 14): only you as the licensed SLP, or other team members too?

---

## Sources
- Clinic owner, message to the project owner, 2026-12-04 (summarised): inquiry form, "forms to fill in", adults as clients. See `clinical/booking-rules.md` section 0.
- `SKILL.md` §14.6, §14.8, §14.12, §16.26, §16.31, §16.38.
- **[PH]** Republic Act No. 10173 (Data Privacy Act of 2012): health information is sensitive personal information; consent and minimal collection.
- **[PH]** Republic Act No. 11249 (Speech Language Pathology Act of 2019): title "Speech-Language Pathologist" for PRC-licensed professionals only.
- **[Intl]** American Speech-Language-Hearing Association, *Code of Ethics*. https://www.asha.org/policy/code-of-ethics/ (international reference: informed consent before services).
- **[Intl]** American Speech-Language-Hearing Association, Practice Portal: *Telepractice*. https://www.asha.org/practice-portal/professional-issues/telepractice/ (international reference: telepractice consent).
- **[Ops]** Form list items marked [Ops] are typical clinic practice with no specific clinical source. They are a checklist for the clinic to compare against her own forms.
- Pick-list items (a) have no external source: they are plain-language descriptions of the clinic's FB service focus areas, for the SLP to accept or change.

---

## slp-content-check (run 2026-12-04 on this file)

| # | Check | Result |
|---|---|---|
| 1 | No guarantees, outcomes, invented numbers, testimonials | PASS: none. Testimonials appear only as a consent form (b10) |
| 2 | RA 11249 titles; no invented names, licenses, memberships | PASS: no names or license numbers; "licensed SLP" used only for the clinic's own licensed SLP; RSLP application by email points to SKILL.md §14.2–14.3 and §14.16 |
| 3 | Respectful, family-centred, plain; jargon explained | PASS: pick-list describes what parents notice; no "suffers from", no blame; AAC linked to the glossary (C9); receptive language explained in plain words (C3 note) |
| 3b | English first; Filipino same meaning | ASK SLP: Filipino safety box is a draft; needs SLP and native-speaker check that it matches the English exactly |
| 4 | Milestones / screening not framed as diagnosis | PASS: no milestones; the pick-list is a concern list, not a screening tool; "Not sure" is a valid answer |
| 5 | Red flags | PASS: adult stroke signs → "call 911 or go to the nearest emergency room now"; child regression → "contact us or your pediatrician promptly"; feeding/swallowing → "see a doctor promptly". All three shown above the form, not as bookable items |
| 6 | Bilingual | PASS: C10 invites questions about more than one language and leads to the bilingual FAQ; no advice to drop a language |
| 7 | Services and booking accuracy | PASS: no ages, modes or group sizes stated beyond booking-rules; adult options gated on S17/S18; no fees stated |
| 8 | Privacy in wording | PASS: inquiry form (Launch 1, emailed) and booking form (Launch 2, stored) kept apart; inquiry form = who it is for + contact details + safety box, no concern field until counsel + clinic decide; booking form = contact + main concern (C15 open); no diagnosis labels; free text hint asks for no reports or diagnoses; health-info column marks which forms are sensitive; testimonial consent separate and optional |
| 9 | Approval status | ASK SLP: every line in (a) and (b) is `NEEDS SLP APPROVAL` until signed off as `SLP APPROVED <date> <initials>`; sources listed above |
| – | International vs Philippine | PASS: list (b) labelled "international / typical reference, not the clinic's own forms"; ASHA items tagged [Intl]; PH law tagged [PH] |

---

## Change history
- 2026-12-04: First draft (Speech Therapist Advisor, AI), from the clinic owner's input of 2026-12-04.
- 2026-12-04: Architecture Guardian finding 6. Separated the Launch 1 inquiry form from the Launch 2 Initial Assessment booking form (intro, section (a), form 1 split into 1a/1b); pick-list now a draft for whichever form counsel + clinic allow; inquiry form has no concern field until decided. (Speech Therapist Advisor, AI)
- 2026-12-04: Renamed "RSLP application form" to "RSLP application by email (what to send)": mailto link plus a list of what to send, no web form (SKILL.md §14.16). Checked again: no fee amount in this file; the fee appears only as the pointer to the Brief. (Speech Therapist Advisor, AI)
- 2026-12-04: Form 14 now says "after session 24" (program corrected from 4 to 24 sessions). Added the payment-proof screenshot upload as a non-clinical item: portal upload, personal and financial data, not health data (ADR 0011). "Package" wording in forms 14 and 15 changed to "program". (Speech Therapist Advisor, AI)
- 2026-12-04: Guardian fix: the payment-proof screenshot is no longer called "not health data"; it is personal and financial data, treated as sensitive because it links the payer to the clinic (ADR 0011). (Speech Therapist Advisor, AI)
- 2026-12-04: Payment-proof item now says the client's seat is confirmed, not the appointment (SKILL.md §5.23). (Speech Therapist Advisor, AI)
- 2026-12-04: Payment-proof item: face-to-face visits answered, payment strictly online (ADR 0012; booking-rules F10). Only the AAC Screening (S19) and per-payment upload (S23) stay open. (Speech Therapist Advisor, AI)
