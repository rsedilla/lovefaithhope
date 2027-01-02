# Go-live checklist: Launch 1, the public website

For: project owner, with the Chief AI · 2027-01-02 · **Writing this changed nothing on the server.**

This is the order of work. The commands stay in the guides it names, so there is one copy of each. What must be true before opening is in the PRD ("Done when: Launch 1") and `infra/README.md` section 3; if this list misses something, they win. Launch 2 (accounts, booking, family records) has its own list in the PRD.

**Who:** **PO** project owner · **CO** clinic owner · **SLP** the clinic's licensed speech therapist · **AI** Chief AI, its agents and GitHub · **RN** Ranee, who approves every pull request.

**Always:** one command at a time. Passwords, keys and card numbers are typed by their owner, never in chat, email or a screenshot. Made-up data only until the site opens.

## At a glance

| Part | What | Main person | Can start |
|---|---|---|---|
| A | Questions and decisions | CO, PO | Now |
| B | Text, photos and approvals | CO, SLP | Now |
| C | Accounts the clinic owns | CO with PO | After A1; Amazon also after point 5 of A2 |
| D | Email | PO with AI | After C1 |
| E | Live server and backups, still closed to visitors | PO with AI | After C2 and C3; E7 also after B2 and D1; E1 now; E10 once merged |
| F | Final version and last checks | AI, then PO and CO | After A, B, D and E |
| G | Opening day | PO with AI | After every box in A to F |
| H | After opening | PO, CO | After G |

**Nothing in A to F opens the site.** Visitors see the "coming soon" page until step G4.

