# Love Faith Hope Speech Therapy e-Clinic — Website Project Brief

Source: public Facebook page (checked 2026-12-02) — https://web.facebook.com/lovefaithhopespeechtherapy

## Clinic facts (from Facebook)
- **Name:** Love Faith Hope Speech Therapy e-Clinic
- **Tagline:** Training Parents, Empowering Families
- **Intro:** Individualized speech therapy services for families of children with complex communication needs
- **Category:** Speech Pathologist
- **Phone:** +63 960 842 3741
- **Email:** lovefaithhopespeechtherapy@gmail.com
- **New clinic location:** STP Building, Marquina St. cor. Dasmariñas St., Binondo, Manila
- **Sessions:** by appointment ONLY
- **Followers:** 216 · Reviews: none yet

## Clinic owner's input (2026-12-04, ADR 0010)
- **Target clients:** children **and adults**.
- **Where clients come from:** Masbate, Mindoro, Batangas, Catanduanes, Laguna (mostly online); face-to-face at Binondo.
- **Specialization:** Parent Coaching; she will share her own story of why.
- **Initial Assessment fee:** received from the clinic owner (2026-12-04). The amount is kept out of this public repo, in the owner's private notes. Public pages show no fees; they are emailed after a request once the clinic agrees (ADR 0013; `clinic-questions.md` Q42; `SKILL.md` §14.5). Paid before the appointment is confirmed (ADR 0011).
- **Sessions:** 60 minutes; programs of **24 sessions** (corrected 2026-12-04); the therapist records each session and date (details open, `SKILL.md` §16.46).
- **Payment:** clients pay by GCash or bank transfer, upload a screenshot in the portal, and the clinic approves it before confirming and giving the Zoom link (ADR 0011). Payment is strictly online, no cash; in a Dyad the session goes ahead for the family who paid (clinic owner, ADR 0012). Whether an unpaid booking is cancelled automatically at its time is being confirmed with her (`SKILL.md` §16.58).
- **Wants on the site:** vision and mission, inquiry with the concern + phone + email, her story, Parent Coaching and AAC articles, testimonials, RSLP careers tab, patient records and session history, forms, therapist calendar.

## Brand
Logo received 2026-12-02 → `design/brand/logo-original.png`, colors and rules in `design/brand/brand.md`.
Sage teal `#647E7D` (buttons use deep sage `#4A6463`) · Peach `#E9BA84` · Blush `#F0DBD8` · Mist blue `#C7D8DA` · Navy text `#315166`. Logo idea: family inside a house + speech bubbles.
Still needed: logo as SVG or high-res transparent PNG (for the app icon).

## Services offered
The website offers no Play Group Classes and no Socialization Skills & Dyad Speech Therapy in Launch 1 or 2: every session is one patient (ADR 0019, `SKILL.md` §5.30). They can return as a separate, paid feature.

| Service | Ages | Mode |
|---|---|---|
| Parent Coaching Program | 0–5 | Online & Face-to-Face |
| Play Group Classes | 3–5 | In-person (min. 3 children/class) |
| Speech Therapy | 3–12 | Online & Face-to-Face |
| Socialization Skills & Dyad Speech Therapy | 7–15 | Online & Face-to-Face |
| AAC (Augmentative & Alternative Communication) Intervention | All ages — children, adolescents, geriatric/adults (screening required) | Online & Face-to-Face |

Speech Therapy focus areas: vocabulary development, answering questions, story comprehension, problem-solving & inferencing, narrative & conversational skills, grammar development for bilingual children.

## Website scope (decided so far)
- Public site + **booking** + **parent portal** from day one (reference: expressable.com, adapted for PH)
- Nav idea: Home · Services · Meet the Team · How It Works · Fees & FAQs · Book an Assessment
- Compliance: Data Privacy Act (health info = sensitive personal info), RA 11249 (SLP practice) — verify credentials before publishing profiles

