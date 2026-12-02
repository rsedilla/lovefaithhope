# Booking rules per service: DRAFT

For: Database Engineer, Full-Stack Developer, clinic's licensed SLP (approval) · From: Speech Therapist Advisor (AI) · 2026-12-02
Status: **DRAFT. Nothing in this file is approved.** Feeds PRD FR-23 to FR-30 and journeys J5 to J9.

## How to read this file
- **FACT (FB)**: from the clinic's public Facebook page / `00 Project Brief.md`. Still needs the SLP's confirmation that it is current.
- `NEEDS SLP APPROVAL (suggest X: reason)`: unknown. X is my suggested default so the developer can build now and change a setting later.
- The tag after each suggestion shows where it comes from:
  - **[Intl]**: international reference (ASHA). Not a Philippine rule.
  - **[PH]**: Philippine law or regulation.
  - **[Ops]**: an operational suggestion for a small clinic. No clinical source; it is a scheduling choice for the clinic to make.
- **Q-numbers** (e.g. Q12) point to `clinic-questions.md`. **S-numbers** (e.g. S3) point to the new questions at the end of this file.
- No fees, therapist names, outcomes or statistics appear here on purpose.

**For the SLP:** go through the tables row by row. For each cell, write ✔ (accept the suggestion), or the correct value. That's all we need.

---

## 1. Rules table

Split into two tables so it fits on screen. Both have one row per booking type.

### 1A. Who, where and eligibility

| Booking type | Ages | Online allowed | Face-to-face allowed | Who may book | Must be done first | Parent/caregiver must attend |
|---|---|---|---|---|---|---|
| **Initial Assessment** (new clients, see section 2) | 0–15 (all children); adults go to AAC screening | NEEDS SLP APPROVAL (suggest yes: parent interview and some observation can be done online [Intl: ASHA Telepractice]; SLP may ask for face-to-face) | NEEDS SLP APPROVAL (suggest yes) | NEEDS SLP APPROVAL (suggest parent self-book: it is the "Book an Assessment" front door) [Ops] | Nothing. This is the entry point (Q13) | NEEDS SLP APPROVAL (suggest yes, always, for children: parent gives the history) [Ops] |
| **Parent Coaching Program** | 0–5 FACT (FB) | Yes FACT (FB) | Yes FACT (FB) | NEEDS SLP APPROVAL (suggest parent self-book after Initial Assessment) [Ops] | NEEDS SLP APPROVAL (suggest Initial Assessment) (Q13) | Yes. The parent is the person being coached (service design, FB tagline) |
| **Play Group Classes** | 3–5 FACT (FB) | **No** FACT (FB: in person only) | Yes FACT (FB) | NEEDS SLP APPROVAL (suggest parent *requests a seat*, coordinator confirms, see section 4) [Ops] | NEEDS SLP APPROVAL (suggest Initial Assessment, so the therapist can place the child in a suitable group) (Q13) | NEEDS SLP APPROVAL (suggest a caregiver stays on site for the whole class; ages 3–5) [Ops] |
| **Speech Therapy** | 3–12 FACT (FB) | Yes FACT (FB) | Yes FACT (FB) | NEEDS SLP APPROVAL (suggest parent self-book after Initial Assessment) [Ops] | NEEDS SLP APPROVAL (suggest Initial Assessment) (Q13) | Online: NEEDS SLP APPROVAL (suggest required under age 7, see section 6) [Intl: ASHA Telepractice]. Face-to-face: NEEDS SLP APPROVAL (suggest caregiver stays on site) [Ops] |
| **Socialization Skills & Dyad Speech Therapy** | 7–15 FACT (FB) | Yes FACT (FB) | Yes FACT (FB) | NEEDS SLP APPROVAL (suggest **coordinator only**: the therapist must match the two children, see section 3) [Ops] | NEEDS SLP APPROVAL (suggest Initial Assessment, plus therapist marks the child "ready for dyad") (Q13) | Online: NEEDS SLP APPROVAL (suggest adult in the home and reachable, not necessarily in the room, ages 7–15) [Intl: ASHA Telepractice]. Face-to-face: NEEDS SLP APPROVAL (suggest caregiver on site if under 13) [Ops] |
| **AAC Screening** (see section 5) | All ages FACT (FB) | NEEDS SLP APPROVAL (suggest yes) | NEEDS SLP APPROVAL (suggest yes) | NEEDS SLP APPROVAL (suggest family sends a *screening request*; **coordinator books** the appointment, per FR-29) | Screening request form (section 5) | NEEDS SLP APPROVAL (suggest yes for children; for adults, a family member or carer if the person wishes) [Ops] |
| **AAC Intervention** | All ages FACT (FB) | Yes FACT (FB) | Yes FACT (FB) | NEEDS SLP APPROVAL (suggest coordinator books the first session; parent/client self-books after that) [Ops] | **AAC Screening completed** FACT (FB: "screening required") | NEEDS SLP APPROVAL (suggest yes for children; a communication partner is usually part of AAC sessions [Intl: ASHA AAC]) |

