# Booking rules per service: DRAFT

For: Full-Stack Developer, clinic's licensed SLP (approval) · From: Speech Therapist Advisor (AI) · 2026-12-02, updated 2026-12-04
Status: **DRAFT. Nothing in this file is approved.** Feeds PRD FR-23 to FR-30 and journeys J5 to J9.

## How to read this file
- **FACT (FB)**: from the clinic's public Facebook page / `00 Project Brief.md`. Still needs the SLP's confirmation that it is current.
- **FACT (clinic owner, 2026-12-04)**: said by the clinic owner (the licensed therapist who will own the business), passed on in summary by the project owner on 2026-12-04, partly in Taglish. It is still tagged `NEEDS SLP APPROVAL` because it reached us second-hand and in summary: she signs the row to confirm we understood it correctly.
- `NEEDS SLP APPROVAL (suggest X: reason)`: unknown. X is my suggested default so the developer can build now and change a setting later.
- The tag after each suggestion shows where it comes from:
  - **[Intl]**: international reference (ASHA). Not a Philippine rule.
  - **[PH]**: Philippine law or regulation.
  - **[Ops]**: an operational suggestion for a small clinic. No clinical source; it is a scheduling choice for the clinic to make.
- **Q-numbers** (e.g. Q12) point to `clinic-questions.md`. **S-numbers** (e.g. S3) point to the new questions at the end of this file.
- No fee amounts, fee tables, therapist names, outcomes or statistics appear here on purpose. Fees are recorded only as a pointer to the Brief.

**For the SLP:** go through the tables row by row. For each cell, write ✔ (accept the suggestion), or the correct value. That's all we need. Section 0 lists what we understood from your message of 2026-12-04; please check it first.

---

## 0. Clinic owner input (2026-12-04)

What we understood from the clinic owner's message. Each line: `NEEDS SLP APPROVAL` (confirm we understood it right).

