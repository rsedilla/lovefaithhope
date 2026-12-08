# Next four staff screens: how real products do it

Research done 2026-12-08 by the UI/UX & Content Designer, before drawing the screens, as research first requires (ADR 0021; the brief cites it as `SKILL.md` §13.14, which this branch's `SKILL.md` does not have yet, see `notes.md` §9). It covers:
- Clients;
- Session history;
- Availability and time off, with her default Zoom link;
- Emails that didn't send.

- **Method:** web searches, then the summaries of the products' own help-centre and developer pages. Only public pages: no sign-ups, trials, log-ins or forms.
- **Limits:** The shared Playwright browser was in use by another session, so no page was opened in a browser and **no reference screenshots were taken**. `design/staff-dashboard/research/` stays empty. The descriptions come from help pages and may differ from what the apps show inside.
- **Patterns only (`SKILL.md` §13.13).** No text, images, colours or logos are taken from these products.

## Short answer

| Screen | What most products do | What we take | What we leave out |
|---|---|---|---|
| Clients | One searchable list. Each client has a profile page with tabs: overview, appointments, billing, documents. | The list with one search box, and a short client page: profile, parents, upcoming sessions, recent history. | Search by phone number, notes, documents, billing tabs, and a feed of activity. |
| Session history | Attendance is set on each appointment ("arrived", "did not arrive", "no-show"). Missed sessions show up in a report, and each client's appointments show in a tab. | One list of past sessions, newest first, with **"To record"** at the top. The client page shows the same list for that client. | Red/green or "shirt" colour codes for attendance, no-show fees, and counting no-shows on the profile. |
| Availability and time off | Weekly hours as a list of days with time ranges, plus **date overrides or blocks** for time off. Telehealth tools keep one default video link per clinician. | Days as a list, each opening its own small form; time off as a separate list with "Add time off"; the Zoom link shown as **host only**, with Test and Change. | A drag-and-drop week grid, free-text reasons for time off, and showing the full link. |
| Emails that didn't send | Email services show a log per message, with the event (bounced, blocked) and the reason. Practice tools tag the client ("bounced") and tell staff to call and check the address. | One short list: family, kind of email, time, reason in plain words, and a way to call. | The email's content, "resend", open/click data and a per-message log view. |

---

## 1. Clients

| Product | How the client list and profile work | Source |
|---|---|---|
| SimplePractice (therapy practices, US) | "Clients" is a left-menu item. The list sorts by first or last name. On mobile there's a Clients tab with search. Search also matches phone numbers. Inactive clients are on a separate list. | [Clients and contacts list](https://support.simplepractice.com/hc/en-us/articles/42095477577357-Navigating-the-clients-and-contacts-list) |
| SimplePractice: client page | Opens on an **Overview** timeline of appointments and documents. A side column links to **upcoming appointments** and billing. Billing has its own tab. | [Client overview](https://support.simplepractice.com/hc/en-us/articles/5357432054541) |
| Jane App (clinics) | A Patients tab lists every patient. Each profile has a small dashboard (total bookings, upcoming, no-shows, time since last visit) that opens the **Appointments** tab, which has filters. Practitioners with limited rights see only patients they have an appointment with. | [Patients tab](https://jane.app/guide/the-patients-tab-a-snapshot-of-your-full-patient-list), [Profile dashboard](https://jane.app/guide/patient-profile-dashboard) |
| Cliniko (clinics, AU) | The patient profile has a History view that can be filtered to appointments. Missed and cancelled appointments are in a separate report. | [Missed appointments](https://help.cliniko.com/en/articles/1782604-see-cancelled-and-missed-appointments) |
| Baymard Institute (list research, for comparison) | Shows which filters are on, so people know why the list is short. | [Product list research](https://baymard.com/research-articles/ecommerce-product-lists-report-and-benchmark) |

**Common practice**
1. One list with one search box. Sorted by name. Active and inactive clients are kept apart.
2. A client page that shows **upcoming appointments** near the top and past ones in a list or tab.
3. Practitioner access limited to their own clients (Jane). Ours follows `SKILL.md` §4.2. She is the only staff user (§4.23).

**What fits a one-person Philippine clinic**
- She has tens of clients, not thousands, so **one search box by name is enough**. It matches the child's or the parent's name, because she often knows the family by the parent ("Ben's boy"). No filters panel.
- **"Next session" on every row**, so the list also answers "when do I see them next".
- The client page stays short:
  - profile (name, preferred name, birth date and age, status);
  - linked parents;
  - upcoming sessions;
  - "Sessions so far", then the last few sessions with "See all".
- Parent phone numbers stay behind "Show phone number", which writes an access-log row (DM `guardian_contact()`). That is the pattern already used on the AAC and session screens.

**What to avoid**
- **Search by phone number** (SimplePractice). `lfh_app` has no read right on phone columns (DM F10). Searching them would read every family's number without a log row.
- **Notes, documents, a timeline or billing tabs.** Notes and documents wait for §16.49, and §10.10 forbids them today. Fees stay out (§14.5).
- A dashboard of no-show counts on the profile (Jane). A count like that turns attendance into a judgement about a family (§1.7, §13.5).

## 2. Session history

| Product | How attendance is recorded and shown | Source |
|---|---|---|
| Cliniko | A "Did not arrive" button in the appointment pop-up. The calendar marks it with a coloured icon (red for did not arrive, blue for arrived). A Missed appointments report lists them with the cancel reason. | [Recording no-shows](https://help.cliniko.com/en/articles/1161832-recording-no-shows), [Symbols](https://help.cliniko.com/en/articles/1023901-a-guide-to-the-symbols-on-appointments) |
| SimplePractice | Each appointment has a status (for example "Show", "No show", "Late cancel") changed from the appointment. | [Change an appointment status](https://support.simplepractice.com/hc/en-us/articles/360018410872-How-to-change-an-appointment-status) |
| Practice Better | No-show is set from the bookings list, the calendar or the client record. In groups it is per attendee. It can trigger a fee automatically. | [No-shows](https://help.practicebetter.io/hc/en-us/articles/360031176471), [Auto-invoice no-shows](https://help.practicebetter.io/hc/en-us/articles/31254491948571-Release-Notes-11-25-2024-Automatically-invoice-no-show-sessions) |
| Jane App | Past and upcoming visits are in the profile's Appointments tab, and no-shows are counted on the profile dashboard. | [Profile dashboard](https://jane.app/guide/patient-profile-dashboard) |
| WellnessLiving (fitness and wellness, for comparison) | Each client's attendance history uses a short list of statuses (attended, early or late cancel, no-show, booked). | [Attendance history](https://intercom.help/wellnessliving-kb/en/articles/9824379-view-a-client-s-attendance-history) |

**Common practice**
1. Attendance is recorded **on the appointment**, usually soon after it ends, with one or two taps.
2. A **per-client list** of past appointments, plus a **cross-client view** (Cliniko's report) for catching up.
3. A short, fixed set of statuses.

**What fits her**
- She records each session herself (number, date, attended or not, `SKILL.md` §5.28). Nobody at a front desk does it for her.
- So the cross-client page leads with **"To record"**: sessions that ended but have no attendance yet. Below it are past sessions, newest first, grouped by month.
- Each row: session number, date, client, service, mode, attendance. The client page shows the same list for one client.
- Two plain words, **"Attended"** and **"Didn't attend"**. Both use the same neutral token, told apart by icon and word (§1.7, §13.5, §13.6).
- The session number is suggested (the last one plus one) and she can change it. How numbering works is open (§16.46).

**What to avoid**
- Red/blue or green/red attendance colours (Cliniko's icons). §13.5 names attendance and no-shows.
- The word "no-show" on her screen. It reads as blame. "Didn't attend" says the same thing without judging (§14.11).
- Automatic no-show fees (Practice Better). The site takes no payment (§5.22), and fees are the clinic's to set.
- A notes box on the session (§16.49).

## 3. Availability and time off, with her Zoom link

| Product | Weekly hours | One-off time off | Source |
|---|---|---|---|
| Calendly | "Weekly hours" in a list view: each day has its time ranges and repeats every week. | "Date-specific hours" change or remove hours on chosen dates. The mobile app splits **Hours** and **Overrides** into two tabs. | [Set your availability](https://calendly.com/help/how-to-set-your-availability), [On mobile](https://help.calendly.com/hc/en-us/articles/14075826341015) |
| Acuity Scheduling | Regular weekly hours as ranges or start times. | "Block off time", which can repeat weekly with an end date. Temporary hours override regular ones. | [Block off time](https://help.acuityscheduling.com/hc/articles/16676868579853), [Repeating hours](https://help.acuityscheduling.com/hc/articles/16676880363277) |
| Google Calendar | "Working hours", set per day, recurring weekly only. | "Out of office" events decline meetings in that time. | [Working hours](https://support.google.com/calendar/answer/7638168), [Out of office (2018)](https://workspaceupdates.googleblog.com/2018/06/better-manage-your-work-and-personal_27.html) |
| Cliniko | A schedule per practitioner that can change **from a future date**. | "Unavailable blocks" with clinic-defined types (a fixed list), which can repeat for holidays. | [Time off](https://help.cliniko.com/en/articles/1023892-scheduling-time-off), [Change from a future date](https://help.cliniko.com/en/articles/8835402-changing-your-schedule-from-a-future-date) |

**Default video link**

| Product | How the clinician's link is set | Source |
|---|---|---|
| Practice Better, Healthie, Zanda | One account-wide setting makes Zoom the telehealth default. The link is added to each appointment automatically. | [Practice Better](https://help.practicebetter.io/hc/en-us/articles/360029008332-Using-Zoom-for-Telehealth), [Healthie](https://help.gethealthie.com/article/883-zoom-default-all-telehealth-calls-to-use-zoom), [Zanda](https://support.zandahealth.com/enable-zoom-telehealth-calls-on-appointments-automatically) |
| SimplePractice | Uses its own video rooms, with a unique link per appointment, so there is no default-link field. | [Telehealth FAQs](https://support.simplepractice.com/hc/en-us/articles/360002997731-Telehealth-FAQs) |
| Health and university IT guidance on Zoom | A fixed personal meeting link is the main risk. Keep the **waiting room** and a **passcode** on, and admit people one by one. | [Zoom for Healthcare checklist (Horizon NB)](https://hpspub.gnb.ca/CC/VCC/Documents/Zoom%20for%20Healthcare%20-%20%20Security%20Best%20Practices%20Infographic.pdf), [UCSF](https://it.ucsf.edu/how-to/recommended-security-settings-zoom) |

**Common practice**
1. Weekly hours as **a list of seven days**, each with one or more ranges. An unused day reads "Unavailable" or similar.
2. Time off as **separate date overrides or blocks**, not by editing the weekly hours.
3. A schedule change that **starts from a date** (Cliniko), so past weeks stay as they were.
4. Integrations set one default link. Tools without an integration (ours, §1.5) store a link the clinician pastes in.

**What fits her**
- **Weekly hours:** seven rows that read like a sentence ("9:00 AM to 12:00 PM, 1:00 to 6:00 PM, online and face-to-face"). Each row opens one small form for that day.
  - The data model already allows more than one range a day, online and face-to-face per range, and a start date (DM 1.5).
  - The form says families book only inside these hours and she can still book outside them (§5.14).
- **Time off:** a list of what's coming, with "Add time off". The type is picked from a short list (leave, training, holiday, other) and there is no free-text reason (DM 1.5). If sessions are already booked in that time, the form lists them, as §6.13 requires.
- **Zoom link:**
  - Shown as "zoom.us" only, with **Test link** (opens it) and **Change link** (a form that starts empty, so the old link is never printed on the screen).
  - The form warns when the host isn't zoom.us (§16.16) and reminds her that the waiting room and passcode stay on (§7.15). That matches the Zoom guidance above.

**What to avoid**
- **A drag-to-paint week grid.** Hard to use on a phone, and a list does the same job in fewer taps.
- **Free-text time-off reasons** (DM 1.5 forbids them, and leave reasons can be health details).
- **Showing the full link** or putting it in the page title or a list (§7.8). The change log keeps host plus fingerprint only (§7.11), and the screen says the same.
- Auto-declining or auto-cancelling booked sessions when time off is added (Google's out of office). §6.13 only warns. What happens to those families is open (O14).

## 4. Emails that didn't send

| Product | What staff see when an email fails | Source |
|---|---|---|
| Brevo (our email service) | Events per message: soft bounce (temporary, retried), hard bounce (permanent: address doesn't exist), blocked, invalid email. An address can be blocked after a hard bounce, a spam complaint or an admin block. | [Soft and hard bounces](https://help.brevo.com/hc/en-us/articles/209435165), [Transactional webhooks](https://developers.brevo.com/docs/transactional-webhooks), [Blocked contacts](https://developers.brevo.com/reference/get-transac-blocked-contacts.md) |
| Mailchimp Transactional | An Activity page searchable by address and filterable by bounce type. A bounced address goes on a deny list, and later sends to it are rejected. Rejected messages have no stored content and can't be resent. | [Activity reports](https://mailchimp.com/developer/transactional/docs/activity-reports/), [Outbound email](https://mailchimp.com/developer/transactional/docs/outbound-email/) |
| Jane App | A **"bounced" tag on the patient's profile** and in the message log. A suppressed address needs support to clear it. The help page for missed reminders starts from "check the address". | [Why an email says bounced](https://jane.app/guide/why-does-my-patient-or-client-s-email-say-bounced), [Reminder not received](https://jane.app/guide/my-patient-or-client-didn-t-get-their-email-reminder-a-troubleshooting-guide) |
| SimplePractice | A **Sent emails report** with delivery status, and reminder statuses (for example undelivered, failed) on the appointment. | [Reminder statuses](https://support.simplepractice.com/hc/en-us/articles/42052586934925-Understanding-appointment-reminder-statuses), [Sent emails report (per search summary)](https://support.simplepractice.com/hc/en-us/articles/10867004750861) |
| Halaxy, WriteUpp (practice tools) | The send status of each reminder, and a help page for "an email failed to send" that ends with **call the client and check the address**. | [Halaxy](https://support.halaxy.com/hc/en-au/articles/6033481041295), [WriteUpp](https://help.writeupp.com/en/article/an-email-failed-to-send-what-do-i-do-5uvcrk) |

**Common practice**
1. Email services show **a log per message**. Practice tools turn it into **a flag on the client** plus "call them and check the address".
2. Reasons are short codes (hard bounce, soft bounce, blocked), often too technical for a clinician.
3. Resending to a bounced or blocked address doesn't work; the address must change first.

**What fits her**
- One short list, newest first. Each row has:
  - the **family** (parent's name and the address that failed);
  - the **kind of email** (reminder, booking confirmed, time changed, sign-up code);
  - **when** it failed;
  - the **reason in plain words**, as a tag (Bounced or Blocked) plus one sentence ("This address doesn't exist.").
- The way to act is **a phone call** (`SKILL.md` §1.4: no SMS):
  - "Show phone number" writes an access-log row.
  - On a phone the number becomes a **Call** link.
  - On a laptop she reads the number and dials from her phone.
- Option B adds **the session's date and time** and sorts soonest first, so she calls the family whose session is closest. That serves her goal ("call before a no-show"), but §8.15 lists only family, kind, time and reason, so it is a question for the owner (O11).

**What to avoid**
- **The email's content, subject, preview or payload**, and any child detail (§8.8–8.10, §8.15, §15.7). So no "view message" link like the email services have.
- **A "Resend" button.** It fails while the address is still flagged. A second send of a code email would also go against §15.9.
- **Open or click data.** Tracking is off (§8.13).
- **"Copy phone number".** The clipboard can keep it after she is done (clipboard history, keyboard apps). That goes against the spirit of §1.6. "Call" on a phone does the job without leaving a copy.
- Brevo's technical codes on screen. They map to plain words, and the developer confirms the mapping (notes §9).

## 5. Checks
- Every claim above comes from the linked public pages (search summaries). Nothing was copied.
- Not checked: how these products look inside the apps (no log-ins), and the exact meaning of Brevo's `blocked` event. The search found only indirect evidence (an address on Brevo's blocklist). The developer confirms it from a real webhook payload.
- No reference screenshots exist (browser in use by another session).