### 1B. Time, size and policy

| Booking type | Session length (min) | Group min / max | Clients per appointment | Typical frequency | Booking lead time (earliest / latest) | Cancel / reschedule window |
|---|---|---|---|---|---|---|
| **Initial Assessment** | NEEDS SLP APPROVAL (suggest 60: history + observation) [Ops] (Q12) | n/a (1 / 1) | 1 child (+ parent) | Once per new client | NEEDS SLP APPROVAL (suggest book up to 4 weeks ahead, at least 24 h before) [Ops] (Q15) | NEEDS SLP APPROVAL (suggest self-service up to 24 h before; after that, "Please message the clinic") [Ops] (Q16) |
| **Parent Coaching Program** | NEEDS SLP APPROVAL (suggest 45) [Ops] (Q12) | n/a (1 / 1) | 1 family (1 child + 1–2 caregivers) | To confirm with SLP. Not shown publicly until approved | NEEDS SLP APPROVAL (suggest 4 weeks / 24 h) [Ops] (Q15) | NEEDS SLP APPROVAL (suggest 24 h) [Ops] (Q16) |
| **Play Group Classes** | NEEDS SLP APPROVAL (suggest 60) [Ops] (Q12) | **Min 3** FACT (FB) / Max NEEDS SLP APPROVAL (suggest 6) [Ops] (Q17) | 3 to max children per class | To confirm with SLP (per class or per term, Q8) | NEEDS SLP APPROVAL (suggest seats open when coordinator publishes the class; requests close at the go/no-go cut-off, section 4) [Ops] | NEEDS SLP APPROVAL (suggest parent may cancel their seat up to the cut-off; after that, message the clinic) [Ops] (Q16) |
| **Speech Therapy** | NEEDS SLP APPROVAL (suggest 45 for face-to-face; let SLP set online separately, see S2) [Ops] (Q12) | n/a (1 / 1) | 1 child | To confirm with SLP. Set per child by the therapist, not by the website | NEEDS SLP APPROVAL (suggest 4 weeks / 24 h) [Ops] (Q15) | NEEDS SLP APPROVAL (suggest 24 h) [Ops] (Q16) |
| **Socialization Skills & Dyad Speech Therapy** | NEEDS SLP APPROVAL (suggest 60: two children take turns) [Ops] (Q12) | Dyad: NEEDS SLP APPROVAL (suggest exactly 2). Socialization group: NEEDS SLP APPROVAL (suggest also 2 at launch, see S4) | NEEDS SLP APPROVAL (suggest **2 children, 2 families**) | To confirm with SLP | Coordinator books, so no parent lead time. NEEDS SLP APPROVAL (suggest coordinator books at least 48 h ahead so both families can confirm) [Ops] | NEEDS SLP APPROVAL (suggest one family cancelling does not cancel the slot; therapist decides: run as individual, or reschedule both, see section 3) [Ops] |
| **AAC Screening** | NEEDS SLP APPROVAL (suggest 45) [Ops] (Q12) | n/a (1 / 1) | 1 client (+ family) | Once, before AAC Intervention | Coordinator books. NEEDS SLP APPROVAL (suggest coordinator replies to the request within the clinic's reply time, Q26) [Ops] | NEEDS SLP APPROVAL (suggest 24 h) [Ops] (Q16) |
| **AAC Intervention** | NEEDS SLP APPROVAL (suggest 45) [Ops] (Q12) | n/a (1 / 1) | 1 client (+ communication partner) | To confirm with SLP | NEEDS SLP APPROVAL (suggest 4 weeks / 24 h) [Ops] (Q15) | NEEDS SLP APPROVAL (suggest 24 h) [Ops] (Q16) |

### 1C. Rules that apply to every booking type
| Rule | Value |
|---|---|
| Age check | Age is worked out from the child's date of birth **on the session date**. NEEDS SLP APPROVAL (suggest: outside the age range, parent self-booking is blocked and the page says "Please message us so we can find the right service"; the coordinator can still book it, and the override is logged, per FR-30) [Ops] |
| Mode | Parent picks Online or Face-to-face only where the service allows it (Brief, FR-23). Play Group never shows Online. |
| Confirmation | Instant or coordinator-approved: open question Q14. Suggest: build both; default **pending, coordinator approves** until the clinic decides [Ops]. |
| No-show | Open question Q16. No suggestion; this is a clinic business policy. |
| Fees | Not in this file. Q6–Q10. |
| Room | Face-to-face bookings also need a free room (FR-24, Q19). Play Group needs the room that fits the class (S6). |

---

## 2. The first visit: "Initial Assessment"

**Proposal (all NEEDS SLP APPROVAL):**
1. **One booking type, "Initial Assessment"**, for every new child, whatever service the parent is interested in. The parent picks a "main concern" on the booking form (contact details + main concern only; sensitive history goes in the clinical intake after confirmation).
2. **Length:** suggest 60 min [Ops].
3. **Mode:** suggest online or face-to-face, parent's choice; the SLP may ask for a face-to-face follow-up [Intl: ASHA Telepractice says the clinician decides whether telepractice suits each client].
4. **What it unlocks:** after the visit, the therapist ticks which services the child may self-book (Parent Coaching, Speech Therapy, Play Group seat requests) and whether the child is "ready for dyad". Until then, only Initial Assessment is bookable for that child.
5. **AAC is a separate path:** a family interested in AAC (especially adults) goes **AAC Screening request → AAC Screening → AAC Intervention** instead. NEEDS SLP APPROVAL: does the AAC Screening replace the Initial Assessment for a child, or come after it? (S5)
6. **Existing clients** already in therapy before the website launches: coordinator marks them "assessment done" so they are not forced to book one (S1).
7. Wording on the page (NEEDS SLP APPROVAL): "The first visit is a chance for the therapist to get to know your child and hear your concerns. It is not a test your child can pass or fail. Afterwards, the therapist will talk with you about which service fits best."

**Database impact:** a per-child "eligible services" list (set by therapist/coordinator, with who and when), checked at booking time.

---

## 3. Dyad rules

"Dyad" means two children have a session together with one therapist, so they can practise talking and playing with a peer.

**Simplest option (suggested, NEEDS SLP APPROVAL):**
1. Parents **cannot self-book** a Dyad. A child becomes "ready for dyad" only when the therapist marks it.
2. The **therapist or coordinator picks the pair** (similar age and goals, compatible languages, same mode: both online or both face-to-face).
3. The **coordinator books one appointment with two child participants**, each linked to their own parent. Each family gets its own confirmation.
4. **Privacy:** each family sees only its own child in the portal. The other child's name is not shown in the portal or emails (S3: may the families know each other's first names?). For online dyads, both families join the same Zoom meeting, so the families will see each other; the telepractice consent should mention this.
5. **If one family cancels:** the appointment stays; the therapist chooses to run it as an individual session or reschedule both. The coordinator handles it [Ops].
6. A recurring pair (same two children each week) is the common case. Suggest the coordinator can repeat the booking weekly (S4).

