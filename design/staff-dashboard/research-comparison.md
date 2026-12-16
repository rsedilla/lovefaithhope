# Clinic owner's dashboard: how real products do it

Research done 2026-12-08 by the UI/UX & Content Designer, for owner questions O1 (Home, already picked: A "Today"), O2 (menu) and O3 (phone order) in `design/staff-dashboard/notes.md` §3.

- **Method:** Google searches, then the products' own help-centre pages, release notes and app-store listings. Public pages only. No sign-ups, trials, log-ins or forms.
- **Screenshots:** none could be saved this time. The shared Playwright browser was held by another session for the whole task, so `design/staff-dashboard/research/` is still empty. See "What could not be checked".
- **Patterns only (`SKILL.md` §13.13).** Nothing here is meant to be copied: no text, images, colours or logos from these products.
- The descriptions come from public help pages. Some products may look different inside the app.

## Short answer

| Question | Recommendation | How sure |
|---|---|---|
| O1 Home | **Keep Home A ("Today").** Most products open on the clinician's own day, and the better ones add a short "what needs you" summary. Make two small changes (below). | High |
| O2 Menu | **A: one item per queue, each with a count.** Most products give each kind of request its own place with its own count. | Medium-high |
| O3 Phone order | **Change it: her next session first, as one short card, then "Needs you".** Keep "Needs you" short enough that both fit on the first screen. | Medium-high |

This changes one part of my earlier recommendation. On a phone, the mockup now shows "Needs you" first, and the research points to the next session first. The rest of Home A stays as it is. **The mockup is not edited yet. The owner decides first.**

---

## 1. Home: what each product shows first

