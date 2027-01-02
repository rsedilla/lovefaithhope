# PRD: Love Faith Hope Speech Therapy website

## Status
[x] Draft  [ ] In Review  [ ] Approved
Last updated: 2026-12-17 | Author: Chief AI (AI-assisted) | Related: `00 Project Brief.md`, `02 Roadmap.md`, `decisions/`

Approvers: project owner (scope, tech, launch) · clinic owner / licensed SLP (fees, credentials, clinical wording, booking policy). Anything marked `NEEDS CLINIC APPROVAL` is a placeholder until they say yes.

Stack (owner, 2026-12-02, same as the DREAMS app): NestJS + TypeScript API (REST `/api/v1`) · PostgreSQL 18, hand-written SQL migrations, no ORM · Next.js + TypeScript as a pure client (no API routes, no server actions) · Tailwind CSS · PWA as the phone app, no app stores. Details: ADR 0001. (In this PRD, "`decisions/000N`" means `decisions/2026-12-02-000N-<topic>.md`; index in `decisions/README.md`.)

---

## 1. User Problem
Parents in Manila, many in the Binondo / Chinese-Filipino community, who worry about how their child talks or understands have no easy way to learn what Love Faith Hope offers, what it costs, or how to get an appointment. Today everything runs through a small Facebook page (216 followers, no reviews) and Messenger, so parents can't find the clinic on Google, can't see the services or fees, and must message back and forth to book. The clinic staff schedule by hand and send Zoom links one by one. The clinic has just moved to a new location in Binondo, so now is the moment to be findable and make the first visit easy.

## 2. User Personas
| Persona | Goals | Pain points | Context of use |
|---|---|---|---|
| **Worried parent of a toddler (0–5)** | Find out if their child needs help, and what to do first | Doesn't know the words ("late talker"? "speech delay"?), fears judgement, unsure of cost | Phone, evenings, often via a Facebook link; English or Taglish |
| **Parent of a school-age child (3–15)** | Book regular speech therapy or social-skills sessions, online or in clinic | Busy schedule, needs to reschedule, loses Zoom links in chat | Phone; mostly online sessions |
| **Grandparent / helper bringing the child** | Know where the clinic is and what time to arrive | Small text, complicated apps | Phone, may be less tech-comfortable |
| **Adult client, or family member of an adult** (AAC, other services per `SKILL.md` §16.45) | Learn if therapy is possible for an adult or senior and ask for an assessment or screening | Most sites only talk about children | Phone or desktop |
| **Family in the provinces** (Masbate, Mindoro, Batangas, Catanduanes, Laguna) | Get therapy online without travelling to Manila | Slow or patchy internet, far from Binondo | Phone, mobile data; online sessions (ADR 0010) |
| **RSLP looking for work** | See if the clinic is hiring and how to apply | – | Phone or desktop |
| **Therapist (SLP)** | See their day, set availability and Zoom link, block time off | Double bookings, manual reminders | Phone and laptop |
| **Coordinator / clinic owner** | Confirm bookings, manage Play Group classes, link parents to children, see the week | Messenger overload, no single schedule | Laptop and phone |

## 3. Business Goals
| Goal | Measurable target |
|---|---|
| Be found on Google for local searches | On page 1 for "speech therapy Binondo" within 3 months of Launch 1 |
| Turn visitors into enquiries | ≥ 15 assessment requests/month through the site within 3 months of Launch 1 (baseline: count Messenger enquiries now, `NEEDS CLINIC INPUT`) |
| Cut booking back-and-forth | ≥ 60% of appointments booked or rescheduled through the portal within 3 months of Launch 2 |
| Fewer missed sessions | No-show rate down by a third vs. the clinic's current rate (baseline `NEEDS CLINIC INPUT`) |
| Reminders that reach parents on their phone | ≥ 40% of active parents opt in to push (on top of email) |

## 4. User Journeys