**Database impact:** appointments need a **participants table** (appointment ↔ child ↔ parent, 1 to many), not a single child column. Same table works for Play Group. Capacity per booking type: Dyad = exactly 2 (if S4 confirms).

---

## 4. Play Group rules

| Item | Rule |
|---|---|
| Mode | In person only FACT (FB) |
| Ages | 3–5 FACT (FB) |
| Minimum | 3 children FACT (FB) |
| Maximum | NEEDS SLP APPROVAL (suggest 6: one therapist can keep every child engaged) [Ops] (Q17) |
| Classes | Coordinator creates each class (date, time, room, capacity) (FR-28) |
| Seats | Parent requests a seat; the page shows "seats left". Coordinator confirms (Q14). |
| Go/no-go cut-off | NEEDS SLP APPROVAL (suggest **48 hours before** the class) [Ops]. At the cut-off, if fewer than 3 children are confirmed, the system flags the class to the coordinator; the coordinator decides. |
| If under minimum | NEEDS SLP APPROVAL (suggest: move the class to another date, offer the next class, or let the coordinator run it anyway; parents are emailed straight away) (Q17) |
| What parents see when requesting | NEEDS SLP APPROVAL: "Play Group runs when at least 3 children join. If fewer sign up, we'll message you at least 2 days before to offer another date." |
| Caregiver | NEEDS SLP APPROVAL (suggest a caregiver stays at the clinic during class) [Ops] |
| Waitlist | NEEDS SLP APPROVAL (suggest yes when full; coordinator offers freed seats) [Ops] |