| Product | What the home / "today" screen shows | Where waiting items appear | Source |
|---|---|---|---|
| **TherapyNotes** (therapy practices, US) | A home page with a short **"My To-Do Summary"**. Since Nov 2023 it replaced the full to-do list "to keep the home page concise". Each category shows a count and opens the page where you do the work. **Empty categories are hidden.** | Booking requests from the client portal appear as a to-do item ("Confirm appointment requests") and on an Appointment Requests page under Scheduling. | [My To-Do Summary](https://blog.therapynotes.com/whats-new-my-to-do-summary) · [Approve or deny portal requests](https://support.therapynotes.com/article/108-how-to-approve-or-deny-client-portal-appointment-requests) |
| **Zanda** (was Power Diary; AU/UK) | **"Daily Focus"**, "a practitioner's view of the day". It opens on today with two tabs, **Appointments** (in time order, which come first) and **Your tasks** (grouped as Overdue, Today, This week). Picking a session shows its details on the right, with quick actions (Start telehealth, Invoice, Message). It is built for phone use between visits. | Tasks only. Unpaid invoices and online bookings are not on this screen; there is a separate Practice Dashboard for figures. | [Daily Focus](https://zandahealth.com/support/getting-started-with-zanda/use-daily-focus-to-manage-your-appointments-tasks-and-client-context/) · [Practice dashboard](https://support.zandahealth.com/utilising-your-practice-dashboard) |
| **TherapyAppointment** (therapy practices, US) | A Home dashboard. Panel 1, top left, is **Today's Appointments**, with telehealth launched from there. Then come panels for things that need action: charting tasks, unconfirmed appointments, new clients and insurance problems. Colour flags what "needs immediate action". | One panel per kind of work, beside the day. | [Dashboard](https://support.therapyappointment.com/article/229-dashboard) |
| **Jane App** (clinics, CA/US/UK) | Practitioners land on **their own Day schedule** ("Day tab"). Front-desk staff land on a "Staff Today" view instead. | A notification bell gathers schedule changes, wait-list adds, intake forms and tasks. Approval-first booking is done by "Contact to Book" (the patient phones in). | [Using Jane on a smartphone](https://jane.app/guide/using-jane-on-a-smartphone) · [Notification Center](https://jane.app/guide/which-notifications-can-staff-receive-in-the-notification-center) · [Contact to Book](https://jane.app/guide/contact-to-book) |
| **SimplePractice** (therapy practices, US) | The **calendar** is the working home (Today button, day list on mobile). The Analytics "Dashboard" is a separate money view, and clinicians can't see it by default. | **Requests** has its own item in the left menu (accept, decline, reschedule). **Notifications** has its own item with a red unread count. On mobile there is a bell tab and, since Dec 2025, a Tasks tab. | [Navigating your calendar](https://support.simplepractice.com/hc/en-us/articles/207625726-Navigating-your-calendar) · [Managing appointment requests](https://support.simplepractice.com/hc/en-us/articles/41929603998605-Managing-appointment-requests) · [iOS app](https://apps.apple.com/us/app/simplepractice-for-clinicians/id738207604) |
| **Cliniko** (clinics, AU) | The **appointment calendar**, which switches between "today's appointments for yourself" and the whole practice. On phones it is the same web app (Add to Home Screen). | Online bookings go straight into the diary with no approval queue, so there is nothing waiting to show. | [Booking & scheduling](https://cliniko.com/tour/appointments) · [Cliniko on a mobile device](https://help.cliniko.com/en/articles/1141545-access-cliniko-on-a-mobile-device) |
| **Fusion by Ensora** (PT/OT/**speech** therapy, US) | No public description of the home screen. | **Appointment Requests** under the Schedule tab, **with a count on that menu item**. Pending requests also show on the calendar as striped placeholders. | [Approve or decline a request](https://experience.ensorahealth.com/schedule-20/approve-or-decline-an-appointment-request-2308) · [Ensora SLP software](https://ensorahealth.com/who-we-serve/speech-language-pathology/) |
| **TheraNest by Ensora** (therapy practices, US) | No public description of the home screen. | A **calendar icon in the top bar with the number of unanswered requests**. Requests are not on the calendar until confirmed. An email is sent for each request. | [Confirm or decline self-schedule requests](https://experience.ensorahealth.com/clients-tab-148/confirm-or-decline-client-self-schedule-appointment-request-1592) |
| **Shopify** (small-business admin, for comparison) | Home lists the shop's open tasks **"organized by task", with a count each** (for example orders to fulfil, payments to capture). These cards can't be dismissed. | Each count opens its own list. | [Shopify Home page](https://help.shopify.com/en/manual/shopify-admin/shopify-home) |
| **Square Appointments** (small-business booking) | With "require acceptance" on, requests sit as pending. On the web they show under Notifications on the Overview page or in the Calendar. | **Sellers say pending requests are hard to find in the phone app.** A moderator pointed them to the desktop dashboard. | [Accept or decline appointments](https://squareup.com/help/us/en/article/8444-accept-or-decline-appointments) · [Community thread](https://community.squareup.com/t5/Questions-How-To/Where-can-I-view-pending-appointments-from-the-app/td-p/111456) (summary from search; the page did not load) |
| **SeriousMD** (Philippines, doctors) | The app store lists "manage and accept appointments online", a queue, billing and messaging between doctor and secretary. Its home layout is not public. | Not public. | [SeriousMD Doctors (App Store)](https://apps.apple.com/us/app/-/id1083889023) |

**What most of them do**
1. They open on the **clinician's own day** (Jane, Zanda, TherapyAppointment, Cliniko, SimplePractice).
2. The tools that also have approval queues put a **short count summary** on the home screen (TherapyNotes, TherapyAppointment, Shopify). The full lists live on their own pages.
3. A count opens the place where the work is done. **Empty categories are hidden** (TherapyNotes).

Home A already does all three. That confirms the choice.

## 2. Menu: one item per queue, or one grouped "Requests"?

| Product | Approach | Source |
|---|---|---|
| SimplePractice | **Per queue:** "Requests" (appointment requests only) and "Notifications" are separate menu items, each with its own count | [Requests](https://support.simplepractice.com/hc/en-us/articles/41929603998605-Managing-appointment-requests), [search summary of the Notifications article](https://support.simplepractice.com/hc/en-us/articles/34040488528269) |
| Fusion by Ensora | **Per queue:** "Appointment Requests" item with a count | [link](https://experience.ensorahealth.com/schedule-20/approve-or-decline-an-appointment-request-2308) |
| TheraNest | **Per queue:** a count on the calendar icon for requests only | [link](https://experience.ensorahealth.com/clients-tab-148/confirm-or-decline-client-self-schedule-appointment-request-1592) |
| Shopify | **Per queue:** one count per task type on Home, each opening its own list | [link](https://help.shopify.com/en/manual/shopify-admin/shopify-home) |
| TherapyNotes | **Grouped:** one To-Do page with **one tab per category** plus a Summary tab. Only the tabs that apply are shown. Requests also have their own page under Scheduling. | [To-Do redesign](https://blog.therapynotes.com/whats-new-telehealth-enhancements-and-to-do-page-redesign) |
| Jane App | **Grouped:** one notification bell for several kinds of event. It tells you something happened; you don't do the work there. | [link](https://jane.app/guide/which-notifications-can-staff-receive-in-the-notification-center) |
| Zanda | **Grouped:** one "Your tasks" tab, grouped by when each task is due | [link](https://zandahealth.com/support/getting-started-with-zanda/use-daily-focus-to-manage-your-appointments-tasks-and-client-context/) |

**Reading.** Where a queue needs a **decision** (accept or decline a booking, approve a payment), products give it its **own named place with its own count**. Grouped views are used for **notices** (Jane's bell) or for **many small tasks of the same kind** (Zanda, TherapyNotes notes).

Her four queues are different decisions: a booking, an AAC screening, custody of a child link, and money. That fits "one item per queue".

TherapyNotes is the one strong example of grouping. Even there, every category keeps its own tab and count, and booking requests also have their own page. That is close to our menu B, with the same extra tap.

## 3. Phone: what comes first?

| Product | First thing on a phone | Source |
|---|---|---|
| Jane App | The practitioner's **Day schedule** | [link](https://jane.app/guide/using-jane-on-a-smartphone) |
| Zanda Daily Focus | **Appointments** tab (Tasks is the second tab). Built for practitioners on the move | [link](https://zandahealth.com/support/getting-started-with-zanda/use-daily-focus-to-manage-your-appointments-tasks-and-client-context/) |
| SimplePractice app | The schedule (day list). Bell and Tasks are separate tabs | [calendar](https://support.simplepractice.com/hc/en-us/articles/207625726-Navigating-your-calendar), [app](https://apps.apple.com/us/app/simplepractice-for-clinicians/id738207604) |
| Cliniko | The appointment calendar (responsive web) | [link](https://help.cliniko.com/en/articles/1141545-access-cliniko-on-a-mobile-device) |
| TherapyAppointment | Same panels; the main menu moves to the **bottom of the screen** | [link](https://support.therapyappointment.com/article/229-dashboard) |
| Square Appointments | The calendar. **Pending requests are hard to find on the phone**, and sellers complain | [link](https://community.squareup.com/t5/Questions-How-To/Where-can-I-view-pending-appointments-from-the-app/td-p/111456) |

**Reading.** Every product that describes its phone view puts **the day first**. Square shows the cost of going too far that way: if waiting requests are not visible at all, owners miss them.

Our phone capture (`screens/04-home-a-today-phone.png`) has the opposite problem. Six "Needs you" cards fill the whole first screen at 390×844, and not one session is visible. Her 11:00 session, 20 minutes away, is below the fold.

---

## 4. Best practice (published guidance)

1. **Operational dashboards are for time-sensitive work.** Show the critical things at a glance, on one screen. (Nielsen Norman Group, [Dashboards: preattentive](https://www.nngroup.com/articles/dashboards-preattentive/); only excerpts could be read.) Her next session is the most time-sensitive thing on the page. The queues can wait an hour.
2. **On mobile, the first screen holds the minimum needed for the top point; push secondary things further down.** Every new element pushes something else below the fold, so prioritising is key. (NN/g, [Defer secondary content for mobile](https://www.nngroup.com/articles/defer-secondary-content-for-mobile/), [Mobile UX](https://www.nngroup.com/articles/mobile-ux/).)
3. **Hidden menus are found about half as often as visible ones.** NN/g's 2015–16 study (179 users) found people used hidden menus in 27% of desktop cases, against 48–50% for visible or combined navigation. On phones, a hamburger "works okay when there is nothing else to click". If you hide the menu, give it a clear label next to the icon. (NN/g, [Hamburger menus](https://www.nngroup.com/articles/hamburger-menus/), [Find navigation on mobile](https://www.nngroup.com/articles/find-navigation-mobile-even-hamburger/).) **What this means here:** our phone menu is a drawer behind a labelled "Menu" button, which is good. But the drawer alone would hide the queue counts, so the counts must also be **visible on Home**. That is a reason to keep a short "Needs you" on the first phone screen, not to drop it.
4. **Badges (counts) belong next to the thing they describe. Use them sparingly so they keep their meaning.** (NN/g, [Indicators, validations and notifications](https://www.nngroup.com/articles/indicators-validations-notifications/).) A count on each queue item (menu A) is exactly this. One combined "7" (menu B) tells her that something is waiting, but not what.
5. **Android / Material:** a bottom navigation bar holds **3–5** top-level places. A drawer can hold more, but it is "not as ideal", because users must reach for the top bar. Tabs are a secondary layer for **sibling content** inside one place. (Android Developers, [Layout and navigation patterns](https://developer.android.com/design/ui/mobile/guides/layout-and-content/layout-and-nav-patterns).) Our nine menu items are past the 3–5 limit of a bottom bar, so the drawer is right. Menu B's tabs would group things that are not siblings: booking, AAC and custody are different decisions.
6. **GOV.UK task lists:** cut the number of tasks first. Mark finished items quietly (black text, no colour) so the eye goes to what still needs action. Let people do tasks in any order. (GOV.UK Design System, [Complete multiple tasks](https://design-system.service.gov.uk/patterns/complete-multiple-tasks/).) This supports hiding or quieting empty queues, and not ranking the queues as one forced order (as Home C did).
7. **Apple HIG tab bars:** keep tabs few and use badges sparingly. I could not read the page text this time ([Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars)), so this is from general knowledge and **unverified**.

---

## 5. What to keep or change in Home A

**Keep**
- Her own day as the main column, in Morning / Afternoon groups with the "Now" line. This matches Jane, Zanda and TherapyAppointment.
- "Needs you": one row per queue, each with a count, opening the queue's own page. This matches TherapyNotes, TherapyAppointment and Shopify.
- The week and the month stay in "My calendar", not on Home.
- "Book for a family" as the one main button.

**Change (proposed, owner decides)**
1. **Phone order (O3):** put a **"Next session" card** at the top: time, first name, service, online or face-to-face, and "Open Zoom" (proposed only inside the join window; since 2026-12-17 at any time, ADR 0050). Then "Needs you". Then the rest of the day.
2. **A shorter "Needs you"**, so the next session and every queue fit on the first phone screen (390×844):
   - one line per queue (name plus count), with the help sentence removed on phones;
   - **hide queues with nothing waiting** (as TherapyNotes does). When all are empty, show one line: "Nothing is waiting for you", with an icon and words (§13.10).
3. **Merge or demote the two extra cards.**
   - "Your sessions today still waiting for payment" repeats what the session rows already show ("Waiting for payment").
   - Move it into the session list as a one-line note at the top ("2 of today's sessions are waiting for payment. Nothing is cancelled automatically."), linked to Payment proofs.
   - "Emails that didn't send" stays a placeholder until O6 decides it.
4. **Laptop:** no change. The day on the left and "Needs you" on the right already show both at once.

## 6. Recommendation for O2 (menu)

**Menu A: one item per queue, with counts.**
- Most products give each decision queue its own named place with its own count: SimplePractice, Fusion, TheraNest, Shopify.
- A count next to the thing it describes is the badge guidance (NN/g).
- Four queues plus five other items fit in the drawer (Material: a drawer for more than five places).
- Grouping (menu B) is used for notices or for many small tasks of one kind. Her queues are four different decisions, and one count of "7" hides which kind is waiting.
- **When to revisit:** if more queues are added later (for example "Emails that didn't send" and more), a grouped "To do" page with one tab per queue, like TherapyNotes, becomes worth it. It is not worth it at four.

## 7. Recommendation for O3 (phone order)

**Her next session first, as one short card. Then a short "Needs you". Then the rest of today.**
- Every product that describes its phone view opens on the day (Jane, Zanda, SimplePractice, Cliniko).
- A session at a fixed time is the most time-sensitive item (NN/g operational dashboards). A request can wait until after the session.
- But the queues must still be visible on the first screen. Otherwise she misses them (Square sellers' complaint), and the hidden drawer would be her only route to them (NN/g hidden navigation).
- So both go on the first screen: one compact session card, then the compact queue list.
- **Code order must change with it** (notes §10, "Reading order"): the next-session card, then "Needs you", then the full day.
- **Between sessions:** when no session is left today, the card reads "No more sessions today" and "Needs you" moves to the top on its own.

## 8. Ideas worth borrowing (patterns only, §13.13)

| Idea | Seen in | How it would fit here |
|---|---|---|
| Hide queues with nothing waiting; one calm line when all are empty | TherapyNotes | Home A "Needs you" (change 2 above) |
| Pending booking requests drawn on her calendar as placeholders | Fusion by Ensora (striped) | Her calendar already draws "Waiting for clinic" with a dashed border, so this is already covered. Keep it. |
| Session details open beside the list, with only the actions that apply | Zanda Daily Focus | Already the details panel (capture 11). "Open Zoom" shows there at any time (ADR 0050, 2026-12-17). |
| An email for each new request, with a link straight to that request | TheraNest | Only if the owner wants a staff email. The email must hold no child name or health detail in the subject or preview (§8, §15.7). Needs a decision before it is drawn. |
| Main menu at the bottom on phones | TherapyAppointment, Jane | Not now. Nine places is too many for a bottom bar (Material 3–5). Could become Today, Calendar, "Needs you", Menu later. Idea only. |

## 9. Patterns that clash with our rules (do not take)

- **AI summary of the last session note** (Zanda Daily Focus). There are no clinical notes in Launch 2 (§16.49), and it would put health detail on a glance screen.
- **Notification bells and push with client names or event details** (Jane, SimplePractice app). Push text must be generic, with no child name, service or Zoom link (§8.11, §15.7). Any future staff push would follow the same rule, so nothing personal shows on a lock screen.
- **"Start telehealth" that shows or copies the meeting URL.** Our Zoom link is never shown in lists, push or email (§7.8). "Open Zoom" opens it and writes an access-log row (notes §5).
- **Group participant lists in one session** (Zanda group detail, SimplePractice classes). One client per session in Launch 1/2 (§5.30, ADR 0019).
- **Instant online booking with no approval queue** (Cliniko, Zanda default). Whether parent bookings start pending is still open (§16.24). Don't decide it by copying.
- **Declining without telling the family** (TherapyNotes sends no email on deny). We email the family, without giving a reason (notes, screen 13).
- **Declining with referrals to other clinicians** (SimplePractice). Not in our scope, and it would need clinic approval.
- **Taking payment inside the booking tool** (SeriousMD cashless billing, Jane). We confirm payment only through an approved proof upload (§5.23, §5.25). No change.

## 10. What could not be checked

- **No screenshots.** The shared Playwright browser stayed locked by another session (`Browser is already in use`) for the whole task, so nothing was captured in `design/staff-dashboard/research/`. When it is free, the next pass should capture public help-page images (TherapyNotes To-Do Summary, Zanda Daily Focus, TherapyAppointment Dashboard, Fusion Appointment Requests) as `<product>-<what>.png`. Following ADR 0021 / §13.14 (Chief AI note), they must be cropped or blurred for any names, faces or client data. They stay git-ignored and are never committed.
- **Behind a log-in:** the real in-app home screens of SimplePractice, Jane, Cliniko, Zanda, Fusion, TheraNest and SeriousMD. Everything above is from public help pages and release notes, which may lag the product.
- **Blocked pages:** SimplePractice and TherapyNotes help pages refused automated fetching (403). Their rows use Google's summary of those pages. The Square community thread did not load; its row uses the search summary. The NN/g dashboard article was read only in excerpts, and the Apple HIG page did not render.
- **Philippines / Asia tools:** SeriousMD is the only clear local practice tool found. Its staff home layout is not public. No public material was found for NowServing or Medifi.
- **Speech-therapy-specific tools:** Fusion by Ensora is the only one with public screen details, and only for requests, not the home screen.
- **No usability test with the clinic owner.** These recommendations are from evidence about other products and published guidance. A five-minute check with her on her own phone (can she see her next session and what is waiting without scrolling?) would confirm O3.

## 11. Checks
- **slp-content-check:** this file has no clinical claims, outcomes, credentials, fees, reviews or testimonials. All PASS; nothing needs the SLP.
- **Sample data:** none used. No real names.

---

## 12. Minimalist pass (Home A), 2026-12-08

A short pass for the owner's "Yes, minimalist pass" (notes.md "Minimalist pass (proposal)"). Same method as above: public pages only, patterns only (§13.13), no screenshots kept (the shared browser was locked again).

| Source | What it says or does | What it means for Home A |
|---|---|---|
| NN/g, [Aesthetic and minimalist design](https://www.nngroup.com/articles/aesthetic-minimalist-design/) (heuristic 8) | Cut "noise" so the needed information stands out, but the design must still hold **every element the task needs**. | Cut repeats and decoration, not routes. "Book for a family" stays on Home (smaller); it is not moved into the menu. |
| NN/g, [Characteristics of minimalism](https://www.nngroup.com/articles/characteristics-minimalism/) and [Roots of minimalism](https://www.nngroup.com/articles/roots-minimalism-web-design/) | Minimal sites share flat surfaces, few colours, few elements, white space and strong type. Hiding UI to look clean can raise interaction cost. | One big type moment (the time and name of her next session); everything else quiet. Don't hide the queues behind the menu. |
| NN/g, [Flat design best practices](https://www.nngroup.com/articles/flat-design-best-practices/), [Flat UI elements attract less attention](https://www.nngroup.com/articles/flat-ui-less-attention-cause-uncertainty/) | Weak signifiers cost 22% more time. Buttons should still look like buttons (avoid thin-outline "ghost" buttons); links must look different from text; when a group of elements is a link, **every part should go to the same place**; no hover-only cues. | The whole next-session card body is one link with a chevron and a card edge. The lighter "Book for a family" is a **filled** light button, not a ghost outline. The day summary is plain text and does not look clickable. |
| Linear, [Personalized sidebar](https://linear.app/changelog/2024-12-18-personalized-sidebar) (Dec 2024) and [UI refresh](https://linear.app/changelog/2026-03-12-ui-refresh) (Mar 2026) | Unread items can show as a count or a dot; rarely used items can be hidden. The refresh makes the sidebar "slightly dimmer" so the main content stands out. | Keep counts in the menu (they are the only cue on other pages), but make them quiet navy numbers so the menu does not compete with the page. |
| Front, [Inbox redesign](https://front.com/blog/front-inbox-redesign) (from search summary; page not opened) | After a calmer redesign, users said unread items were harder to spot, and Front made "unread" bolder again. | The cautionary case: quieting counts must not hide them. Counts stay visible, bold and next to their label, with the hidden word ("3 waiting"). |
| Things 3 (Cultured Code), as described in a third-party [design analysis](https://blakecrosley.com/guides/design/things) | The interface is mostly neutral; colour is used only for meaning (for example red only for deadlines). **Secondary source, unverified** against the app. | Colour only where it means something: no peach on routine counts; peach and dashed borders stay only on sessions that are not confirmed. |
| Apple Calendar "Up Next" widget, Google Calendar schedule view | From general knowledge, **unverified** this time (no public page read): the next event is shown alone with time and title; the full list sits in the app. | Supports one next-session card with only time, name, service and mode. |

**What most of them do:** one focus with strong type; neutral surfaces; colour reserved for meaning; counts kept but quiet; signifiers kept even when the style is flat.

**Where this differs from a pure "minimal" look, on purpose:** the card keeps a visible border and chevron, the counts stay as numbers (not dots: a dot says "something", not "how much"), and every queue stays one tap away on Home. These keep the NN/g signifier guidance and our own earlier finding that hidden queues get missed (§3, Square).

**Could not check:** Things 3, Apple Calendar and Google Calendar in the app itself (no sign-ups); the Material 3 badge page did not render its text; the Front post was summarised from search only.