## A. Questions and decisions
- [ ] **A1. CO:** answer question 1 of `clinic-questions-launch-1.md` (no lawyer; item 109). Sent 2026-12-29. **If the answer is "no" or "not sure", stop here and talk first.**
- [ ] **A2. CO:** answer the other points on that page: the Data Protection Officer, the 14-day visitor list, how long request emails are kept and who opens the inbox, the email company, the two inboxes for notices, the server agreement, and the privacy notice (items 32, 103, 104, 110 to 113).
- [ ] **A3. PO:** tell the clinic owner three things: point 5 of that page changed (we don't ask Amazon); you will sign in to the clinic's backup account every week; that look becomes hers, or someone's she names, at the handover. Ask whether the agreement in A4 should name the backup account too. Also send her items 114 and 115 of `clinic-questions.md`: they are not on the page sent on 2026-12-29.
- [ ] **A4. AI drafts, CO and PO sign:** the short written agreement about the clinic's data while the server is in the project owner's account, if she says yes to item 111 (`SKILL.md` §16.4).
- [x] **A5. PO decided (2027-01-02):** no private copy of the live version on the server. QA tests it on a PC (F3), and we check the live site right after it opens (G5) (ADR 0074).
- [x] **A6. PO decided (2027-01-02):** once the site is live, the front server's settings file changes only with a planned release, so a change for staging can't touch the live site (ADR 0075). PO installs the changed update script once (E10).
- [ ] **A7. AI:** write every answer in `decisions/` and `SKILL.md` the day it comes.

## B. Text, photos and approvals
- [ ] **B1. CO sends** what the pages still need: therapist names, titles, PRC numbers, photos and written consent (items 1, 2); clinic days and hours (11); cancellation policy (16); the exact address and landmark (24); the logo as SVG or a large PNG, and the house icon (27); which services adults may book (39). Without the details in items 1 and 2, the team profiles stay hidden.
- [ ] **B2. CO confirms in writing:** Dyad and Play Group are not offered for now, and every session is for one patient (item 115, `SKILL.md` §16.70); our summary of her list (item 52); her own photo, first name and words on the site (item 60); the Messenger link; public use of the clinic's email address; the sender name and address of the website's emails.
- [ ] **B3. AI, then SLP:** first add the search descriptions to `clinical/launch-1-wording-review.md`. Then the SLP answers that file and signs the clinical text, the Vision and Mission, Our Story, Testimonials, Join our team and Learning Center pages.
- [ ] **B4. CO approves** the wording that is not clinical: both request emails, the offline page, and the "We can't tell if your request was sent" lines (item 114).
- [ ] **B5. PO with CO decide:** the Learning Center. The plan asks for starter articles on AAC and Parent Coaching (PRD FR-07a), but only the AAC one is written; the other titles say "Coming soon". Either the Parent Coaching article is written and approved, or the plan is changed in writing. ("When to talk to a speech therapist" waits until after the opening, decided 2027-01-02.)
- [ ] **B6. CO approves** the privacy notice, with its blanks filled from A2.
- *Not needed to open:* fee amounts. Until she approves them, the email says the clinic will reply with its fees (§16.64). Testimonials: none are shown without written consent.

## C. Accounts the clinic owns
Each with two-step sign-in where it is offered, and the sign-in in a password manager.

- [ ] **C1. CO, with PO beside her:** the Amazon account, for email. `email-service-setup.md` part 1, steps 1 to 7. She reads and accepts Amazon's agreement herself. Before this, **AI** checks the one open point about Amazon's way of sending (ADR 0064, "Not checked").
- [ ] **C2. CO with PO:** the Backblaze account, for backups, in **EU Central**, with its private bucket and the 14 days. `backblaze-setup.md` part 1.
- [ ] **C3. CO with PO:** the Healthchecks.io account, for the backup alert. `infra/README.md` 8.1.
- [ ] **C4. CO with PO:** the UptimeRobot account, for "is the site up". `infra/README.md` 8.1. Its checks are added on opening day.

## D. Email
- [ ] **D1. PO with AI:** the domain records, tracking off, encryption required, and the notices to her two inboxes. `email-service-setup.md` part 2, steps 1 to 4. Step 4, the notices, only after she said yes to item 113 (A2). One domain record at a time.
- [ ] **D2. CO with PO:** the sending key for staging, pasted straight into staging's settings. Part 1 step 8, then part 3. The live site's key waits for E7: Amazon shows a key once, and its place on the server does not exist before E3.
- [ ] **D3. PO with AI:** test emails from staging with made-up data, only if she said yes to them. Links are not rewritten, there is no tracking picture, and a test bounce reaches **both** inboxes. Part 2 step 5.
- [ ] **D4. PO:** ask Amazon for production access, **and Amazon said yes.** Part 2 step 6. The first answer comes within 96 hours, so do this at least a week before the day you want to open.
- [ ] **D5. AI, then CO:** correct `undelivered-email-guide.md` against the real test notice, then give it to her. It is not sent before that.

## E. The live server and backups (still closed to visitors)
- [ ] **E1. PO:** the IPv6 check. `infra/README.md` section 3, "IPv6 check". It only reads, and **can be done today.** AI checks the three domain names.
- [ ] **E2. AI:** give the version to use, as the full SHA, and the checksums of the files, read from Git.
- [ ] **E3. PO:** the live site's files and settings. `infra/README.md` section 3 step 1, then 8.2. First make the server's backup key with `backblaze-setup.md` part 2. **Save every secret in the password manager before going on:** without `BACKUP_PASSWORD` no backup can ever be opened.
- [ ] **E4. PO with AI:** the database, the backup store, the first backup and the first restore test. `infra/README.md` 8.3 steps 1 to 8. AI writes the result in `RELEASE.md`.
- [ ] **E5. PO with AI:** test the backup key. `backblaze-setup.md` part 3. AI writes the result in `RELEASE.md`.
- [ ] **E6. PO:** turn on the nightly backup and the monthly restore test. `infra/README.md` 8.4.
- [ ] **E7. CO with PO:** the live site's own sending key (`email-service-setup.md` part 1 step 8), pasted straight into the live settings with the sender and the clinic inbox (part 3). Then this must print `0`:
  ```
  grep -c CHANGE_ME /opt/lfh/prod/.env
  ```
- [ ] **E8. PO and CO:** Healthchecks.io's test alert reached both of you.
- [ ] **E9. PO:** start the Monday look, and try its steps the first time together with AI. `backblaze-setup.md` part 4.
- [ ] **E10. PO with AI:** once its pull request is merged, install the new update script, so that a merge can't change the open site's front server. `infra/README.md` 6.5. It can be done any day before G4, and it waits for nobody else.

## F. Final version and last checks
- [ ] **F1. AI:** one last change with the approved text, photos, icons and privacy notice. Every approval flag is gone, except one the owners accepted in writing. The clean-up of the form's short memory is in it.
- [ ] **F2. AI, then RN:** Guardian review, GitHub's checks, Ranee's approval, merge. PO checks `IMAGE_TAG` on staging.
- [ ] **F3. AI:** QA tests exactly that version. On a PC, the live version: every page, the form, accessibility, phone speed, installing it as an app. On staging, what a PC can't show: HTTPS, the security headers, and the form with real emails to test addresses. The parent test is run again on what changed. Nothing is merged to `main` during these tests.
- [ ] **F4. PO and CO:** try staging on your own phones, one Android and one iPhone: the public pages, request form, call, Messenger. Staging also shows sign-in and accounts, which families will not get yet. ("Add to Home Screen" can't work behind staging's password: G5.) *Recommended, not required:* 3 to 5 real parents try it too. Everyone types made-up details and the test email address you give them: a made-up address could belong to a real person, and staging sends only to addresses on its list.
- [ ] **F5. AI:** QA's written **GO** for that exact SHA. Any later change needs a new GO.
- [ ] **F6. CO and PO:** both approve the opening in writing. AI records it in `RELEASE.md`.

## G. Opening day (quiet hours, about 1 to 2 hours together)
- [ ] **G1. AI:** go through `infra/README.md` section 3 and the PRD list one last time. **One open box means no opening,** except the boxes that can only be ticked once the site is open: those are G4 to G7 and H1.
- [ ] **G2. PO:** if the server does not hold the approved version yet, put it in: "Production's release" in `infra/README.md` section 5, steps 1 to 5. No backup, no release.
- [ ] **G3. PO:** start the live site behind the "coming soon" page, and check that accounts are off. `infra/README.md` section 3 steps 2 and 3. It must print `404`. AI also gives one command that checks that the live email key can sign in at Amazon; it sends nothing. AI writes and tries it on staging before this day.
- [ ] **G4. PO:** open the site. Section 3 step 4, which first pauses staging's updates and checks the front server's file. **From here visitors can see it.**
- [ ] **G5. PO and AI, straight after G4:** nobody has seen the live version on the server before this, so do all of it at once.
  - AI: the checks in section 4, and every public page with no error.
  - PO, on one Android and one iPhone: home, services, the request form, call, Messenger, then "Add to Home Screen".
  - PO: one real request with your own details. It reaches the clinic inbox, and the confirmation reaches you. CO deletes that test request.
  - **If one of these fails, go back to the "coming soon" page first** (below), then we find out why.
- [ ] **G6. PO:** the two UptimeRobot checks, and its test alert reached both owners. Section 3 step 6, the same day.
- [ ] **G7. AI:** write the release in `RELEASE.md` and `STATUS.md`.

**If something is wrong after G4:** go back to the "coming soon" page (`infra/README.md` section 3 step 5). It should take a few minutes (not tried yet), and no family data is lost, because the website keeps none. Check it in a private window: a phone that already opened the site will probably keep showing its saved pages.

## H. After opening
- [ ] **H1. CO with PO, the first week:** Google Search Console with the sitemap, the Google Business Profile with the website's address, and the link on the Facebook page. The PRD's Launch 1 list is complete only then.
- [ ] **H2. AI:** start the article "When to talk to a speech therapist". PO confirms the outline first.

| How often | Who | What |
|---|---|---|
| Every Monday | PO until the handover | Look at the backup store (`backblaze-setup.md` part 4) |
| Once a month | PO | Copy the restore test's last line into `RELEASE.md` (`infra/README.md` 8.5) |
| Once a month | CO | Delete old request emails and notices, as decided in A2 |
| Every 3 months | PO, later CO | Test bounce: the notice reaches both inboxes (`email-service-setup.md` part 2 step 4) |

## What holds everything up today (2027-01-02)
1. **The clinic owner's answers,** A1 first. Parts C, D and most of E wait for them.
2. **The speech therapist's approval** of the clinical text (B3).

**Can be done today without waiting:** A3 and E1 (project owner); the search descriptions of B3 and the check in C1 (Chief AI).