## Agent team (main chat + 6 agents, ADR 0008, 2026-12-03)
Current team and flow: `01 Agent Team.md`. Rules: `SKILL.md`.
1. Chief AI (Website Build Lead): the main chat (see `CLAUDE.md`). Also architecture, decision records and releases (`lfh-deploy` skill)
2. UI/UX & Content Designer (incl. page copy and local SEO)
3. Full-Stack Developer (incl. database)
4. Architecture Guardian (reviews every PR)
5. QA & Privacy Reviewer
6. Parent Persona Tester
7. Speech Therapist (SLP) Advisor

### Tech decisions (owner, 2026-12-02)
- Database: **PostgreSQL** (self-hosted, not Supabase)
- Hosting: **Hostinger**, which means a **VPS**, because Hostinger supports PostgreSQL only on VPS plans
- VPS location: **Malaysia** (closest Hostinger VPS region to Manila; fixed after setup)
- Backups: restic (encrypted) → **Backblaze B2**; external paid uptime monitor

### Teleconsult (owner, 2026-12-02)
Online sessions use the **therapist's own Zoom**. **No Zoom integration/API**: the website only stores and sends the meeting link.
- Each therapist has a default Zoom link (set in the staff dashboard); staff can override it per appointment.
- When booking, the parent chooses **Online** or **Face-to-face** (only for services that allow online).
- The link goes to the parent in the confirmation and reminder, and appears in the parent portal as a **"Join session"** button (active from ~15 min before start).
- Only the parent linked to that appointment can see the link, never on public pages.
- **No SMS** (owner, 2026-12-02). Notifications go by **email via Brevo** to every parent, plus push for parents who opt in. Push text and email subjects never carry the Zoom link (they show on lock screens). Whether the email body carries the link or only an "Open in portal" button: open owner question.
- Therapist keeps Zoom's **waiting room + passcode ON**, since a reused personal link could let another family join the wrong session.
- Parent agrees to a **telepractice consent** when booking online (wording `NEEDS SLP APPROVAL`).
- "How to prepare for an online session" help page (device, quiet space, internet, parent present for young kids).
- The website doesn't record sessions.

### PWA: installable mobile app (owner, 2026-12-02)
Parents and staff mostly use phones, so the site is a **Progressive Web App**: installable from the browser to the home screen, opens full-screen like an app. No App Store or Play Store needed.
- **Launch 1:** web app manifest (name, icons, colors), installable, fast repeat visits (cached public pages, images, fonts), friendly **offline page** with the clinic phone number.
- **Launch 2:** **push notifications** for appointment confirmations, reminders and changes. Email (Brevo) is always sent too, so parents who don't install or allow notifications still get everything. No SMS.
- **iPhone:** push works only after the parent **adds the app to the home screen from Safari** (iOS 16.4+), and permission can only be asked after a tap. The site shows a simple "Add to Home Screen" guide for iPhone users.
- **Privacy:** the offline cache holds **public pages only**. Never cache the parent portal, child records, appointment details or Zoom links on the phone. Notification text stays generic ("You have an appointment tomorrow at 3:00 PM"), never the child's name or therapy details, since it shows on lock screens.

### Domain reviewer agents (proposed 2026-12-02; history; the Content & SEO Writer was merged into the Designer on 2026-12-03, ADR 0008)
7. Speech Therapist (SLP) Advisor: clinical wording, service rules, intake questions, RA 11249 title use
8. Parent Persona Tester: walks the preview as several parent types and reports confusion and blockers
9. (optional) Content & Local SEO Writer: English/Filipino copy, Google Business Profile, "speech therapy Manila/Binondo"

Persona agents give early, directional feedback only. Real parents and the real licensed SLP still sign off.

Human approver: lead therapist / clinic owner (services, credentials, fees, clinical wording, booking policy).

## Open questions for the clinic
- Therapist name(s), credentials (PRC license), photos
- Session and program fees (₱), HMO / payment options (assessment fee received; amount kept private until Q42)
- Clinic hours and availability rules; cancellation/reschedule policy
- Logo / brand colors
- Domain name