---

## 5. AAC screening

**Rule:** AAC Intervention can only be booked once an AAC Screening is marked **completed** by the therapist. FACT (FB: "screening required").

**Screening request form (minimal, non-diagnostic; NEEDS SLP APPROVAL, see Q18):**

| # | Question | Why we ask |
|---|---|---|
| 1 | Who is the screening for? (my child / myself / a family member I care for) + age group (child, teen, adult) | Routes to the right therapist; adults have a different consent path |
| 2 | Contact name, phone, email, preferred contact | To reply |
| 3 | How does the person mostly communicate now? (tick any: speech, sounds, gestures, pointing, pictures, a device or app, writing, other) | Lets the therapist plan the screening. No diagnosis asked. |
| 4 | Do they already use a communication board, app or device? (yes/no; which, optional) | Therapist can ask them to bring it |
| 5 | Preferred mode: online / face-to-face / either | Scheduling |
| 6 | Languages used at home | Session language and AAC vocabulary planning |
| 7 | Anything else you'd like us to know before we call? (optional, short) | Open space, kept optional |

**Not on the request:** diagnoses, medical history, earlier reports. These go in the clinical intake after the screening is confirmed.

**Safety wording on the AAC request page (must appear above the form; NEEDS SLP APPROVAL):**
> **If an adult suddenly cannot speak, has slurred speech, a drooping face, or weakness in an arm or leg, call 911 or go to the nearest emergency room now. Do not wait for an appointment.**
>
> If a child is losing words or skills they already had, please contact us or your pediatrician promptly.

The regression line also goes on the Initial Assessment booking page.

**Note for the SLP (international reference):** ASHA states there are no cognitive or language "prerequisites" for AAC. So the website should describe the screening as "helping us plan the right support", not as a test someone must pass to qualify. [Intl: ASHA AAC Practice Portal]

---

## 6. Online-session rules

| Rule | Suggestion (all NEEDS SLP APPROVAL) |
|---|---|
| Caregiver present | **Under age 7: a parent or caregiver stays in the room** for the whole session. Ages 7–15: an adult at home and reachable. Adults (AAC): optional, client's choice. [Intl: ASHA Telepractice describes a facilitator/"e-helper" at the client's side, especially for young children] Age 7 is my suggestion, not a standard (S7). |
| Telepractice consent | **Once per client**, recorded with version and date (FR-26); asked again **only when the wording changes** (new version) or when a new service starts online. [Intl: ASHA Telepractice – informed consent for telepractice] Wording: Q23. |
| Consent content (outline, for drafting later) | Sessions use the therapist's own Zoom; waiting room + passcode on; the website does not record sessions; family keeps the link private; what happens if the connection drops; dyad sessions include another family. |
| Quiet space | Quiet room, little background noise, TV off, child seated at a table if possible. |
| Device | Laptop or tablet suggested over a phone (bigger screen for pictures and games); charged or plugged in; camera and microphone working; Zoom installed and tested before the first session. |
| Internet | Stable connection; test before the first session. |
| Who may join | Only the people the family has told the therapist about. |
| Not suitable online | Play Group (in person only, FACT). Any other case is decided by the therapist per child. |

These rules feed the "How to prepare for an online session" page (separate draft in `clinical/content/`).

---

## 7. Open questions for the SLP (new only)

Already asked in `clinic-questions.md` and referenced above, not repeated: **Q8, Q12, Q13, Q14, Q15, Q16, Q17, Q18, Q19, Q23, Q26.**