| # | What she said (summary) | Where it lands in this file | Open points |
|---|---|---|---|
| F1 | Target clients are **children and adults**. FACT (clinic owner, 2026-12-04) | Row "Initial Assessment" in 1A; section 2 | Until now only AAC was open to adults (FB). Which other services adults may book, and their first step: S17, S18 |
| F2 | **Sessions are 1 hour each** (60 min). FACT (clinic owner, 2026-12-04). **Every booking type, the Initial Assessment included:** asked "Is 1 hour confirmed [by the clinic owner] for every session type, the Initial Assessment included?", the answer was "yes all 1 hour". FACT (project owner for the clinic owner, 2026-12-10), NEEDS SLP APPROVAL. Online and face-to-face alike (the two modes are read from 'all'; ADR 0032 Decision 1; to be confirmed when she signs these rules) | Table 1B, "Session length"; section 2 item 2 | ~~Does it apply to every booking type, online too, and to the assessment itself: S12, S13~~ Answered 2026-12-10: S12 closed, first half of S13 closed. Still open: is the assessment one of the 24 sessions or before them (S13) |
| F3 | **24 sessions in the program** (corrected; the first summary said 4). The therapist records each session as it happens: session number and date ("she will update the sessions every time and date"). 24 is the **suggested default** program length, kept as a setting value, not a fixed number (SKILL.md §5.11, §5.28). FACT (project owner for the clinic owner, 2026-12-04), NEEDS SLP APPROVAL | Table 1B, "Typical frequency" | Which services, what happens after session 24, who sets each date, missed sessions, payment, time limit: S11, S14, S15, S16, S23, S24 |
| F4 | **Assessment fee:** fee stated by clinic owner, see Brief. FACT (clinic owner, 2026-12-04) | Table 1C, "Fees" | Payment timing answered (F8, S19, S20) |
| F8 | **Payment by upload:** the client uploads a screenshot of a GCash or bank transfer; the clinic approves it on the website; only then is the client's seat confirmed and the Zoom link given. FACT (project owner for the clinic owner, 2026-12-04; SKILL.md §16.55, decided by ADR 0011), NEEDS SLP APPROVAL | Table 1C, "Confirmation" and "Fees"; section 2 item 8 | Face-to-face answered by F10 (online only). AAC Screening still open: S19 |
| F9 | **Dyad, one family unpaid:** asked "In a Dyad, does the session go ahead if one family hasn't paid?", she answered "Yes po". Each seat is confirmed on its own: the session goes ahead for the paid family; the unpaid family's seat gets no Zoom link (what then happens to that seat: F11, proposed, waits for her confirmation). A Dyad is still set up only with 2 children from 2 different families. FACT (clinic owner, 2026-12-04; SKILL.md §5.23, ADR 0012), NEEDS SLP APPROVAL of the wording | Table 1B, Dyad "Cancel / reschedule window"; section 3 items 5 and 7 | Play Group classes are not covered by her answer and stay open (SKILL.md §16.61) |
| F10 | **Payment is strictly online:** asked whether staff may confirm a booking paid in cash at the clinic without a screenshot, she answered "Strictly online ang payment" (payment is strictly online). GCash or bank transfer with an uploaded screenshot only; no cash, no paying at the clinic, also for face-to-face visits; no staff override for payment. FACT (clinic owner, 2026-12-04; SKILL.md §5.23, ADR 0012), NEEDS SLP APPROVAL of the wording | Table 1C, "Confirmation" and "Fees"; section 2 item 8; S19 | Answers the face-to-face part of S19. AAC Screening part still open (S19) |
| F11 | **Unpaid booking hold:** "kapag di sila dumating sa sched nila automatic cancelled" (if they don't arrive by their schedule, it is automatically cancelled). Her words are FACT (clinic owner, 2026-12-04); what they mean is **not settled**. **Proposed reading (Chief AI), waits for her confirmation (SKILL.md §16.58, Q41):** an unpaid seat keeps its slot until the appointment's start time; if it is still pending then (unpaid, or proof not yet approved; approving a proof confirms the seat in the same step, SKILL.md §5.25, §16.63; decided by the project owner, 2026-12-04, ADR 0012 Decision 4), it is cancelled automatically. **Until she confirms, nothing is cancelled automatically; staff cancel by hand.** NEEDS SLP APPROVAL | Table 1B Dyad row; table 1C "Confirmation"; section 2 item 8; section 3 item 7 | Q41 asks her plainly whether she meant unpaid bookings or families who don't show up. A paid family that does not attend: no decision, stays Q16 / SKILL.md §16.22; whether it uses one of the 24 sessions: S16 |
| F5 | Flow: a family emails her → she sends them the website → the parent books and creates an account → assessment (with fee) → the therapist then gives the Zoom link → 1-hour sessions, 24 in total (corrected, F3) → records and sessions kept per child → forms to fill in → the therapist needs a calendar. FACT (clinic owner, 2026-12-04, as described by the project owner) | Section 2 (first visit); forms in `clinical/form-lists-draft.md` | Her blank forms: S21 |
| F6 | Clients come from **Masbate, Mindoro, Batangas, Catanduanes and Laguna**, so many are online, outside Manila. FACT (clinic owner, 2026-12-04) | Table 1A "Online allowed"; section 6 | Can a family outside Manila do the whole path online (except Play Group): S22 |
| F7 | The website needs an **inquiry form** where a family shares the child's concern and leaves a contact number and email. FACT (clinic owner, 2026-12-04) | Launch 1 **inquiry form** (emailed to the clinic, not stored). This is a separate form from the Launch 2 **Initial Assessment booking form** in section 2. Pick-list draft in `clinical/form-lists-draft.md` (a), for whichever form counsel and the clinic allow it on | Inquiry form: whether it carries a concern field is for counsel + clinic. Until decided, it has only who it is for, contact details and the warning (Chief AI instruction 2026-12-04). Booking form's stored "main concern" field: SKILL.md §16.31 (C15) |

Not booking rules, noted for the Chief AI and the Designer (no clinical value set here): vision and mission; her personal story about choosing Parent Coaching; articles on Parent Coaching and on AAC; parent testimonials (only real and consented, SKILL.md §14.6); a tab where RSLPs can apply to join (RA 11249 title rule, SKILL.md §14.2–14.3).

---

## 1. Rules table

Split into two tables so it fits on screen. Both have one row per booking type.

### 1A. Who, where and eligibility

| Booking type | Ages | Online allowed | Face-to-face allowed | Who may book | Must be done first | Parent/caregiver must attend |
|---|---|---|---|---|---|---|
| **Initial Assessment** (new clients, see section 2) | 0–15 (all children). **Adults:** target clients include adults, FACT (clinic owner, 2026-12-04). Route for adults NEEDS SLP APPROVAL (until answered: adults go to AAC Screening as before) (S17, S18) | NEEDS SLP APPROVAL (suggest yes: parent interview and some observation can be done online [Intl: ASHA Telepractice]; SLP may ask for face-to-face). Many clients are outside Manila, FACT (clinic owner, 2026-12-04) (S22) | NEEDS SLP APPROVAL (suggest yes) | NEEDS SLP APPROVAL (suggest parent self-book: it is the "Book an Assessment" front door; matches the clinic owner's flow "parent books and creates an account") [Ops] | Nothing. This is the entry point (Q13) | NEEDS SLP APPROVAL (suggest yes, always, for children: parent gives the history) [Ops] |
| **Parent Coaching Program** | 0–5 FACT (FB) | Yes FACT (FB) | Yes FACT (FB) | NEEDS SLP APPROVAL (suggest parent self-book after Initial Assessment) [Ops] | NEEDS SLP APPROVAL (suggest Initial Assessment) (Q13) | Yes. The parent is the person being coached (service design, FB tagline) |
| **Play Group Classes** | 3–5 FACT (FB) | **No** FACT (FB: in person only) | Yes FACT (FB) | NEEDS SLP APPROVAL (suggest parent *requests a seat*, coordinator confirms, see section 4) [Ops] | NEEDS SLP APPROVAL (suggest Initial Assessment, so the therapist can place the child in a suitable group) (Q13) | NEEDS SLP APPROVAL (suggest a caregiver stays on site for the whole class; ages 3–5) [Ops] |
| **Speech Therapy** | 3–12 FACT (FB) | Yes FACT (FB) | Yes FACT (FB) | NEEDS SLP APPROVAL (suggest parent self-book after Initial Assessment) [Ops] | NEEDS SLP APPROVAL (suggest Initial Assessment) (Q13) | Online: NEEDS SLP APPROVAL (suggest required under age 7, see section 6) [Intl: ASHA Telepractice]. Face-to-face: NEEDS SLP APPROVAL (suggest caregiver stays on site) [Ops] |
| **Socialization Skills & Dyad Speech Therapy** | 7–15 FACT (FB) | Yes FACT (FB) | Yes FACT (FB) | NEEDS SLP APPROVAL (suggest **coordinator only**: the therapist must match the two children, see section 3) [Ops] | NEEDS SLP APPROVAL (suggest Initial Assessment, plus therapist marks the child "ready for dyad") (Q13) | Online: NEEDS SLP APPROVAL (suggest adult in the home and reachable, not necessarily in the room, ages 7–15) [Intl: ASHA Telepractice]. Face-to-face: NEEDS SLP APPROVAL (suggest caregiver on site if under 13) [Ops] |
| **AAC Screening** (see section 5) | All ages FACT (FB) | NEEDS SLP APPROVAL (suggest yes) | NEEDS SLP APPROVAL (suggest yes) | NEEDS SLP APPROVAL (suggest family sends a *screening request*; **coordinator books** the appointment, per FR-29) | Screening request form (section 5) | NEEDS SLP APPROVAL (suggest yes for children; for adults, a family member or carer if the person wishes) [Ops] |
| **AAC Intervention** | All ages FACT (FB) | Yes FACT (FB) | Yes FACT (FB) | NEEDS SLP APPROVAL (suggest coordinator books the first session; parent/client self-books after that) [Ops] | **AAC Screening completed** FACT (FB: "screening required") | NEEDS SLP APPROVAL (suggest yes for children; a communication partner is usually part of AAC sessions [Intl: ASHA AAC]) |

### 1B. Time, size and policy

"60" below comes from the clinic owner's "sessions are 1 hour each" (F2), confirmed for every booking type, the Initial Assessment included, on 2026-12-10: "yes all 1 hour" (project owner for the clinic owner). Each length below is the same online and face-to-face (the two modes are read from 'all'; ADR 0032 Decision 1; to be confirmed when she signs these rules). ~~She said it about sessions in general, so every row stays `NEEDS SLP APPROVAL` until S12 and S13 confirm which types it covers.~~ Withdrawn 2026-12-10: S12 is answered. Each length cell keeps `NEEDS SLP APPROVAL` in the same way as the 24 sessions (F3): the answer reached us second-hand, so she signs the row to confirm we recorded it correctly. It is no longer an open question. My earlier 45-minute suggestions are withdrawn ~~, pending S12~~. A length written in the Play Group and Dyad rows does not mean they are offered: neither is offered in Launch 1 or 2 (SKILL.md §5.30).

| Booking type | Session length (min) | Group min / max | Clients per appointment | Typical frequency | Booking lead time (earliest / latest) | Cancel / reschedule window |
|---|---|---|---|---|---|---|
| **Initial Assessment** | **60** FACT (project owner for the clinic owner, 2026-12-10: "yes all 1 hour", the Initial Assessment included), NEEDS SLP APPROVAL (Q12). ~~suggest 60 [Ops]; does "1 hour" also cover the assessment~~ answered. Still open: is it one of the 24 sessions or before them? (S13) | n/a (1 / 1) | 1 child (+ parent); adult route S18 | Once per new client | NEEDS SLP APPROVAL (suggest book up to 4 weeks ahead, at least 24 h before) [Ops] (Q15) | NEEDS SLP APPROVAL (suggest self-service up to 24 h before; after that, "Please message the clinic") [Ops] (Q16) |
| **Parent Coaching Program** | **60** FACT (clinic owner, 2026-12-04: "1 hour each"; every type confirmed by the project owner for the clinic owner, 2026-12-10: "yes all 1 hour"), NEEDS SLP APPROVAL. ~~NEEDS SLP APPROVAL that it applies here and online too (S12)~~ answered (the two modes are read from 'all'; ADR 0032 Decision 1; to be confirmed when she signs these rules). ~~suggest 45~~ withdrawn | n/a (1 / 1) | 1 family (1 child + 1–2 caregivers) | "24 sessions" FACT (project owner for the clinic owner, 2026-12-04), NEEDS SLP APPROVAL: does it apply to this service (S11), what after session 24 (S14), who sets each date (S15), time limit (S24). Not shown publicly until approved | NEEDS SLP APPROVAL (suggest 4 weeks / 24 h) [Ops] (Q15) | NEEDS SLP APPROVAL (suggest 24 h) [Ops] (Q16); missed session inside the 24-session program: S16 |
| **Play Group Classes** | **60** FACT (project owner for the clinic owner, 2026-12-10: "yes all 1 hour"), NEEDS SLP APPROVAL (Q12). ~~suggest 60 [Ops], matches the clinic owner's "1 hour", S12~~ answered | **Min 3** FACT (FB) / Max NEEDS SLP APPROVAL (suggest 6) [Ops] (Q17) | 3 to max children per class | To confirm with SLP (per class or per term, Q8; is it part of the 24-session program? S11) | NEEDS SLP APPROVAL (suggest seats open when coordinator publishes the class; requests close at the go/no-go cut-off, section 4) [Ops] | NEEDS SLP APPROVAL (suggest parent may cancel their seat up to the cut-off; after that, message the clinic) [Ops] (Q16) |
| **Speech Therapy** | **60** FACT (clinic owner, 2026-12-04: "1 hour each"; every type confirmed by the project owner for the clinic owner, 2026-12-10: "yes all 1 hour"), NEEDS SLP APPROVAL. ~~NEEDS SLP APPROVAL that it applies here, online and face-to-face alike (S12, closes S2)~~ answered (the two modes are read from 'all'; ADR 0032 Decision 1; to be confirmed when she signs these rules). ~~suggest 45~~ withdrawn | n/a (1 / 1) | 1 child | "24 sessions" FACT (project owner for the clinic owner, 2026-12-04), NEEDS SLP APPROVAL (S11, S14, S15, S24). Otherwise set per child by the therapist, not by the website | NEEDS SLP APPROVAL (suggest 4 weeks / 24 h) [Ops] (Q15) | NEEDS SLP APPROVAL (suggest 24 h) [Ops] (Q16); missed session inside the 24-session program: S16 |
| **Socialization Skills & Dyad Speech Therapy** | **60** FACT (project owner for the clinic owner, 2026-12-10: "yes all 1 hour"), NEEDS SLP APPROVAL (Q12). ~~suggest 60 [Ops]: two children take turns; matches the clinic owner's "1 hour", S12~~ answered | Dyad: NEEDS SLP APPROVAL (suggest exactly 2). Socialization group: NEEDS SLP APPROVAL (suggest also 2 at launch, see S4) | NEEDS SLP APPROVAL (suggest **2 children, 2 families**) | To confirm with SLP (is it part of the 24-session program? S11) | Coordinator books, so no parent lead time. NEEDS SLP APPROVAL (suggest coordinator books at least 48 h ahead so each family has time to pay and confirm its seat) [Ops] | Unpaid family: the session goes ahead for the paid family, FACT (clinic owner, 2026-12-04, F9). The unpaid seat gets no Zoom link; auto-cancel at the start time is proposed, waits for her confirmation (§16.58, Q41); until then staff cancel by hand (F11). One family cancelling: NEEDS SLP APPROVAL (suggest it does not cancel the slot; therapist decides: run as individual, or reschedule both, see section 3) [Ops] |
| **AAC Screening** | **60** FACT (project owner for the clinic owner, 2026-12-10: "yes all 1 hour"), NEEDS SLP APPROVAL (Q12). ~~suggest 60 [Ops], matches the clinic owner's "1 hour" (S12)~~ answered. ~~suggest 45~~ withdrawn | n/a (1 / 1) | 1 client (+ family) | Once, before AAC Intervention | Coordinator books. NEEDS SLP APPROVAL (suggest coordinator replies to the request within the clinic's reply time, Q26) [Ops] | NEEDS SLP APPROVAL (suggest 24 h) [Ops] (Q16) |
| **AAC Intervention** | **60** FACT (clinic owner, 2026-12-04: "1 hour each"; every type confirmed by the project owner for the clinic owner, 2026-12-10: "yes all 1 hour"), NEEDS SLP APPROVAL. ~~NEEDS SLP APPROVAL that it applies here (S12)~~ answered. ~~suggest 45~~ withdrawn | n/a (1 / 1) | 1 client (+ communication partner) | "24 sessions" FACT (project owner for the clinic owner, 2026-12-04), NEEDS SLP APPROVAL (S11, S14, S15, S24) | NEEDS SLP APPROVAL (suggest 4 weeks / 24 h) [Ops] (Q15) | NEEDS SLP APPROVAL (suggest 24 h) [Ops] (Q16); missed session inside the 24-session program: S16 |

### 1C. Rules that apply to every booking type
| Rule | Value |
|---|---|
| Age check | Age is worked out from the child's date of birth **on the session date**. NEEDS SLP APPROVAL (suggest: outside the age range, parent self-booking is blocked and the page says "Please message us so we can find the right service"; the coordinator can still book it, and the override is logged, per FR-30) [Ops]. Adults outside AAC: S17, S18 |
| Mode | Parent picks Online or Face-to-face only where the service allows it (Brief, FR-23). Play Group never shows Online. |
| Confirmation | Instant or coordinator-approved: open question Q14. Suggest: build both; default **pending, coordinator approves** until the clinic decides [Ops]. Payment first: the client's seat is confirmed only after the clinic approves the uploaded GCash or bank-transfer screenshot (F8; FACT, project owner for the clinic owner, 2026-12-04; SKILL.md §16.55, ADR 0011), NEEDS SLP APPROVAL. Payment is strictly online, also for face-to-face visits: no cash, no paying at the clinic, no staff override for payment (F10; FACT, clinic owner, 2026-12-04; SKILL.md §5.23, ADR 0012). Approving a proof confirms that seat in the same step (SKILL.md §5.25, §16.63; decided by the project owner, 2026-12-04, ADR 0012 Decision 4). A seat still pending at the start time (unpaid or not yet approved) being cancelled automatically is proposed, waits for her confirmation (§16.58, Q41); until then staff cancel by hand (F11). Each seat is confirmed on its own, so in a Dyad the paid family's seat goes ahead (F9). Whether payment first also covers the AAC Screening: S19 |
| No-show | Open question Q16 / SKILL.md §16.22, including what happens when a paid family does not attend. No suggestion; this is a clinic business policy. Q41 asks whether her "automatic cancelled" was about this case (F11). Whether a no-show uses one of the 24 sessions: S16 |
| Fees | Amounts are not in this file. **Assessment fee:** fee stated by clinic owner, see Brief. FACT (clinic owner, 2026-12-04), NEEDS SLP APPROVAL. Public pages show no fee amounts. The clinic's fee list is sent in the request confirmation email, and a signed-in parent's payment screen may show the amount due for their own seat (SKILL.md §14.5, ADR 0013). No amount is sent or shown until the clinic owner approves the amounts (SKILL.md §16.64). Payment: strictly online (GCash or bank transfer), screenshot upload, clinic approves, then confirmation and Zoom link (F8, F10). No cash or payment at the clinic. Session and program fees: Q6–Q10; how the program is paid: S23 |
| Room | Face-to-face bookings also need a free room (FR-24, Q19). Play Group needs the room that fits the class (S6). |

---

## 2. The first visit: "Initial Assessment"

**Proposal (all NEEDS SLP APPROVAL):**
1. **One booking type, "Initial Assessment"**, for every new child, whatever service the parent is interested in. The parent picks a "main concern" on the Launch 2 booking form (contact details + main concern only; sensitive history goes in the clinical intake after confirmation). This stored field is still open (SKILL.md §16.31, C15). This booking form is **not** the clinic owner's Launch 1 inquiry form (F7), which is emailed and not stored. Draft pick-list: `clinical/form-lists-draft.md` (a), for whichever form counsel and the clinic allow it on.
2. **Length:** 60 min. FACT (project owner for the clinic owner, 2026-12-10: "yes all 1 hour", the Initial Assessment included; F2). ~~suggest 60 min [Ops]; the clinic owner's "1 hour each" may or may not cover the assessment (S13).~~ Answered. Still open: whether the assessment is one of the 24 sessions or before them (S13).
3. **Mode:** suggest online or face-to-face, parent's choice; the SLP may ask for a face-to-face follow-up [Intl: ASHA Telepractice says the clinician decides whether telepractice suits each client]. Many families live outside Manila (F6, S22).
4. **What it unlocks:** after the visit, the therapist ticks which services the child may self-book (Parent Coaching, Speech Therapy, Play Group seat requests) and whether the child is "ready for dyad". Until then, only Initial Assessment is bookable for that child.
5. **AAC is a separate path:** a family interested in AAC (especially adults) goes **AAC Screening request → AAC Screening → AAC Intervention** instead. NEEDS SLP APPROVAL: does the AAC Screening replace the Initial Assessment for a child, or come after it? (S5)
6. **Existing clients** already in therapy before the website launches: coordinator marks them "assessment done" so they are not forced to book one (S1).
7. Wording on the page (NEEDS SLP APPROVAL): "The first visit is a chance for the therapist to get to know your child and hear your concerns. It is not a test your child can pass or fail. Afterwards, the therapist will talk with you about which service fits best."
8. **Clinic owner's flow (F5), FACT (clinic owner, 2026-12-04), NEEDS SLP APPROVAL:** book + create account → assessment, with the assessment fee (pointer: see Brief) → the therapist gives the Zoom link → 1-hour sessions, 24 in total (corrected from 4, F3). **Payment (answered, F8):** the client uploads a GCash or bank-transfer screenshot, the clinic approves it on the website, and only then is the client's seat confirmed and the Zoom link given (project owner for the clinic owner, 2026-12-04; SKILL.md §16.55, ADR 0011). Payment is strictly online, face-to-face visits included; no cash or paying at the clinic (F10, clinic owner, 2026-12-04). Auto-cancel of a seat still unpaid or unapproved at the start time is proposed, waits for her confirmation (§16.58, Q41); until then staff cancel by hand (F11). Still asked, not guessed: whether payment first also covers the AAC Screening (S19), and how the 24 sessions work (S11, S13–S16, S23, S24).
9. **Adults (F1):** NEEDS SLP APPROVAL. Until S17 and S18 are answered, the website keeps the earlier rule: adults start with an AAC Screening request. If adults may book other services, the booking form needs a "Who is this for: my child / myself / an adult family member I care for" choice, and the adult red-flag line (section 5) must sit above it.

**Database impact:** a per-child "eligible services" list (set by therapist/coordinator, with who and when), checked at booking time. Adults outside AAC, the 24-session program with per-session number and date, and payment before the link are not in the current data model; that is for the Chief AI once S11–S18 and S23–S24 are answered (payment before the link is settled by ADR 0011).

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
7. **If one family has not paid:** each family's seat is confirmed on its own. The session goes ahead for the paid family. The unpaid family's seat gets no Zoom link. FACT (clinic owner, 2026-12-04: "Yes po", F9; SKILL.md §5.23, ADR 0012), NEEDS SLP APPROVAL of the wording. Cancelling that seat automatically at the start time is proposed, waits for her confirmation (§16.58, Q41); until then staff cancel by hand (F11). A Dyad is still set up only with 2 children from 2 different families.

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

The regression line also goes on the Initial Assessment booking page. Since the clinic owner now serves adults (F1), the adult line also goes on the inquiry form and on any booking form an adult can use (full set in `clinical/form-lists-draft.md` (a)).

**Note for the SLP (international reference):** ASHA states there are no cognitive or language "prerequisites" for AAC. So the website should describe the screening as "helping us plan the right support", not as a test someone must pass to qualify. [Intl: ASHA AAC Practice Portal]

---

## 6. Online-session rules

| Rule | Suggestion (all NEEDS SLP APPROVAL) |
|---|---|
| Who is online | Many clients live in Masbate, Mindoro, Batangas, Catanduanes and Laguna, FACT (clinic owner, 2026-12-04). So online is likely the main mode for them (S22). |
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
| S2 | Speech Therapy, Parent Coaching, AAC | **Answered** with S12 (project owner for the clinic owner, 2026-12-10: "yes all 1 hour"): 60 minutes, online and face-to-face alike (the two modes are read from 'all'; ADR 0032 Decision 1; to be confirmed when she signs these rules). ~~Is online session length the same as face-to-face? (Answering S12 also answers this.)~~ |
| S3 | Dyad | May the two families in a dyad see each other's child's first name? |
| S4 | Dyad / Socialization | Is "Socialization Skills" always a dyad (2 children), or sometimes a bigger group? Are pairs usually fixed weekly? |
| S5 | AAC Screening | For a child, does the AAC Screening replace the Initial Assessment, or come after it? |
| S6 | Play Group | Is there one room big enough for Play Group, or does it need a specific room? |
| S7 | Online rules | Is "caregiver in the room under age 7" right for your practice? |
| S8 | Parent attendance | For face-to-face Speech Therapy and Play Group, should the caregiver stay in the clinic, or may they leave? |
| S9 | Age check | When a child is outside a service's age range (e.g. turns 6 during Parent Coaching), should parents be blocked from self-booking and asked to message you? |
| S10 | Who books | Should AAC Intervention sessions after the first one be self-booked by the family, or always through the coordinator? |

### New questions from the clinic owner's input (2026-12-04)

Answer with a tick, a word, or a number. Grouped so they can be answered in one pass.

**The 24 sessions** (corrected from 4 on 2026-12-04, F3)

| # | Row | Question |
|---|---|---|
| S11 | All therapy rows | "24 sessions": which services are a 24-session program? Tick: Parent Coaching ☐ Speech Therapy ☐ Socialization/Dyad ☐ AAC Intervention ☐ Play Group ☐ |
| S12 | Session length | **Answered** (project owner for the clinic owner, 2026-12-10: asked whether 1 hour is confirmed for every session type, the Initial Assessment included, the answer was "yes all 1 hour"): every booking type is 60 minutes, online and face-to-face alike (the two modes are read from 'all'; ADR 0032 Decision 1; to be confirmed when she signs these rules). Recorded in F2 and table 1B; she signs those rows to confirm. This also answers S2. ~~Does "1 hour each" apply to every booking type, online and face-to-face alike? If any type is different (e.g. Play Group, Dyad, AAC Screening), write its length. This replaces my earlier 45-minute suggestions and answers S2.~~ |
| S13 | Initial Assessment | **Partly answered** (project owner for the clinic owner, 2026-12-10: "yes all 1 hour"): the assessment lasts 1 hour. ~~Does the assessment itself last 1 hour, and~~ **Still open:** is the assessment **one of** the 24 sessions or **before** them? |
| S14 | After session 24 | What happens after session 24? Tick any: progress talk with the parent ☐ re-assessment ☐ a new program of 24 ☐ continue one session at a time ☐ the therapist decides per child ☐ |
| S15 | Who sets each date | You said you will record each session's number and date as you go. Do **you** set each next session date and time, or may the family pick the next time from your calendar? Or both? |
| S16 | Missed sessions | If the family cancels or misses a session, is it moved to a new date (still counted as one of the 24), or counted as used? Does it matter how late they cancel? |
| S23 | Paying for the program | Is the 24-session program paid per session, monthly, or all at once? Is a screenshot uploaded for each payment, the same way as for the assessment? (No amounts needed here.) |
| S24 | Pace and time limit | How often are sessions usually (e.g. once or twice a week)? Is there a time limit to finish the 24 sessions? |

**Adults**

| # | Row | Question |
|---|---|---|
| S17 | Adults | Besides AAC, which services may adults book? (e.g. speech or language therapy for adults, stuttering, voice, or AAC only.) Should the website list an adult service separately? |
| S18 | Adults, first step | Does an adult start with the Initial Assessment or the AAC Screening? From what age does someone book as an adult (Socialization ends at 15: who books for ages 16–17)? |

**Fee, link and flow**

| # | Row | Question |
|---|---|---|
| S19 | Assessment fee | **Partly answered** (project owner for the clinic owner, 2026-12-04; SKILL.md §16.55, decided by ADR 0011): paid before confirmation, by uploading a GCash or bank-transfer screenshot that the clinic approves on the website. **Face-to-face answered** (clinic owner, 2026-12-04, F10: "Strictly online ang payment"): face-to-face visits also pay online with an uploaded screenshot; no cash and no paying at the clinic. **Still open:** does payment before confirmation also apply to the AAC Screening? |
| S20 | Zoom link | **Answered** (project owner for the clinic owner, 2026-12-04; SKILL.md §16.55, decided by ADR 0011): the Zoom link is given only after the clinic approves the payment screenshot and the client's seat is confirmed. |
| S21 | Forms | Please send blank copies of the forms you use now (intake / case history, consents, others). We compare them with the typical list in `clinical/form-lists-draft.md` (b) and use yours. |
| S22 | Online path | Can a family outside Manila do the whole path online (assessment and sessions), except Play Group? Or do some clients need at least one face-to-face visit? |

---

## Sources
- Love Faith Hope Speech Therapy e-Clinic, public Facebook page (checked 2026-12-02): services, ages, modes, Play Group min. 3, AAC screening required. Summarised in `00 Project Brief.md`.
- Clinic owner, message to the project owner, 2026-12-04 (summarised, partly in Taglish): children and adults as clients; 1-hour sessions; 4 sessions in total (corrected to 24, next line); assessment fee (Brief; amount kept private until Q42); booking flow; client provinces; website content wishes. Recorded in section 0.
- Project owner, for the clinic owner, in chat, 2026-12-04: the program is 24 sessions, not 4, and the therapist records each session's number and date; payment by uploaded GCash or bank-transfer screenshot, approved by the clinic on the website before confirmation and the Zoom link (SKILL.md §16.55, ADR 0011). Recorded as F3 and F8.
- Project owner, for the clinic owner, in chat, 2026-12-10: asked whether 1 hour is confirmed for every session type, the Initial Assessment included, the answer was "yes all 1 hour". Recorded in F2, table 1B "Session length", section 2 item 2, S2, S12 and the first half of S13.
- Clinic owner, three answers in her own words (Taglish), relayed by the project owner in chat, 2026-12-04: Dyad goes ahead if one family hasn't paid ("Yes po"); payment strictly online ("Strictly online ang payment"); "kapag di sila dumating sa sched nila automatic cancelled" (meaning not settled; asked back as Q41). Recorded as F9, F10, F11 (SKILL.md §5.23, §16.58, ADR 0012).
- `03 Release Plan (PRD).md`: J5–J9, FR-23 to FR-30. `clinic-questions.md`: Q8–Q26.
- **[PH]** Republic Act No. 11249 (Speech Language Pathology Act of 2019): title "Speech-Language Pathologist" for PRC-licensed professionals only. Applies to how the therapist is named in booking emails and portal.
- **[PH]** Republic Act No. 10173 (Data Privacy Act of 2012): health information is sensitive personal information; basis for keeping the booking form minimal and moving history to the clinical intake.
- **[Intl]** American Speech-Language-Hearing Association, Practice Portal: *Telepractice*. https://www.asha.org/practice-portal/professional-issues/telepractice/ (international reference: facilitator/e-helper, informed consent, clinician decides suitability per client).
- **[Intl]** American Speech-Language-Hearing Association, Practice Portal: *Augmentative and Alternative Communication*. https://www.asha.org/practice-portal/professional-issues/augmentative-and-alternative-communication/ (international reference: no prerequisites for AAC; role of communication partners).
- **[Ops]** suggestions (session lengths, lead times, windows, Play Group max, cut-off) have no clinical source. They are scheduling defaults for the clinic to accept or change.
- PASP practice guidelines: not yet received. Ask the SLP whether PASP guidance affects any row (to be recorded in `clinical/sources.md`).

---

## slp-content-check (run 2026-12-04 on this file, after the clinic owner update)

| # | Check | Result |
|---|---|---|
| 1 | No guarantees, outcomes, statistics, reviews | PASS: none stated. "24 sessions" is recorded as a scheduling fact, not as a promise of results; no statement that 24 sessions are enough for any child |
| 2 | RA 11249 titles; no invented names/licenses | PASS: only "therapist", "the SLP", "clinic owner"; no names or license numbers. RSLP careers tab noted for the Chief AI with a pointer to SKILL.md §14.2–14.3 |
| 3 | Respectful, plain language; jargon explained | PASS: "dyad" and "AAC" explained in sections 3 and 5; Initial Assessment framed as "not a test" |
| 4 | Milestones / screening not framed as diagnosis | PASS: AAC screening described as planning, not pass/fail; no milestones in this file |
| 5 | Red flags | PASS: adult stroke-sign line now also required on any form an adult can use (section 2 point 9, section 5); child regression line kept on the Initial Assessment and AAC pages |
| 6 | Bilingual | PASS: home languages asked for planning only; no advice to drop a language |
| 7 | Services accuracy | PASS: FB ages, modes, Play Group in person min. 3, AAC screening required unchanged. Adults beyond AAC not opened until S17/S18; ~~60 min (clinic owner) and 24 sessions (project owner for the clinic owner) marked FACT with scope questions~~ Re-run 2026-12-10: 60 min is FACT for every booking type, the Initial Assessment included (project owner for the clinic owner, 2026-12-10; S12 closed, S13 first half closed); 24 sessions stays FACT with its scope questions (S11, S13 second half, S14–S16, S23, S24). Play Group and Dyad rows carry a length only; neither is offered in Launch 1 or 2 (SKILL.md §5.30) |
| 7b | Fees only as given by the clinic | PASS: assessment fee recorded only as a pointer ("fee stated by clinic owner, see Brief"); no amounts or tables. The Brief records that the fee was received; the amount is kept private until Q42 |
| 8 | Privacy in forms | PASS: inquiry form (Launch 1, emailed) and Initial Assessment booking form (Launch 2, stored) kept apart; inquiry form has no concern field until counsel + clinic decide; booking form stays contact + main concern (C15 open); history in the clinical intake; dyad privacy rule unchanged |
| 9 | Approval status | ASK SLP: every rule, every FACT (clinic owner) line and all parent-facing wording stays `NEEDS SLP APPROVAL` until signed off as `SLP APPROVED <date> <initials>`. Re-run 2026-12-10: the 60-minute cells are FACT (project owner for the clinic owner, 2026-12-10) and keep `NEEDS SLP APPROVAL` as her sign-off, the same treatment as the 24 sessions |
| – | International vs Philippine | PASS: ASHA items labelled [Intl]; no foreign guidance presented as Philippine rules |

---

## Change history
- 2026-12-02: First draft (Speech Therapist Advisor, AI). FB facts, suggested defaults, S1–S10.
- 2026-12-04: Added the clinic owner's input of 2026-12-04 (section 0, F1–F7): children and adults as target clients; 60-minute sessions; 4 sessions in total; assessment fee as a pointer to the Brief; her booking flow; clients mostly outside Manila; inquiry form. Withdrew the 45-minute suggestions pending S12. Added questions S11–S22. Linked `clinical/form-lists-draft.md`. All new items `NEEDS SLP APPROVAL`. (Speech Therapist Advisor, AI)
- 2026-12-04: Architecture Guardian findings 6 and 11. Kept the Launch 1 inquiry form and the Launch 2 Initial Assessment booking form apart (F7, section 2 item 1, section 5); the inquiry form has no concern field until counsel + clinic decide. Check 7b updated: the Brief now holds the fee amount. (Speech Therapist Advisor, AI)
- 2026-12-04: the fee amount is now kept private (public repo); the Brief records only that the fee was received.
- 2026-12-04: Project owner's correction for the clinic owner: the program is 24 sessions, not 4, with each session's number and date recorded by the therapist (F3, table 1B, S11, S13–S16). Payment by uploaded GCash or bank-transfer screenshot, approved by the clinic before confirmation and the Zoom link (new F8; SKILL.md §16.55, ADR 0011): S20 answered, S19 partly answered (face-to-face and AAC Screening still open). New questions S23 (paying for the program) and S24 (pace and time limit). All still `NEEDS SLP APPROVAL`. (Speech Therapist Advisor, AI)
- 2026-12-04: Replaced the leftover "package" wording with "24-session program" (table 1B, database note). (Speech Therapist Advisor, AI)
- 2026-12-04: Guardian fixes: F5 now says "24 in total (corrected, F3)"; F3 states that 24 is the suggested default program length, kept as a setting value (SKILL.md §5.11, §5.28). (Speech Therapist Advisor, AI)
- 2026-12-04: Payment now confirms the client's seat, not the whole appointment (SKILL.md §5.23): changed "appointment confirmed" to "client's seat confirmed" in F8, table 1C "Confirmation", §2 item 8 and S20. (Speech Therapist Advisor, AI)
- 2026-12-04: Clinic owner's three answers (ADR 0012): new F9 (Dyad goes ahead for the paid family), F10 (payment strictly online, no cash or paying at the clinic, no staff override for payment), F11 (unpaid seat cancelled automatically at the start time; paid non-attendance is a no-show). Updated F8 open points, table 1B Dyad cancel row and Dyad lead-time note ("so each family has time to pay and confirm its seat"), table 1C "Confirmation", "No-show" and "Fees", §2 item 8, new §3 item 7, S19 (face-to-face answered; AAC Screening still open), Sources. Wording still `NEEDS SLP APPROVAL`. (Speech Therapist Advisor, AI)
- 2026-12-04: Architecture Guardian fixes for ADR 0012. F11 is no longer settled: auto-cancel at the start time is only a proposed reading that waits for the clinic owner (SKILL.md §16.58, Q41); until she confirms, nothing is cancelled automatically and staff cancel by hand. "Pending at the start" means unpaid or not yet approved (approval confirms the seat in the same step, SKILL.md §5.25). Removed "a paid family that does not attend is marked no-show": no decision, stays Q16 / SKILL.md §16.22. This replaces the F11 wording in the line above. Changed F9 (Play Group cites SKILL.md §16.61), F11, table 1B Dyad row, table 1C "Confirmation" and "No-show", §2 item 8, §3 item 7, Sources. F9 and F10 stay FACT. (Speech Therapist Advisor, AI)
- 2026-12-04: "Approving a proof confirms the seat in the same step" is now marked proposed (ADR 0012 Decision 4, waits for the project owner) in F11 and table 1C "Confirmation"; until approved, approving and confirming are two staff steps. This also qualifies the same phrase in the line above. (Speech Therapist Advisor, AI)
- 2026-12-04: The project owner approved ADR 0012 Decision 4 ("Yes, one step"): approving a payment proof confirms that seat in the same step (SKILL.md §5.25, §16.63 decided). Removed the "proposed … waits for the project owner" and "two staff steps" wording from F11 and table 1C "Confirmation"; marked it decided (project owner, 2026-12-04). This replaces the line above. Auto-cancel at the start time stays proposed (§16.58, Q41); its dependency on §16.63 is now met. (Speech Therapist Advisor, AI)
- 2026-12-05: Table 1C "Fees" updated for ADR 0013 (fees by email). Public pages show no amounts. The fee list goes in the request confirmation email, and the signed-in payment screen may show the amount due. Nothing is sent until the clinic owner approves (SKILL.md §14.5, §16.64; §16.9 decided). No amounts in this file. (Speech Therapist Advisor, AI)
- 2026-12-10: Session length settled: every booking type is 60 minutes, the Initial Assessment included ("yes all 1 hour"; project owner for the clinic owner, 2026-12-10). Updated F2, the note above table 1B, every "Session length" cell in table 1B, section 2 item 2, S2 and S12 (answered), S13 (first half answered), Sources, and checks 7 and 9. Replaced text is struck through, not deleted. Each length keeps `NEEDS SLP APPROVAL` as her sign-off, the same treatment as the 24 sessions. Still open: whether the assessment is one of the 24 sessions or before them (S13), and everything else in tables 1A–1C. Play Group and Dyad rows changed in length only; neither is offered in Launch 1 or 2 (SKILL.md §5.30). (Speech Therapist Advisor, AI)
- 2026-12-10: Architecture Guardian wording fixes; no value changed. The quoted question in F2 now marks its edit in square brackets ("[by the clinic owner]" replaces a first name). The question asked about "every session type" and did not name the two modes, so wherever this file says the length is the same online and face-to-face (F2, the note above table 1B, the Parent Coaching and Speech Therapy length cells, S2, S12) it now adds: the two modes are read from 'all' (ADR 0032 Decision 1), to be confirmed when she signs these rules. (Speech Therapist Advisor, AI)