### Launch 1
**J1. Parent finds the clinic and asks for an assessment**
1. Parent searches Google or taps a Facebook link → lands on the home page.
2. Uses "Who is this for? / What's the concern?" → the site suggests the matching service.
3. Reads the service page (ages, online/in clinic, what happens) and the fees.
4. Taps **Request an assessment** → short form (parent name, contact, child's age range, service, preferred mode, consent to be contacted) → sends.
5. Site shows "We'll contact you within `NEEDS CLINIC APPROVAL` hours" → clinic gets an email; parent gets a confirmation email.
   Alternatives at any step: **Message us on Messenger** or **Call**.

**J2. Parent installs the site as an app**
1. On Android, parent taps **Install**; on iPhone, follows the "Add to Home Screen" guide.
2. App opens full-screen from the home screen; repeat visits load fast.
3. With no signal, the parent sees a friendly offline page with the clinic phone number.

**J3. Grandparent finds the way to the clinic**
1. Opens Contact / Visit us → sees address, map, landmarks, hours → taps to open in Google Maps or to call.

### Launch 2
**J3a. A new family's first sessions (ADR 0046)**
1. The family sends the request form or a message; the clinic adds the family (ADR 0054) and books the first session for them (FR-30), with no account.
2. The family gets the confirmation by email, with the Zoom link for an online session (`SKILL.md` §7.9); for a paid seat, the family sends the payment screenshot and the clinic uploads it, then approves it as a separate step (§5.24, §5.25; the clinic owner confirms this, §16.78).
3. Once the family is committed, the clinic gives them an invite code (J4).

**J4. Parent signs up and gets linked to their child**
1. Parent creates an account with the clinic's invite code (invite-only, ADR 0027; method per `decisions/0002`) and verifies it.
2. Signs in; the invite links their child. A brother or sister is added with basic details (minimum needed) → coordinator confirms the parent–child link.

**J5. Parent books a session** (families with an account, ADR 0046)
1. Picks the child → service → Online or Face-to-face (only where the service allows online) → therapist (or "any") → open time slot.
2. For online: agrees to the telepractice consent (`NEEDS SLP APPROVAL`).
3. Confirms → booking is saved (or pending, per clinic policy) → confirmation by email (+ push if opted in).

**J6. Parent joins an online session**
1. Gets a reminder ("You have an appointment tomorrow at 3:00 PM", no child name or details).
2. Opens the portal → **Join on Zoom** button turns on ~15 min before start → opens the therapist's Zoom.

**J7. Parent reschedules or cancels**
1. Opens the appointment → Reschedule (picks a new slot) or Cancel → system applies the cancellation policy (`NEEDS CLINIC APPROVAL`) → therapist and parent are notified.

**J8. Parent joins a Play Group class** (out of scope, ADR 0019)
1. Picks Play Group → sees upcoming classes with seats left → requests a seat → class runs only if ≥ 3 children; parents are told if it's moved.

**J9. AAC screening request**
1. Family picks AAC → fills the screening request → coordinator reviews → offers a screening appointment.

**J10. Therapist manages their schedule**
1. Signs in → sets weekly availability, time off and default Zoom link → sees today's and this week's appointments → can override the Zoom link for one appointment.

**J11. Coordinator runs the clinic week**
1. Sees all bookings → confirms/declines pending ones → creates Play Group classes → links parents to children → books on behalf of a parent who called.

## 5. Functional Requirements

### Launch 1: Public website
**One patient per session (ADR 0019, `SKILL.md` §5.30).** Every session is one patient: one client per appointment. The session length is a booking-rules value (`clinical/booking-rules.md` §1B; settled by ADR 0032, signed off with the booking rules). Dyad and Play Group are not offered in Launch 1 or Launch 2: no service page, card, link or form choice for them. That makes "5 service pages" in FR-01 three: Parent Coaching, Speech Therapy and AAC. FR-28, journey J8 and the Play Group part of FR-35 and the Launch 2 "Done when" list are out of scope. Groups are a separate, paid feature later (section 7).

**Pages and content**
- FR-01 The site shall have: Home, Services (overview + 5 service pages), Meet the Team, How It Works, Fees & FAQ, Visit us / Contact, Privacy notice, "How to prepare for an online session", and a 404 page.
- FR-02 The home page shall include the "Who is this for? / What's the concern?" picker that links to the matching service.
- FR-03 Each service page shall show ages, modes (online / face-to-face), what a session involves, and a **Request this service** button.
- FR-04 Team profiles shall show name, photo, title and PRC license number only after the clinic verifies them (RA 11249). No profile goes live without that.
- FR-05 Public pages show no fee amounts (a signed-in parent's payment screen may show the amount due for their own seat, FR-30a). The Fees page says the clinic emails its fees after a request; the fee list is sent in the request confirmation email (FR-10) exactly as the clinic approves (`SKILL.md` §14.5, ADR 0013). Until approved, the email says the clinic will reply with its fees.
- FR-06 Testimonials and reviews shall appear only when real and consented. None are shown at launch unless provided.
- FR-07 All clinical wording shall pass the `slp-content-check` skill and the licensed SLP's approval.
- FR-07a The site shall also have: **Vision and Mission**, **Our Story** (the clinic owner's Parent Coaching story), a **Learning Center** with Parent Coaching and AAC articles (starter articles at Launch 1), a **Testimonials** section (real and consented only, FR-06), and **Join our team** for RSLPs (apply by email, nothing stored). Rules: `SKILL.md` §14.15–14.17 (ADR 0010).
- FR-07b Pages shall speak to **children and adults** as clients, and to families outside Manila who use online sessions (ADR 0010).

**Contact and enquiry**
- FR-08 The site shall offer three ways to reach the clinic on every page: Request form, Messenger link, tap-to-call. On phones, **Request** and **Call** stay visible in a bottom bar.
- FR-09 The request form shall collect only: name, mobile **and** email, who the help is for (child / myself / an adult I care for) with age range, service, preferred mode, optional short message, and a required consent checkbox linking the privacy notice. It shall not ask for diagnoses, medical history, reports or files. A main-concern field waits for `SKILL.md` §16.56 (ADR 0010).
- FR-10 Submitting the form shall send an email to the clinic and a confirmation email to the parent (including the clinic's fee list once approved, ADR 0013), and show a clear success or error message. Spam protection without a puzzle the parent must solve.
- FR-11 Launch 1 form submissions shall be emailed to the clinic and **not stored** in the database (ADR 0005, proposed). The privacy notice says so.

**PWA basics**
- FR-12 The site shall have a web app manifest (name, short name, icons incl. 512×512 and maskable, theme color `#4A6463`, start URL) and be installable on Android and desktop Chrome.
- FR-13 The site shall show an iPhone "Add to Home Screen" guide to Safari users (not shown once installed).
- FR-14 A service worker shall cache public pages, images, fonts and an offline page that shows the clinic phone number and Messenger link. Nothing under `/api/` is cached.

**SEO and local**
- FR-15 Each page shall have a unique title, meta description, and Open Graph image; the site shall have a sitemap, robots.txt and LocalBusiness/MedicalBusiness structured data with the real address and hours.
- FR-16 Pages shall be pre-rendered so search engines see the full content without running JavaScript (approach in `decisions/0001`).

**Privacy and consent**
- FR-17 A privacy notice (`NEEDS CLINIC APPROVAL`) shall explain what's collected, why, how long, and who to contact (DPO).
- FR-18 If any non-essential cookies or analytics are used, the banner shall offer Accept and Reject equally. Default: no tracking until accepted.

### Launch 2: Booking, portal, dashboard, teleconsult, push
**One therapist (ADR 0018, `SKILL.md` §4.23).** Launch 2 has one staff account: the clinic owner, who is the only therapist and the admin. Where the requirements below say "coordinator", "coordinators/admins" or "staff", in Launch 2 that means her, signed in with her one account. The screens are built for her alone:
- no therapist picker (FR-23);
- no clinic-wide schedule across therapists (FR-35 is her own calendar plus the clinic queues);
- no screens for coordinator or staff accounts and roles.

The database and API keep all four roles and their checks unchanged. More therapists and staff accounts are a separate, paid feature later (section 7).

**Accounts and roles**
- FR-19 Parents, therapists and coordinators/admins shall sign in per `decisions/0002`. Staff accounts shall use a second factor.
- FR-20 Every API request shall check the user's role and ownership on the server. A parent sees only children linked to them; a therapist sees only their own appointments' details; coordinators see all.
- FR-21 A parent can add a child, and edit or withdraw the request while it waits; the link becomes active only after a coordinator confirms it. A child the clinic already holds can be linked to a parent's existing account by a coordinator after an identity check (ADR 0051), and so can a new child the clinic adds (ADR 0054).
- FR-22 Parents can view and update their own contact details and delete their account (subject to retention rules, `NEEDS CLINIC APPROVAL`).

**Booking**
- FR-23 Parents shall book by: child → service → mode → therapist (or any) → open slot. Only slots inside the therapist's availability, outside time off, and free are offered.
- FR-24 The database shall make double booking impossible (exclusion constraint per therapist and per room, ignoring cancelled bookings). If two parents pick the same slot, the second gets a friendly "Just taken, please choose another time".
- FR-25 Booking rules per service (length, ages, online allowed, who may book, lead time, assessment-first) come from the Speech Therapist Advisor's rules table, approved by the clinic.
- FR-26 Online booking shall require agreeing to the telepractice consent; the version and time of consent are recorded.
- FR-27 Parents can reschedule or cancel within the clinic's policy window (`NEEDS CLINIC APPROVAL`); outside it, they're asked to contact the clinic.
- FR-28 (Out of scope, ADR 0019; kept for the paid group feature.) Play Group: coordinators create classes (date, time, capacity, min. 3); parents request seats; the system shows seats left and flags classes under minimum before a cut-off.
- FR-29 AAC: families submit a screening request; a coordinator turns it into a screening appointment, or closes it with a reason from a short list (`NEEDS SLP APPROVAL`; the family sees a neutral message, ADR 0023). The request is made from the child's card, the Book page or the AAC page, for a child only; the office books the screening (ADR 0052).
- FR-30 Coordinators can book, move or cancel on a parent's behalf (e.g. after a phone call), and every change is logged. They can add a new family with no account, another child or another parent, with a check for a likely match before saving (ADR 0054).
- FR-30a The first appointment of a new client is a paid **Initial Assessment**, except where `SKILL.md` §16.45 / §16.29 route the client to the AAC path (whether that is paid: §16.55). The website takes no payment (`SKILL.md` §5.22); the Join link needs a confirmed appointment (§7.4). For each seat that needs payment, the client uploads a GCash or bank-transfer screenshot in the portal, or a coordinator or admin uploads the one a family sent by message or email, usually a family without an account (ADR 0046; clinic owner confirms, §16.78); a coordinator or admin approves it, which confirms the seat in the same step and sends the confirmation and opens the Join link (`SKILL.md` §5.23–5.27, ADR 0011). Payment is online only, with no cash path or override, and in a Dyad the session goes ahead for the paid family (ADR 0012). Automatic cancelling of seats still unpaid at the start time waits for the clinic owner (`SKILL.md` §16.58).
- FR-30b The clinic works in **programs of sessions of 60 minutes** (program length a setting, default 24); the therapist records each session (number and date) and the portal shows "session N of [length]" (`SKILL.md` §5.28). Details wait for §16.46. Recording, correcting and choosing the next services: `SKILL.md` §5.33 (ADR 0053).
- FR-30c Coordinators see a list of payment proofs waiting for approval, soonest appointment first, and approve or reject each with a reason (`SKILL.md` §5.23, §5.25).

**Parent portal**
- FR-31 Parents see upcoming and past appointments per child, with mode, time, therapist and location or Join button.
- FR-32 **Join on Zoom** (ADR 0050) appears on the portal's first page and the appointment page, only for online appointments, only to the linked parent, and turns on ~15 minutes before start until the end. The Zoom link is never on public pages, never in push text or email subject lines, and never cached on the device.

**Staff dashboard**
- FR-33 Therapists set weekly availability, time off and a default Zoom link; they can override the link per appointment.
- FR-34 Therapists see a day, week and month view of their own appointments (their calendar), with their time off shown as blocked and unconfirmed seats shown apart from confirmed ones; tapping a day in the month view opens that day, and a session history of the appointments they delivered (dates, attended, sessions used); more only if `SKILL.md` §16.23 allows. Clinical notes stay out until `SKILL.md` §16.49 is decided. Recording follows `SKILL.md` §5.33 (ADR 0053).
- FR-35 Coordinators see the whole clinic schedule, pending Launch 2 booking requests and AAC screening requests (Launch 1 form enquiries arrive by email only and are not stored, ADR 0005), Play Group rosters (out of scope, ADR 0019) and parent–child link requests (with a possible-match hint for a child the clinic already holds, and refused requests stored apart from ended links, ADR 0023; direct link to a child the clinic already holds, ADR 0051). In Launch 2 this is the clinic owner's own calendar plus the queues (ADR 0018), plus a list of emails that didn't reach families, with the affected session's time, soonest first (ADR 0023, ADR 0025); staff fix the contact email of a family with no portal account (ADR 0025). The clinic also has a Clients page, with one page per client, where she chooses what the family can book (ADR 0053) and corrects the details the clinic recorded (ADR 0054). There is no "Today" page: staff land on the calendar. "Booking requests" is a small page listing the bookings that wait for the clinic, with a count in the menu, and the list of emails that didn't reach families stays planned (ADR 0056).

**Notifications**
- FR-36 The system shall send booking confirmation, reminder(s) (timing `NEEDS CLINIC APPROVAL`, default 24 h before) and change/cancel notices by **email to every parent**, plus Web Push if the parent opted in. **No SMS** (owner, 2026-12-02).
- FR-37 Push text and email subject/preview lines shall be generic: date, time, mode, and a link to the portal. No child name, diagnosis or therapy details in push or email subjects. The email body carries the Zoom link for a confirmed online seat (owner, 2026-12-12, ADR 0046; `SKILL.md` §7.9), and an "Open in portal" button only for a family with an account (§8.10).
- FR-38 Push is opt-in after a tap; parents can turn it off. iPhone push works only after Home Screen install (iOS 16.4+), and the site explains this.
- FR-39 Sending shall be safe to retry: one booking never produces duplicate reminders.

**Records and audit**
- FR-40 The system shall keep an audit log of who viewed or changed appointments, child records, parent–child links and Zoom links.
- FR-41 Signing out shall clear any personal data the app stored on the device.

## 6. Non-Functional Requirements
| Area | Requirement |
|---|---|
| Performance | Public pages: Largest Contentful Paint < 2.5 s on a mid-range Android over 4G (Lighthouse mobile ≥ 90 performance). Portal screens interactive < 3 s. API p95 < 500 ms, except the sign-in answers that wait 1 second on purpose (ADR 0068). |
| Availability | 99.5% monthly for the public site and portal (one VPS; an outage is a phone-call fallback, not a medical emergency). Free outside monitors alert the clinic owner and the project owner (ADR 0060). |
| Recovery | Nightly encrypted backups (restic → Backblaze B2); restore tested monthly. Data loss at most 24 h (RPO), back online within 4 h (RTO). |
| Security | OWASP Top 10:2025 checked by QA before each release. HTTPS only, HSTS, security headers, CSRF protection, rate-limited sign-in and forms. PostgreSQL never reachable from the internet; app uses a least-privilege DB role. Secrets only in server env. |
| Privacy | Philippine Data Privacy Act: collect the minimum, health info treated as sensitive personal information, audit log, retention rules, breach plan within 72 h. Previews and tests use synthetic data only. |
| Accessibility | WCAG 2.2 AA: contrast per `design/brand/brand.md`, keyboard use, focus visible, tap targets ≥ 44 px, body text ≥ 16 px, status shown with icon + word, never color alone. |
| Neutral colors | Colors never signal a judgement about a child (no red/green for progress or attendance). |
| Language | English with Taglish where it helps; Filipino/Chinese versions are a later decision. |
| Devices | Phone first (360–430 px), then tablet and desktop. Latest 2 versions of Chrome, Safari (iOS 16.4+), Samsung Internet, Edge. |
| Maintainability | Boring, well-documented tools; one VPS; a small team can run it. Every hard-to-reverse choice has an ADR. |

## 7. Out of Scope
- Online payments (GCash, cards), invoices and receipts.
- Clinical notes, assessment reports, progress reports, therapy plans. (The clinic owner asked for patient records; open as `SKILL.md` §16.49.)
- Secure messaging/chat between parents and therapists (Messenger stays for now).
- Zoom API integration, session recording.
- App Store / Play Store apps.
- HMO claims.
- Full Filipino or Chinese translations.
- Learning Center articles beyond the starter pieces of FR-07a (more come after launch; who publishes them: `SKILL.md` §16.50).
- Multiple clinic branches.
- More than one therapist, and coordinator or other staff accounts. Not in Launch 1 or Launch 2. This is a separate, paid feature for when the clinic owner hires therapists, quoted separately, with its own ADR (ADR 0018).
- Group sessions: Dyad (two families together) and Play Group classes. Every session is one patient (ADR 0019). This is a separate, paid feature later, with its own ADR and quote.

## 8. Dependencies
| Dependency | Type | Team / System | Status |
|---|---|---|---|
| Fees, hours, cancellation policy, booking rules | External | Clinic owner | ❌ Waiting |
| Therapist names, photos, PRC numbers, consent to publish | External | Clinic owner | ❌ Waiting |
| Logo as SVG / high-res transparent PNG | External | Clinic owner | ❌ Waiting |
| Licensed SLP approval of clinical wording and telepractice consent | External | Clinic SLP | ❌ Waiting |
| Domain name | External | Owner | ❌ Not bought |
| Hostinger VPS (Malaysia) | External | Owner | ❌ Not bought |
| Amazon SES account + sender domain (SPF/DKIM/DMARC) | External | ADR 0064 | ✅ Owner chose Amazon SES; account not set up |
| Backblaze B2 account, the two monitor accounts | External | Owner / Chief AI (`lfh-deploy`) | ❌ Not set up |
| Privacy readiness: DPO named, NPC registration checked, PIA, privacy notice | External | Clinic owner | ❌ Waiting (blocks Launch 2) |
| Home page concept chosen: v3, brand colours (2026-12-05) | Internal | Owner | ✅ Done |
| Booking rules table | Internal | Speech Therapist Advisor | ⏭️ Phase 1 |
| Data model draft | Internal | Full-Stack Developer (former Database Engineer) | ⏭️ Phase 1 |

## 9. Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Clinic inputs (fees, team, policies) arrive late | High | High | Build with clear `NEEDS CLINIC APPROVAL` placeholders; Launch 1 can go live with no amounts: fees are emailed once the clinic approves them (ADR 0013, `SKILL.md` §16.64) |
| Publishing an unverified title or credential (RA 11249) | Medium | High | FR-04: no profile without verified PRC details; SLP check |
| Leak of children's health info | Low | Very high | Minimum data, server-side role checks, no portal caching, generic notifications, audit log, QA privacy gate |
| Wrong family joins a session via a reused Zoom link | Medium | High | Waiting room + passcode required; link only to a confirmed online seat, in the portal or the email body (ADR 0046); per-appointment override |
| One VPS goes down | Medium | Medium | Uptime alerts, tested backups, documented rebuild; phone/Messenger fallback |
| iPhone parents can't get push | High | Low | Email always sent; Add-to-Home-Screen guide |
| Reminder emails land in spam or go unread (no SMS backup) | Medium | Medium | SPF/DKIM/DMARC on the clinic domain; plain transactional emails with tracking off; encourage push opt-in; clinic can still call |
| Two separate apps (NestJS + Next.js) add work for a small team | Medium | Medium | Same patterns as the DREAMS app; one Docker Compose; same-origin routing per `decisions/0001`/`0003` |
| Privacy readiness (DPO, NPC, PIA) not done | Medium | High | Blocks Launch 2 only; start it during Phase 2 |

## 10. KPIs & Success Metrics
| Metric | Baseline | Target | Timeline |
|---|---|---|---|
| Assessment requests via site | 0 (Messenger only; count `NEEDS CLINIC INPUT`) | ≥ 15/month | 3 months after Launch 1 |
| Google ranking "speech therapy Binondo" | Not listed | Page 1 | 3 months after Launch 1 |
| Lighthouse mobile (performance / accessibility) | – | ≥ 90 / 100 | At Launch 1 |
| Share of bookings made in the portal | 0% | ≥ 60% | 3 months after Launch 2 |
| No-show rate | `NEEDS CLINIC INPUT` | −33% | 3 months after Launch 2 |
| Active parents opted in to push | 0% | ≥ 40% | 3 months after Launch 2 |
| Double bookings | Unknown | 0 | Always |
| Privacy incidents | – | 0 | Always |

Measurement: form counts and bookings from the database; Google Search Console; privacy-friendly analytics only if the clinic agrees (FR-18).

## 11. Open Questions
| Question | Owner | Due date | Status |
|---|---|---|---|
| Which home page concept (v1 / v2 / v3)? | Project owner | Before Phase 2 | Decided 2026-12-05: v3 (brand colours, Filipino style) |
| Can Launch 1 go live without fees ("Contact us for fees")? | Project owner + clinic | Before Phase 5 | Decided 2026-12-05 (ADR 0013): no amounts on public pages; fees by email; amounts wait on `SKILL.md` §16.64 |
| Are bookings confirmed instantly or held as "pending" until the coordinator confirms? | Clinic | Before Phase 6 | Open |
| Must every new child have an assessment before regular sessions? | Clinic SLP | Phase 1 (rules table) | Open |
| Store Launch 1 form submissions, or email only? | Architect + clinic | ADR 0005 | Answered: email only (proposed) |
| Zoom link in the reminder email body, or only an "Open in portal" button? | Project owner | Before Phase 6 | Decided 2026-12-12: in the body (ADR 0046) |
| Analytics at all? Which? | Project owner | Before Phase 5 | Open |
| Full clinic question list | Clinic | See `clinic-questions.md` | Open |

---

## Done when: Launch 1 (public website + PWA basics)
- [ ] All pages in FR-01 are live on the real domain over HTTPS, built from the approved design and SLP-approved copy.
- [ ] No `NEEDS CLINIC APPROVAL` placeholder is visible, except ones the owner explicitly accepted in writing.
- [ ] FR-07a pages (Vision and Mission, Our Story, Learning Center, Testimonials, Join our team) are `SLP APPROVED`; testimonials have written consent.
- [ ] The clinic owner confirmed that Dyad and Play Group are not offered for now and that every session is one patient (`SKILL.md` §16.70, ADR 0019; `clinic-questions.md` item 115).
- [ ] Team profiles show only verified names, titles and PRC numbers (or are hidden).
- [ ] Request form works end to end: clinic receives the email, parent gets a confirmation, errors are friendly, consent box required, spam protection on.
- [ ] Messenger and tap-to-call work from every page; phone bottom bar shows Request + Call.
- [ ] Installable on Android Chrome and desktop; iPhone guide shown in Safari; offline page appears with no signal; nothing under `/api/` cached.
- [ ] Lighthouse mobile: performance ≥ 90, accessibility = 100, SEO ≥ 95, on Home and one service page.
- [ ] WCAG 2.2 AA spot check passed by QA (keyboard, focus, contrast, tap targets).
- [ ] Security headers, HTTPS/HSTS in place; QA & Privacy Reviewer gives PASS with no blocking issues.
- [ ] Parent Persona Tester run done; all blocking findings fixed.
- [ ] Privacy notice published, approved by the clinic owner (no legal review, ADR 0063), who agreed to decide the legal and privacy points herself (`SKILL.md` §16.96).
- [ ] Sitemap submitted to Google Search Console; Google Business Profile created and linked; Facebook page links to the site.
- [ ] Keeping visitor access logs (they hold IP addresses) for 14 days approved by the clinic owner (`SKILL.md` §10.9, §16.27, ADR 0059).
- [ ] The clinic owner decided how long the clinic keeps the request emails in its inbox (`SKILL.md` §16.95).
- [ ] The clinic owner accepted the email service's agreement (`SKILL.md` §16.36), Amazon approved sending to families (ADR 0064 Decision 7), a real test email showed that tracking is off (§16.39), and a test notice of undelivered email reached both of the clinic owner's inboxes (§8.26, §16.99).
- [ ] The clinic owner decided under what agreement the project owner holds the clinic's data (`SKILL.md` §16.4).
- [ ] The privacy notice's open points are decided (`SKILL.md` §16.98), and what it says about the request form's short-lived memory is true.
- [ ] The server was checked for an IPv6 address (`infra/README.md` section 3, "IPv6 check"). If the site can be reached over IPv6, that way in is closed, or the per-IP limits count a whole connection and a test from outside showed that the API gets each visitor's real address (`SKILL.md` §3.18, ADR 0069).
- [ ] Backups running and one restore tested; Healthchecks.io's test alert reached both the clinic owner and the project owner.
- [ ] Clinic owner and project owner approve in writing → Chief AI releases (`lfh-deploy`) → smoke checks pass → the same day, UptimeRobot watches the site and its test alert reached both owners.

## Done when: Launch 2 (booking, portal, dashboard, teleconsult, push)
- [ ] Parent sign-up, verification, sign-in and recovery work; staff use a second factor.
- [ ] The wording of the code and change-of-email emails, and of the new recovery codes notice (W37, ADR 0045) (`apps/api/src/notifications/code-emails.ts`), approved by the clinic / SLP before accounts open on production (`SKILL.md` §16.32, ADR 0042).
- [ ] An invite code can be made only for a contact with an email on record, and works only with that email (`SKILL.md` §3.21, ADR 0071).
- [ ] At sign-up, a parent's first password is saved only together with the right emailed code (`SKILL.md` §3.20, ADR 0072).
- [ ] A parent can only see children linked to them (tested by QA trying another family's IDs).
- [ ] Booking works for the 3 services (Parent Coaching, Speech Therapy, AAC; ADR 0019) and the Initial Assessment, with the clinic-approved rules; online only where allowed.
- [ ] Double booking is impossible at the database level (tested with two simultaneous bookings).
- [ ] Reschedule and cancel follow the approved policy; staff can act on a parent's behalf; all changes logged.
- [ ] AAC screening request flow works. (Play Group classes are out of scope, ADR 0019.)
- [ ] Join on Zoom shows only to the linked parent, only from ~15 min before start; Zoom link never in push, email subjects, public pages or device cache.
- [ ] Telepractice consent (SLP-approved) is required for online bookings and recorded with version and time.
- [ ] Therapists manage availability, time off and Zoom links; the clinic owner (the only staff user, ADR 0018) sees her full schedule and pending requests.
- [ ] Confirmation, reminder and change notices arrive by email (always) + push (opt-in), with generic text, and no duplicates on retry.
- [ ] The booking email wording (`design/booking-emails/spec.md`, E1–E75) approved by the clinic, and the move / cancel notice period they show approved by the SLP (`SKILL.md` §5.3), with every `NEEDS CLINIC APPROVAL` and `NEEDS SLP APPROVAL` tag gone from the emails; and, before a real Zoom link is emailed on production, click tracking confirmed off or the risk accepted by the project owner (`SKILL.md` §7.9, §16.39; ADR 0046). Migration 0014 turns the email link setting on in every environment.
- [ ] Push works on Android and on iPhone after Home Screen install.
- [ ] Sign-out clears personal data from the device.
- [ ] Audit log records views and changes of appointments, children, links and Zoom links.
- [ ] QA release gate PASS: functional, OWASP Top 10:2025, Data Privacy Act, WCAG 2.2 AA, phone speed.
- [ ] 8 parent personas tested; 3–5 real parents complete a booking.
- [ ] Retention periods of the **database** approved by the clinic owner (`SKILL.md` §16.27, §16.59) before accounts open on production and before its database holds any family data, and the job that applies them ready to run nightly. At Launch 1 production's database holds no family data (accounts are off, form requests are not stored), so this does not hold Launch 1 back (ADR 0059).
- [ ] After a restore, staff can put right what an old copy undid while families can't sign in and no email goes out, and each family comes back only after the clinic has checked it (staff-only mode, `SKILL.md` §3.25, ADR 0061). It was tried once on staging (the restore itself runs only on production, ADR 0058), and the open points of §16.94 are settled.
- [ ] Backblaze's data processing agreement settled before backups hold family data (`SKILL.md` §16.36).
- [ ] Before backups hold family data: the clinic owner agrees that a removed backup can be recovered for 14 days, the tests of the server's Backblaze key passed, and the weekly look at the backup store has started (`SKILL.md` §2.18, §16.93, ADR 0062, ADR 0066).
- [ ] Privacy checklist done: DPO named, NPC registration checked, Privacy Impact Assessment, 72-hour breach plan, updated privacy notice.
- [ ] Staff trained on the dashboard.
- [ ] Clinic owner and project owner approve in writing → Chief AI releases (`lfh-deploy`) → smoke checks pass → one week of monitoring.

## Next Step
→ Owner reviews and approves this PRD → Phase 2 Design (`agile-3-design-brief` for the Designer).

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-10 | FR-23, FR-26, FR-27 parent booking screens: owner picked option C, free times first (`design/parent-booking/`); no hold on a time during review; no reason asked on cancel; parents on a phone use the top bar with Menu | Chief AI |
| 2026-12-02 | First draft for Launch 1 and Launch 2, with stack fixed by the owner | Chief AI |
| 2026-12-02 | Owner removed SMS; Brevo email for all notifications, push optional | Chief AI |
| 2026-12-02 | PostgreSQL 18; FR-35 aligned with ADR 0005 (Launch 1 enquiries are email-only, not on the dashboard) | Chief AI |
| 2026-12-03 | Role names updated for the 7-member team (ADR 0008); no requirement changed | Chief AI |
| 2026-12-05 | ADR 0013: fees sent in the request confirmation email, not shown on public pages; the portal payment screen may show the amount due (FR-05, FR-10) | Chief AI |
| 2026-12-05 | Launch 1 design (`design/launch-1/`): owner picked Home option A (button first) and Services option A (cards); FR-01/FR-07a pages mocked | Chief AI |
| 2026-12-05 | Home page concept decided: v3 (brand colours) | Chief AI |
| 2026-12-05 | FR-30a upload screen design: owner picked option A, one form (method, screenshot, optional reference, Send; `design/payment-proof/`) | Chief AI |
| 2026-12-05 | FR-34 month view design: owner picked option A (one dot per session, ring = not confirmed yet; `design/therapist-calendar/`) | Chief AI |
| 2026-12-04 | FR-34 month view added to the therapist calendar (project owner: "Yes, mock it") | Chief AI |
| 2026-12-04 | §16.63 decided: approving a payment proof confirms the seat in one step (FR-30a) | Chief AI |
| 2026-12-04 | ADR 0012: FR-30a online only, no override, approving confirms the seat (proposed), Dyad goes ahead (auto-cancel waits for §16.58); FR-30c soonest first | Chief AI |
| 2026-12-04 | ADR 0011: FR-30a payment screenshot upload and approval; FR-30b 24 sessions; FR-30c approval list | Chief AI |
| 2026-12-04 | Clinic owner's needs (ADR 0010): adults and provincial families as personas; FR-07a/b new pages; FR-09 phone and email, who it is for (concern field waits for `SKILL.md` §16.56); FR-30a paid Initial Assessment; FR-30b 4-session programs; FR-34 session history | Chief AI |
| 2026-12-08 | ADR 0018: Launch 2 serves one therapist, the clinic owner (admin), with no coordinator accounts; screens for her alone; database and API keep every role; more therapists or staff are a separate, paid feature (Launch 2 note, FR-35, Done when, section 7) | Chief AI |
| 2026-12-08 | ADR 0019: one patient per appointment; Dyad and Play Group removed from Launch 1 and 2 (Launch 1 note, FR-28, J8, FR-35, Done when, section 7); session length stays with the SLP (§16.46); clinic owner confirms (§16.70) | Chief AI |
| 2026-12-08 | ADR 0023: FR-29 AAC close reasons (SLP approves the list); FR-35 possible-match hint, refused link requests, undelivered-email list | Chief AI |
| 2026-12-08 | ADR 0025: FR-35 undelivered-email list adds the session time and clears itself; staff fix a no-account family's email | Chief AI |
| 2026-12-11 | ADR 0042: the code-email wording approval moved to "Done when: Launch 2" | Chief AI |
| 2026-12-12 | Done when: Launch 2: booking email wording approval and the §16.39 check before real Zoom links are emailed (ADR 0046 step (a)) | Chief AI |
| 2026-12-12 | ADR 0046: J3a (the clinic books a new family's first sessions), J5 for families with an account, FR-30a staff upload, FR-37 and the risk table (Zoom link in the email body), open question decided | Chief AI |
| 2026-12-17 | ADR 0050: "Join session" renamed "Join on Zoom" (J6, FR-32, Done when: Launch 2); FR-32 says where it shows; staff open Zoom at any time | Chief AI |
| 2026-12-17 | ADR 0051: FR-21 edit, withdraw and direct link; FR-35 direct link | Chief AI |
| 2026-12-18 | ADR 0052: FR-29 where an AAC request starts, children only, the office books the screening | Chief AI |
| 2026-12-19 | ADR 0053: FR-30b, FR-34 and FR-35, recording and correcting attendance, the Clients page, choosing what a family can book | Chief AI |
| 2026-12-21 | ADR 0054: J3a, FR-21, FR-30 and FR-35, adding a family, another child or parent, and correcting details | Chief AI |
| 2026-12-23 | ADR 0056: FR-35, no "Today" page, a small "Booking requests" page, "Emails not sent" stays planned | Chief AI |
| 2026-12-26 | Done when: Launch 2: database retention periods, staff-only work after a restore, Backblaze's agreement; Done when: Launch 1: access-log retention (ADR 0058; all named rules already existed or are open in `SKILL.md` §16) | Chief AI |
| 2026-12-26 | ADR 0059: the visitor logs' retention is approved before Launch 1, every other retention period before Launch 2 | Chief AI |
| 2026-12-28 | Done when: Launch 2: after a restore, staff-only mode, then each family released after a check (ADR 0061) | Chief AI |
| 2026-12-28 | Done when: Launch 2: the 14 days for removed backups agreed and the Backblaze key tested (ADR 0062) | Chief AI |
| 2026-12-28 | ADR 0063: no lawyer; the clinic owner decides: FR-17, Dependencies, Done when: Launch 1 and Launch 2 | Chief AI |
| 2026-12-28 | Done when: Launch 1: the email service, the agreement with the project owner, the notice's open points (`SKILL.md` §16.4, §16.97, §16.98) | Chief AI |
| 2026-12-28 | ADR 0064: Amazon SES instead of Brevo: FR-36, Dependencies, Done when: Launch 1 and Launch 2 | Chief AI |
| 2026-12-28 | ADR 0065: Done when: Launch 1: notices of undelivered email reach both inboxes | Chief AI |
| 2026-12-30 | Done when: Launch 2: the weekly look at the backup store has started (ADR 0066) | Chief AI |
| 2026-12-31 | Section 6, API speed target: exception for the sign-in answers that wait 1 second on purpose (ADR 0068) | Chief AI |
| 2026-12-31 | Done when: Launch 1: the server is checked for an IPv6 address (ADR 0069) | Chief AI |
| 2026-12-31 | Done when: Launch 2: an invite code needs an email on record (ADR 0071) | Chief AI |
| 2027-01-01 | Done when: Launch 2: at sign-up, a parent's first password is saved only with the right emailed code (ADR 0072) | Chief AI |
| 2027-01-02 | "Done when: Launch 1": the clinic owner confirms one patient per session, with no Dyad or Play Group (`SKILL.md` §16.70, ADR 0019) | Chief AI |