| # | Row | Question |
|---|---|---|
| S1 | Initial Assessment | Children already in therapy before the website: may the coordinator mark them "assessment done" so they skip it? |
| S2 | Speech Therapy, Parent Coaching, AAC | Is online session length the same as face-to-face? |
| S3 | Dyad | May the two families in a dyad see each other's child's first name? |
| S4 | Dyad / Socialization | Is "Socialization Skills" always a dyad (2 children), or sometimes a bigger group? Are pairs usually fixed weekly? |
| S5 | AAC Screening | For a child, does the AAC Screening replace the Initial Assessment, or come after it? |
| S6 | Play Group | Is there one room big enough for Play Group, or does it need a specific room? |
| S7 | Online rules | Is "caregiver in the room under age 7" right for your practice? |
| S8 | Parent attendance | For face-to-face Speech Therapy and Play Group, should the caregiver stay in the clinic, or may they leave? |
| S9 | Age check | When a child is outside a service's age range (e.g. turns 6 during Parent Coaching), should parents be blocked from self-booking and asked to message you? |
| S10 | Who books | Should AAC Intervention sessions after the first one be self-booked by the family, or always through the coordinator? |

---

## Sources
- Love Faith Hope Speech Therapy e-Clinic, public Facebook page (checked 2026-12-02): services, ages, modes, Play Group min. 3, AAC screening required. Summarised in `00 Project Brief.md`.
- `03 Release Plan (PRD).md`: J5–J9, FR-23 to FR-30. `clinic-questions.md`: Q8–Q26.
- **[PH]** Republic Act No. 11249 (Speech Language Pathology Act of 2019): title "Speech-Language Pathologist" for PRC-licensed professionals only. Applies to how the therapist is named in booking emails and portal.
- **[PH]** Republic Act No. 10173 (Data Privacy Act of 2012): health information is sensitive personal information; basis for keeping the booking form minimal and moving history to the clinical intake.
- **[Intl]** American Speech-Language-Hearing Association, Practice Portal: *Telepractice*. https://www.asha.org/practice-portal/professional-issues/telepractice/ (international reference: facilitator/e-helper, informed consent, clinician decides suitability per client).
- **[Intl]** American Speech-Language-Hearing Association, Practice Portal: *Augmentative and Alternative Communication*. https://www.asha.org/practice-portal/professional-issues/augmentative-and-alternative-communication/ (international reference: no prerequisites for AAC; role of communication partners).
- **[Ops]** suggestions (session lengths, lead times, windows, Play Group max, cut-off) have no clinical source. They are scheduling defaults for the clinic to accept or change.
- PASP practice guidelines: not yet received. Ask the SLP whether PASP guidance affects any row (to be recorded in `clinical/sources.md`).

---

## slp-content-check (run 2026-12-02 on this file)

| # | Check | Result |
|---|---|---|
| 1 | No guarantees, outcomes, statistics, reviews | PASS: none stated; frequency left "to confirm" |
| 2 | RA 11249 titles; no invented names/licenses | PASS: only "therapist" / "the SLP" (the clinic's licensed SLP); no names |
| 3 | Respectful, plain language; jargon explained | PASS: "dyad" and "AAC" explained in sections 3 and 5; Initial Assessment framed as "not a test" |
| 4 | Milestones / screening not framed as diagnosis | PASS: AAC screening described as planning, not pass/fail; no milestones in this file |
| 5 | Red flags | PASS: adult stroke-sign wording ("call 911 or go to the nearest emergency room now") and child regression wording placed on AAC request and Initial Assessment pages |
| 6 | Bilingual | PASS: home languages asked for planning only; no advice to drop a language |
| 7 | Services accuracy | PASS: ages, modes, Play Group in person min. 3, AAC screening required all match the FB facts. Max sizes and lengths flagged |
| 8 | Privacy in forms | PASS: booking and AAC request ask no diagnosis or history; dyad privacy rule added |
| 9 | Approval status | ASK SLP: every rule and the parent-facing wording stays `NEEDS SLP APPROVAL` until signed off as `SLP APPROVED <date> <initials>` |
| – | International vs Philippine | PASS: ASHA items labelled [Intl]; no foreign guidance presented as Philippine rules |
