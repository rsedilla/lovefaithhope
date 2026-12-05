# Launch 1 public site: clickable mockup (DRAFT)

Date: 2026-12-05 (revised the same day after the Architecture Guardian and Speech Therapist Advisor reviews; see "Review fixes"). Status: draft for the project owner. Nothing here is approved. All people, data and sample answers are made up (`SKILL.md` §1.3). Starts from the home page concept v3 the owner chose (`design/concept-v3-brand/`, left untouched), updated for ADR 0010 (children and adults, provincial families online).

- Mockup: `design/launch-1/mockup.html` (one file, hash router; open `#/pages` for the page list).
- Screens: `design/launch-1/screens/` (67 PNGs; index at the end).
- Rules followed: `SKILL.md` §1, §8.16–8.18, §9.10, §9.13, §13, §14; PRD FR-01 to FR-18.

## Pages and the requirements they cover
| Route | Page | FR |
|---|---|---|
| `#/home` | Home, option A (owner's choice, 2026-12-05) | FR-01, FR-02, FR-08 |
| `#/home-b` | Home, option B (not chosen) | FR-01, FR-02 |
| `#/services` | Services overview, option A (owner's choice, 2026-12-05) | FR-01 |
| `#/services-b` | Services overview, option B (not chosen) | FR-01 |
| `#/svc-coaching`, `#/svc-playgroup`, `#/svc-speech`, `#/svc-dyad`, `#/svc-aac` | The 5 service pages (one template) | FR-01, FR-03, FR-07 |
| `#/team` | Meet the team: empty profile slots only | FR-01, FR-04 |
| `#/how` | How it works | FR-01 |
| `#/fees` | Fees and FAQ: no amounts; fees are emailed after a request, with a "Send a request" button | FR-01, FR-05, `SKILL.md` §14.5, ADR 0013 |
| `#/email-preview` (+ `/before`) | Draft of the automatic confirmation email, in two versions: with the fee list, and before the clinic approves fees (mockup only, not a site page) | FR-10, §8.17, §14.5, §16.64, ADR 0013 |
| `#/contact` | Visit us / Contact: address, phone, Messenger, map placeholder | FR-01, FR-08 |
| `#/privacy` | Privacy notice placeholder | FR-17 |
| `#/prepare` | Prepare for an online session | FR-01, §7 |
| `#/vision`, `#/story`, `#/learn`, `#/article`, `#/testimonials`, `#/careers` | FR-07a pages (testimonials: empty state, FR-06) | FR-07a, FR-06, §14.16, §14.17 |
| `#/request` (+ `/error`, `/sending`, `/sent`, `/failed`, `?svc=aac`) | Request an assessment form and its states | FR-09, FR-10, FR-11, §8.16–8.18 |
| any unknown hash | 404 | FR-01 (site basics) |
| `#/offline` | Offline page | FR-14, §9.10 |
| `#/iphone` | iPhone "Add to Home Screen" guide (sheet over home) | FR-13, §9.13 |

SEO titles and descriptions: FR-15. Pre-rendering: FR-16 (build). Manifest: FR-12 (build). Cookie banner: FR-18 (not drawn; none needed unless analytics are added).

On every page: on phones, a bottom bar with **Request** + **Call** (on the request page it switches to Messenger + Call, so the bar doesn't repeat the form); a Messenger link in the "Questions first?" strip and in the footer (FR-08). On laptops (1200 px and wider), a normal header nav (Services, About us menu, How it works, Fees & FAQ, Learning Center, Contact) with "Request an assessment" as the one primary button. No sidebar. Below 1200 px a Menu button opens the drawer (screen 56).

Launch 1 has no booking, so the primary action everywhere is **"Request an assessment"** instead of "Book an Assessment".

## Options and owner choices
**Owner choices (2026-12-05):** Home **A** (button first) and Services overview **A** (cards). The B options stay in the mockup, labelled "Option B (not chosen)", as a record of what was considered.

### Home
- **A (owner's choice, 2026-12-05):** v3 order. Headline, "Request an assessment", then the trust facts (therapist photo and PRC slot, first visit "Fees emailed after you send a request", Binondo or online), then the FR-02 picker ("Who is this for?" → age → "What's the concern?") lower down. Screens 01–03.
- **B (considered, not chosen):** the picker sits in the first screen and the trust facts move below it. Screens 04–05.
- **Why A, and why not B:** trust facts and the main button stay on the first screen on a 390×844 phone, as in the home page concept v3 the owner chose (`design/concept-v3-brand/notes.md`). On laptop, B pushes the Request button below the fold. A is also the v3 the owner already picked. B suits parents who arrive unsure where to start, so the picker in A is linked from the hero ("Not sure which service?").

### Services overview
- **A (owner's choice, 2026-12-05):** one card per service with an age bar, modes and a link (the same pattern as home). Screens 06–07.
- **B (considered, not chosen):** one shared age chart with mode tags. Screens 08–09.
- **Why A, and why not B:** it reads well on a narrow phone and matches the home page. B is better for comparing ages at a glance on a laptop, but the bars get thin on phones.

Single-design pages (no real choice): everything else.

## Home picker (FR-02)
- Step 1, who: My child / Myself / An adult I care for.
- Step 2 (child only), age: Under 3, 3 to 5, 6 to 12, 13 to 17. The labels are the same as the request form's age options.
- Step 3 (child only), concern: 7 plain options. "Others find their speech hard to understand" and "Has trouble understanding, answering questions or telling stories" are now separate (Advisor P2), and the social option reads "Has trouble playing, taking turns or chatting with others" (P4). The new option uses the same service mapping as the one it was split from. The mapping itself is unchanged and open for the SLP (P6).
- Child results add age notes: "Socialization & Dyad starts at age 7." for 6 to 12, and the 16–17 note for 13 to 17. Under every child result is the "losing words or skills" line.
- Adults go straight to AAC (the only adult service today, §16.45). Result text: "Right now, our service for adults is AAC, which starts with a screening. If you're asking about something else, message us and we'll tell you if we can help." Under it is the exact 911 text.
- The safety texts are typed once, as constants in the mockup's script. Every page reads them from there; there are no hand-typed copies.
  - `ADULT_911`, `REGRESSION` and `MEALS` are `clinical/form-lists-draft.md` lines 27, 29 and 31, word for word.
  - `CHILD_SAFE` is the one named variant: the Advisor's "If your child is losing words or skills…" (S1/S2). It is the `REGRESSION` line reworded for child-only pages (Coaching, Play Group, Speech, Dyad) and the picker's child results.
  - Where each appears:
    - `ADULT_911`: the picker's adult result, the request form, the AAC page and the article.
    - `REGRESSION`: the request form and the AAC page.
    - `MEALS`: the request form, the AAC page, the article and Coaching.
- Results show the matching service cards and "Request an assessment" (with the service pre-filled). Every line here is `NEEDS SLP APPROVAL`.

## Request form (FR-09)
Field order: safety box → error summary (when needed) → Who is the help for? (radios) → Their age (options follow the answer above) → Which service? ("Not sure yet" + 5) → Online / Face-to-face / Either (Online is disabled for Play Group) → Your name → Mobile number (hint "For example, 0917 123 4567.") → Email → Message (optional, 300 characters, "Please don't include medical details, diagnoses or reports") → consent checkbox linking the Privacy notice → **Send request**.

- No concern field and no diagnosis field (§14.12, §16.56).
- Honeypot field (hidden from people and screen readers); no puzzle CAPTCHA (§8.18).
- Under the button: "Sent by email to the clinic. Not stored on this website." (§8.16).
- **States:**
  - Error (45, 49b): "Please check 3 things" summary with links to each field, plus a message on each field.
  - Sending (46): spinner and "Sending your request".
  - Sent (47, 49c): a generic "Request sent". It does not repeat what they typed (§8.17).
  - Failed (48): "Your request wasn't sent", with **Call** and **Messenger** buttons and "Try sending again" (§8.17).
- Errors use dark peach and navy with an icon and words, never red (§13.7).

## Placeholders that need someone's approval
Every one is tagged on the page as it appears below. Nothing tagged is approved.

**NEEDS CLINIC APPROVAL**
- Therapist profiles: name, title, photo, PRC license number, languages, ages served (home trust fact and Meet the team).
- Fees by email (`SKILL.md` §14.5, §16.64, ADR 0013). The website shows no amounts. All of the following are tagged NEEDS CLINIC APPROVAL:
  - the home trust fact "Fees emailed after you send a request";
  - the service "At a glance" line "Emailed to you after you send a request";
  - the Fees card, its "Send a request" button and the "How much does it cost?" FAQ;
  - the How it works and payment FAQ lines;
  - the request form's "We'll email you the next steps; our fees follow by email.";
  - the request sidebar "We email you our fees after you send a request.";
  - the "Sent" screen's "Please check your email for next steps; our fees follow by email."
  - Every one of these lines is true in both email versions (fee list, or "We'll reply with our fees."), so none says the email already contains the fees.
- The email's "AAC screening" fee row is also tagged NEEDS SLP APPROVAL, with the note "§16.29 / booking-rules S19 open: whether the screening is charged separately". The Fees page only says "Fees for the first visit and each service".
- The confirmation email draft (#/email-preview):
  - sender address, subject, reply time, fee rows, units and amounts, and the payment lines;
  - the "We'll reply with our fees." version, used until §16.64 is settled;
  - the footer, which is also tagged COUNSEL.
- HMO.
- Clinic hours and a landmark for directions.
- Reply time after a request ("We usually reply within …").
- The Messenger `m.me` link (the mockup shows an alert instead).
- Using the Gmail address publicly, and for careers.
- Naming provinces or saying the clinic serves the whole country (§16.52). The banner, home lede, contact lede, "Online sessions" card and mission now use neutral wording ("online by Zoom"). The provinces line on home and the vision's "across the Philippines" stay, tagged.
- The "Learning Center" line saying each article is reviewed by the clinic's PRC-licensed SLP before it goes live (§16.57, §16.50).
- The "Bring the whole family" (lola / yaya) line. It is also tagged SLP.
- Payment wording: GCash or bank transfer, pay to confirm (ADR 0011/0012, §16.60). This covers the How it works step, the Payment section, the FAQ, the request sidebar "Pay to confirm" step and the How it works meta.
- Session length and number of sessions: "Sessions are usually 60 minutes. After the first visit, the therapist explains the plan for your child, including how many sessions." This replaces the old "program of 24 sessions" line on How it works and in the Fees FAQ, and is tagged both CLINIC and SLP.
- Cancellation policy, and what happens if the connection drops.
- The clinic owner's story, photo, name and title (Our story).
- The Love / Faith / Hope value texts (Vision and mission).
- Offline page wording.
- Other roles on the careers page.
- Data Protection Officer contact (Privacy).

**NEEDS SLP APPROVAL**
- Every "Who it is for" and "What a session involves" text on the 5 service pages.
- "First visit: Initial Assessment" in the home trust facts (options A and B), §16.29.
- "First step" in every service "At a glance" box: Initial Assessment, or AAC screening for AAC (§16.29 is still open).
- "Most new clients start with an Initial Assessment, so the therapist can help you choose. For AAC, an AAC screening comes first." This is on both services overviews.
- "Parents learn ways to help at home", which replaces "Parent coaching built in" on the home trust band.
- Picker mapping and concern wording.
- The safety texts (adult stroke signs / call 911, child losing skills, choking or coughing at meals). `ADULT_911`, `REGRESSION` and `MEALS` are word for word from `clinical/form-lists-draft.md`. `CHILD_SAFE` is the Advisor's "your child" variant (see "Home picker"). They appear on:
  - the request form, the AAC page and the article: the 911 line plus the meals line;
  - the picker: the 911 line for adults, the losing-skills line for children;
  - Parent Coaching: the losing-skills and meals lines;
  - Play Group, Speech Therapy and Dyad: the losing-skills line.
- "The Initial Assessment is not a test" wording, and the AAC screening wording.
- Caregiver rules: under-7s on #/prepare and the Speech page, each tagged on its own line. Also the new line "Adults joining for AAC may have a family member or carer with them if they wish."
- AAC: "AAC sessions, planned with you after the screening." and "A family member or carer usually joins, if the person wishes."
- "The therapist will tell you if a face-to-face visit is needed." (Fees FAQ, online question).
- Bilingual families FAQ. The source line now reads: "International reference: 'Learning More Than One Language', Communication Health Support Association (with ASHA), helpingyoucommunicate.org."
- Play Group class rules: at least 3 children, "we'll message you at least 2 days before", face-to-face only, and maximum class size.
- Dyad privacy line (Advisor V6 wording). It is also tagged NEEDS CLINIC APPROVAL because §16.30 is open (see "Open questions").
- Vision and mission drafts. The mission now reads "…individualized speech therapy for children, and communication support for children and adults…".
- The sample article "What is AAC?":
  - its "Reviewed by" and "Last reviewed" lines;
  - the new AAC groups: unaided; aided low-tech; aided high-tech;
  - the full sources: the ASHA Practice Portal URL, Millar, Light & Schlosser 2006, and Schlosser & Wendt 2008.
- The hint on the message field.

**NEEDS COUNSEL REVIEW**
- Every privacy notice section (the page is a structure only).
- The consent checkbox label.
- The data line on the careers page.
- Whether and how testimonials may be shown (§16.51). The page shows a neutral empty state only: "No stories to show. We only share real stories from families, with their written permission, and never a child's details." The Testimonials link in the nav and footer may be hidden until §16.51 is decided. That is the owner's call.

Facts used as given in `00 Project Brief.md`:
- Clinic name.
- Address: STP Building, Marquina St. cor. Dasmariñas St., Binondo, Manila.
- Phone: +63 960 842 3741.
- Facebook page.
- The 5 services and their ages.

## slp-content-check result
| Item | Result |
|---|---|
| Claims and outcomes (§1–2 of the check) | PASS. No promises, no "guaranteed", no outcome numbers, no fake reviews or testimonials. The testimonials page is an empty state. |
| Titles and credentials (§3, `SKILL.md` §14.2–14.3) | PASS. No names and no PRC numbers. "Speech-Language Pathologist" / "SLP" appears in these places only: the Meet the team RA 11249 note and its "Are you a Registered Speech-Language Pathologist?" line; the careers page and its title (as the job sought, "Registered Speech-Language Pathologists (RSLP, licensed by the PRC under RA 11249)"); the Learning Center line "reviewed by the clinic's PRC-licensed Speech-Language Pathologist" (tagged CLINIC); the article byline "(the clinic's licensed SLP)" (tagged); and the Team meta. No text calls any named or unnamed staff member an SLP. |
| Red flags and milestones (§4, §14.8) | FLAGGED, tagged. Each safety text is typed once in the script. `ADULT_911`, `REGRESSION` and `MEALS` are word for word from `clinical/form-lists-draft.md`; the one variant is `CHILD_SAFE` (the Advisor's "your child" regression line). It directs people to 911, a doctor or a pediatrician, and carries `NEEDS SLP APPROVAL`. For the SLP to decide: the form-lists meals line says "chokes or coughs during **most** meals", but `SKILL.md` §14.8 and the slp-content-check say "coughing with **every** meal". The mockup uses "most meals" everywhere, as told. |
| Fees (§5, §14.5, ADR 0013) | PASS. No amount anywhere on the site or in the email draft. The draft has placeholders only ("₱ [amount from the clinic]"), with the same list for every family, so it does not repeat what anyone typed (§8.17). |
| Privacy (§6) | PASS for a mockup. The form asks for no diagnosis or medical details, and says the request is emailed and not stored. The legal text waits for counsel. |
| Service rules (§7) | FLAGGED, tagged. Ages come from the project brief. The session-length, program-length, Play Group and caregiver rules are tagged. |
| Names and data (§8) | PASS. Sample form answers are made up. No real families. |
| Language (§9, §13.11) | PASS. English first, one short Taglish greeting ("Kumusta po!") and the illustration speech bubbles. No machine Tagalog. |
| Health-content trust (article) | Layout done: "Reviewed by", "Last reviewed", sources, and links to About, Contact and Privacy. The values are placeholders, tagged. |

**Overall:** nothing clinical is ready to publish until the clinic's licensed SLP approves the tagged items (§14.1). These should go to the Speech Therapist Advisor first.

## SEO: title (60 characters or fewer) and meta description (155 or fewer)
Lengths were checked by script. Titles are on each page as `data-title` in the mockup.

| Page | Title | Meta description |
|---|---|---|
| Home | Speech Therapy in Binondo, Manila & Online \| Love Faith Hope | Speech therapy and parent coaching for children, and AAC for children and adults, face-to-face in Binondo, Manila or online by Zoom. |
| Services | Speech Therapy, Parent Coaching and AAC \| Love Faith Hope | Parent Coaching, Play Group, Speech Therapy, Social Skills and Dyad, and AAC. See ages and online or face-to-face options in Binondo, Manila. |
| Parent Coaching | Parent Coaching for Ages 0 to 5, Online \| Love Faith Hope | Online or face-to-face coaching for parents of children 0 to 5. Learn everyday ways to support your child's talking at home. Binondo, Manila. (`NEEDS SLP APPROVAL`) |
| Play Group | Play Group Classes, Ages 3 to 5, Binondo \| Love Faith Hope | Small play group classes for children 3 to 5 at our Binondo, Manila clinic. Face-to-face only. Ask us about the next class. |
| Speech Therapy | Speech Therapy for Children 3 to 12 \| Love Faith Hope | Speech therapy for children 3 to 12, online by Zoom or face-to-face in Binondo, Manila. Parents learn ways to help at home. (`NEEDS SLP APPROVAL`) |
| Social Skills & Dyad | Social Skills & Dyad Therapy, Ages 7 to 15 \| Love Faith Hope | Social skills and dyad speech therapy for ages 7 to 15, online or face-to-face in Binondo, Manila. Two children practise together with a therapist. |
| AAC | AAC for Children and Adults, Online \| Love Faith Hope | AAC support for children and adults who speak little or have lost speech. Online by Zoom or face-to-face in Binondo, Manila. Screening comes first. |
| Meet the team | Meet Our Therapists \| Love Faith Hope Speech Therapy | Meet the team at Love Faith Hope in Binondo, Manila. Speech-Language Pathologist profiles show the PRC license number once checked. |
| How it works | How It Works: Request to First Session \| Love Faith Hope | From your request to the first session: we call or email you, agree a time for the Initial Assessment, and you pay by GCash or bank transfer. (`NEEDS CLINIC APPROVAL`, payment wording, §16.60) |
| Fees & FAQ | Fees and FAQ \| Love Faith Hope Speech Therapy, Manila | Fees are emailed after you send a request. Answers about online sessions, the first visit, payment by GCash or bank transfer, and languages. (`NEEDS CLINIC APPROVAL`) |
| Email preview | Confirmation email draft (mockup) | none (mockup only, not a site page) |
| Contact | Visit Us in Binondo, Manila \| Love Faith Hope Speech Therapy | Visit Love Faith Hope at STP Building, Marquina St. cor. Dasmariñas St., Binondo, Manila. Call +63 960 842 3741 or message us on Messenger. |
| Privacy | Privacy Notice \| Love Faith Hope Speech Therapy | How Love Faith Hope Speech Therapy collects, uses and protects your personal information under the Philippine Data Privacy Act. |
| Prepare online | Preparing for Online Speech Therapy \| Love Faith Hope | Getting ready for an online speech therapy session: device, quiet space, a stable connection, and what to have nearby. Simple steps for families. |
| Vision and mission | Our Vision and Mission \| Love Faith Hope Speech Therapy | The vision and mission of Love Faith Hope Speech Therapy: training parents and empowering families in Binondo, Manila and online. |
| Our story | Our Story: Why We Focus on Parent Coaching \| Love Faith Hope | Why Love Faith Hope Speech Therapy puts parent coaching at the center of speech therapy, in Binondo, Manila and online. |
| Learning Center | Learning Center: Parent Coaching and AAC \| Love Faith Hope | Short articles for families on parent coaching, AAC and everyday communication, from Love Faith Hope Speech Therapy. |
| Article (sample) | What Is AAC? A Short Guide for Families \| Love Faith Hope | What AAC means, who it can help, and how families can start. A short guide from Love Faith Hope Speech Therapy. |
| Testimonials | Family Stories \| Love Faith Hope Speech Therapy | Family stories about Love Faith Hope Speech Therapy, shared only with written permission. (Set `noindex` while the page is empty.) |
| Join our team | Speech-Language Pathologist Jobs in Manila \| Love Faith Hope | Join Love Faith Hope Speech Therapy in Binondo, Manila. We welcome PRC-registered speech-language pathologists. Send your CV by email. |
| Request | Request an Assessment \| Love Faith Hope Speech Therapy | Request an assessment for your child or an adult family member. Tell us who needs help and we will reply by phone or email. No payment needed now. |
| 404 | Page Not Found \| Love Faith Hope Speech Therapy | none (`noindex`) |
| Offline | You're Offline \| Love Faith Hope | none (`noindex`, never in the sitemap) |

Structured data (`MedicalClinic`, and `Person` once a therapist is approved) goes to `content/seo/schema/` in the spec round, not here.

## Accessibility notes (WCAG 2.2 AA, `SKILL.md` §13)
**Page structure**
- "Skip to main content" is the first Tab stop.
- Landmarks: `header`, `nav` (labelled), `main`, `footer`.
- One `h1` per page, and focus moves to it on each page change.
- The current page is marked with `aria-current="page"`, and the active nav item also has an underline, so colour is not the only cue.

**Menus and the sheet**
- The About us menu, the phone drawer and the iPhone sheet use `aria-expanded`.
- Escape closes them, and focus goes back to the button that opened them.
- The sheet has a labelled Close button and a "Not now" button.

**Form**
- Every field has a visible label. Hints and errors are tied to the field with `aria-describedby`, and fields with errors get `aria-invalid`.
- The error summary gets focus and links to each field.
- The phone field uses `inputmode="tel"` and `autocomplete="tel"`; name and email have `autocomplete` too. Paste works everywhere.
- The honeypot is `aria-hidden` and has `tabindex="-1"`.

**Targets and type**
- Targets are at least 44×44 px (§13.4). Radios and the checkbox sit in full-width 52 px rows, and the bottom bar buttons are 52 px. Error-summary links and footer links are now 44 px tall (measured: 44 and 44).
- All reading and body text is 16 px or larger, with line-height 1.5 or more. This covers the banner, hero sub-line, trust facts, picker notes, address lines, hints, errors, article cards, byline, sources, footer, breadcrumbs, the inline notes on Fees / Learning Center / Careers / Offline, the radio sub-labels and the "At a glance" labels.
- Below 16 px remain only short labels that are not reading text: the mode tags (14 px), approval flags (12.5 px), article topic labels (14 px), age-bar axis numbers (12.5–13 px), the drawer group headings (14 px), the logo tagline "Speech Therapy e-Clinic" (13 px), the map placeholder labels (12–13 px), the picker step numerals in the peach circles (15 px), and the mockup-only option banner.

**Colour and status**
- Colours come only from the brand's safe pairs (navy on white or cream, deep sage buttons with white text, peach-ink on peach-50 for tags).
- Status always shows an icon plus a word (tags, error summary, sent and failed boxes). Nothing red, and no colour judges a child.

**Motion**
- `prefers-reduced-motion` turns off the spinner animation and smooth scrolling.

**Still to check on the build**
- Real keyboard Tab through every page (my checks used script focus).
- 200% zoom and 320 px reflow.
- NVDA / TalkBack reading the picker and the error summary.
- Real contrast of the final logo file.

## What the developer rebuilds (Next.js web, NestJS API)
**Routes and data**
- One static route per page (`/`, `/services`, `/services/[slug]`, `/team`, `/how-it-works`, `/fees`, `/contact`, `/privacy`, `/prepare-online`, `/about/vision`, `/about/story`, `/learn`, `/learn/[slug]`, `/testimonials`, `/careers`, `/request`, `not-found`, `/offline`) instead of the hash router.
- Titles and descriptions come from the table above (later `content/seo/meta.csv`).
- Build the 5 service pages from one data file (ages, modes, first step, tags), not 5 hand-made pages.
- The picker reads the same data. Its result is a link to `/request?service=…`.

**Design tokens and assets**
- Put the colours, radii and type in Tailwind `@theme`, from `design/brand/brand.md`.
- Self-host Quicksand and Lexend. The mockup uses Google Fonts only for preview.
- Use the real logo file (`design/brand/logo-original.png` or an SVG of it). Over http the mockup shows the official PNG; the inline SVG is only a fallback.

**Request form**
- The form posts to a NestJS endpoint under `/api/v1` (`SKILL.md` §2.1, §2.6), throttled per ADR 0002. It emails the clinic through Brevo, and nothing is stored (§8.16). It is not a Next.js API route.
- Add the honeypot and the limit of 5 per hour per IP (§8.18), server-side checks that match the client checks, and the generic sent and failed states.
- The email to the parent is generic and does not repeat what they typed. On failure, show phone and Messenger (§8.17).

**Confirmation email and fees (`SKILL.md` §14.5, §16.64, ADR 0013)**
- Build it from the #/email-preview draft. Keep the subject generic ("We received your request - Love Faith Hope") and the greeting generic ("Hello,"). Never include the family's name, the service they picked, the age or the message text.
- The fee list is the same for every family: every row, whatever service was chosen.
- The list comes from a server-side setting. It is never in the code repository, a public page or a log. Where it lives, who may change it and how changes are logged is the developer's design, reviewed by the Architecture Guardian.
- **Launch 1 writes nothing to the database (§8.16).** The Launch 1 API reads the fee setting at send time and sends the confirmation straight through the Mailer. There is no outbox in Launch 1.
- **The outbox rule starts in Launch 2.** Once confirmations go through the Launch 2 outbox, the fee amounts must not be in its payload.
- **Who changes the setting in Launch 1:** the developer or an admin, on the server. There are no staff logins in Launch 1 (§3.1). A clinic-editable setting comes only with Launch 2 staff accounts.
- **Site text is true in both states.** The public pages are a static export (§2.3, §2.5) and never read the fee setting. Every line on them ("We email you our fees after you send a request", "our fees follow by email") stays true whether the email carries the fee list or the "We'll reply with our fees." version. If the wording ever needs to differ, use an optional build-time yes/no flag (no amounts) and publish the change with a rebuild.
- While the setting is empty, or before §16.64 is approved, send the "We'll reply with our fees." version, with no amounts.
- Tests (ADR 0013 follow-ups):
  - the same fee list whatever service was chosen;
  - no fee list while the setting is empty;
  - no fee amount in logs (and, from Launch 2, none in the outbox payload).
- The "Sent" screen and the email both give the clinic phone and Messenger link, in case the email doesn't arrive.
- The "see the draft confirmation email" link on the Sent screen is mockup-only. Do not build it.

**PWA (§9)**
- The offline page goes in the service worker allow-list (§9.10).
- Its "Saved pages you can still open" list is built from the same single list of public pages the service worker caches (§9.5), not typed by hand.
- Show the iPhone guide only in iOS Safari, when the site is not installed, after a tap, and never twice in a row (§9.13).
- The footer's "Add to Home Screen" link shows only in iOS Safari when the site is not installed (§9.13). Elsewhere it is not rendered. The mockup shows it always, for review.

**Messenger and phone**
- Messenger links use the clinic's real `m.me` address once it's approved.
- `tel:` links use the brief's number.

**Mockup-only**
- The "Design option" banners, the `#/pages` index, the draft footer line and the alert on the Messenger link are for review only. Do not build them.

## Caveats
**How the screens were made**
- All 61 screens were retaken over http from the local preview server (`http://127.0.0.1:8770/launch-1/mockup.html`), straight from the file, with no live patches. They show the official logo PNG (it loaded at its full 389 px width in the header and footer).
- An error listener stayed empty on every route, and the router ran on every route, so the inline script has no errors. The only helpers added in the browser were a hidden scrollbar and a route-jump function for the captures.
- Tall phone captures (`full`) are taken by making the window as tall as the page, so the sticky bottom bar sits at the end.

**Screens that do not match the file exactly**
- None.

## Open questions
- **§16.45:** adults get AAC only for now. Should the adult path offer anything else (for example, speech after a stroke)?
- **§16.50:** who writes and who publishes Learning Center articles?
- **§16.51:** testimonials. Are they allowed at all, and with what consent?
- **§16.52:** may we name provinces or say "nationwide"?
- **§16.56:** the request form has no concern field. Confirm that is what the clinic wants.
- **Messenger:** the real `m.me` link.
- **Email:** a domain email (instead of Gmail) for the site and careers?
- **Reply time** to promise after a request.
- **Clinic hours and a landmark** for directions.
- ~~Home and services options~~: closed. The owner chose A for both on 2026-12-05.
- **Testimonials link:** hide it in the nav and footer until §16.51 is decided?
- **Meals line:** "most meals" (form-lists) or "every meal" (§14.8, slp-content-check)? For the SLP.

- **§16.30, what one Dyad family can see of the other:** the Dyad privacy line ("The two children meet, so they may learn each other's first names… both families join the same Zoom meeting and can see and hear each other") answers a question that is still open. It is tagged NEEDS SLP APPROVAL and NEEDS CLINIC APPROVAL, with a §16.30 note on the page. The developer must not treat this line as settling what one Dyad family can see in the portal, the API or notifications. §8.12 and the API permission cases 2 and 15 still apply until §16.30 is decided.

**Left unchanged on purpose: decisions for the clinic SLP (and counsel where named)**
- **K1:** replacing the optional Message box (counsel + clinic, §16.56).
- **A1:** the "not a test" wording for the Initial Assessment and AAC screening.
- **S4:** a choking-emergency line (what to do if someone is choking now).
- **P3:** whether the picker needs concerns for speech sounds and stuttering.
- **P6:** the picker's concern-to-service mapping.
- **V1, V3:** the "What a session involves" descriptions.
- **V2:** the evidence line in the article ("Research suggests AAC does not stop people from developing speech…").
- **R3, R4:** the page and service titles.

## Review fixes (2026-12-05)
**Architecture Guardian** (FAIL: 2 High, 3 Medium, 8 Low). All items fixed:
- **H1:** new tags on the "First step", services-overview, Play Group 2-day, caregiver and trust-band lines.
- **H2:** credential wording fixed in the Team, Learning Center and Article metas and the Learning Center lede.
- **M1:** provinces / nationwide wording.
- **M2:** the form goes to a NestJS `/api/v1` endpoint.
- **M3:** 16 px text.
- **L1:** 44 px targets.
- **L2:** the Dyad age-7 note.
- **L3:** one safety text.
- **L4:** payment tags.
- **L5:** testimonials wording.
- **L6:** developer notes for the iOS link and the offline list.
- **L7:** v3 cited instead of §13.
- **L8:** caveats updated.

**Speech Therapist Advisor:**
- Applied: S1, S2, S3, A4, A5, C2, C3, P2, P4, P5, P8, V6, G1, G3, B1, M1, L4, L5, L6, K3 (Home meta and Services title) and R5 (the credentials row above).
- Not applied, listed as open above: K1, A1, S4, P3, P6, V1, V2, V3, R3, R4.

## Screens index (`design/launch-1/screens/`)
Phone screens are 390×844 unless the name says `full`. Laptop screens are 1280×800.

| No. | Phone | Laptop |
|---|---|---|
| 01–03 | Home A: full page, first screen, picker in use | 02 Home A |
| 04–05 | 04 Home B | 05 Home B |
| 06–09 | 06 Services A, 08 Services B | 07 Services A, 09 Services B |
| 10–19 | 10 Coaching, 12 Play Group, 14 Speech, 16 Dyad, 18 and 18b AAC (18b full) | 11, 13, 15, 17, 19 |
| 20–21 | 20 Meet the team | 21 |
| 22–23 | 22 How it works | 23 |
| 24–25 | 24 Fees & FAQ | 25 |
| 26–27 | 26 Contact | 27 |
| 28–29 | 28 Privacy | 29 |
| 30–31 | 30 Prepare online | 31 |
| 32–33 | 32 Vision and mission | 33 |
| 34–35 | 34 Our story | 35 |
| 36–37 | 36 Learning Center | 37 |
| 38–39 | 38 Article | 39 |
| 40–41 | 40 Testimonials (empty) | 41 |
| 42–43 | 42 Join our team | 43 |
| 44–49 | 44 and 44b Request form (44b full), 45 Errors (full), 46 Sending, 47 Sent, 48 Send failed | 49 Form, 49b Errors, 49c Sent |
| 50–51 | 50 404 | 51 |
| 52–53 | 52 Offline | 53 |
| 54–55 | 54 iPhone Add to Home Screen | 55 |
| 56 | 56 Phone menu open | none |
| 57–60 | 57 Email with the fee list (full), 57b the same email's first screen, 58 Email before the clinic approves fees (full) | 59 and 59b Email with the fee list (59b full), 60 Email before approval |
