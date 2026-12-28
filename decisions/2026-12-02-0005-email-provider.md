# ADR 0005: Email provider (no SMS)

- **Status:** Superseded by ADR 0064 (2026-12-28) for Brevo and its plan; the rest stands. Was: Accepted (owner, 2026-12-02) for "**Brevo for email, no SMS in any launch**". The technical details below (SMTP vs API, plan, tracking settings) are the architect's recommendations within that decision.
- **Date:** 2026-12-02
- **Deciders:** Project owner. Clinic owner for message wording.

## Context
- **Notification channels (owner decision):** **email to every parent, always**, plus **Web Push** for parents who opt in (ADR 0006). **No SMS** in Launch 1, Launch 2 or later unless the owner reverses this with a new ADR.
- **Launch 1** needs only the request/contact form: one email to the clinic and one short confirmation to the parent (PRD FR-10).
- **Launch 2** needs booking confirmations, reminders, change/cancel notices, and sign-up verification and password-reset codes (ADR 0002).
- Assumed scale: about 300 families, 400 appointments a month. Estimate: 400 confirmations + 800 reminders (2 each) + about 40 changes + about 150 account codes + about 100 staff notices + a few form emails = **about 1,500 emails a month**, busiest day under 100.
- Prices use ₱63 per US$ (planning rate, unverified).

## Options considered
| Option | Result | Why |
|---|---|---|
| **Brevo (email)** | **Chosen** | Owner's choice. Also: free tier of 300 emails/day covers our volume; data hosted in the EU; DPA included in its terms. |
| Amazon SES (email) | Rejected | Owner chose Brevo. (It was the architect's first draft pick for price and Singapore region.) |
| Resend (email) | Rejected | Owner chose Brevo. |
| Postmark (email) | Rejected | Owner chose Brevo. |
| Semaphore (PH SMS) | Rejected | Owner decided no SMS in any launch. |
| M360 (PH SMS) | Rejected | Owner decided no SMS in any launch. |

**How NestJS talks to Brevo**
| Option | Pros | Cons |
|---|---|---|
| **SMTP relay** (`smtp-relay.brevo.com`, port 587 STARTTLS or 465 TLS) with `nodemailer` | The **SMTP key can only send mail**, so a leaked key can't read contacts or logs (least privilege). Standard protocol: changing provider later means new host and credentials, not new code. Designed by Brevo for transactional mail. | No batch sending (we don't need it). Fewer API-specific features. |
| REST API v3 (`POST https://api.brevo.com/v3/smtp/email`, `api-key` header) | Returns a `messageId`; tags; per-recipient options. | The API key is an account-wide key, so a leak exposes more. Ties the code to Brevo's API. |

## Decision
1. **Provider: Brevo, transactional email only.** No Brevo marketing features (contact lists, campaigns, automations) are used for families.
2. **Connection: SMTP relay with `nodemailer`** behind a small `Mailer` interface in NestJS. The SMTP key lives only in the server env (ADR 0003). Brevo webhooks for hard bounce, soft bounce, blocked and invalid email are received by the API (signed or secret-path endpoint) and flag the address on the parent's profile.
3. **Plan:** **Free** for Launch 1 (300 emails/day, includes transactional SMTP/API). For Launch 2, **Starter** (from about US$9/month) is recommended to remove the "Powered by Brevo" footer and add headroom. Owner may keep Free if the footer is acceptable (see follow-ups). **Amended 2026-12-11 (ADR 0037):** Free for Launch 2.
4. **Sender domain authentication (required by Brevo since Feb 2024 for Gmail/Yahoo rules):** send from the clinic's own domain (for example `notify@<domain>`), never Gmail. Publish the **Brevo code** TXT record, **DKIM**, **SPF** and one **DMARC** record (start at `p=none` with reports, move to `p=quarantine` after two clean weeks). `Reply-To` goes to the clinic's inbox.
5. **Tracking OFF for all mail.** These are health-related transactional emails, so we don't track opens or clicks.
   - Set "Anonymous email tracking" to Yes for transactional emails in Brevo settings.
   - Ask Brevo support in writing to **disable open-pixel and click (link-rewriting) tracking** on the account. Brevo's community says full disable is "upon request" and may be Enterprise-only (**unverified**). If Brevo refuses, the links in our emails will be wrapped by Brevo tracking URLs: record this as a risk and tell the owner.
   - Prefer plain, short emails with few links.
6. **Message content rules (binding):**
   - Subject and preview line (the first line shown in the inbox list and on lock screens) are generic: for example "Your Love Faith Hope appointment is confirmed" / "Reminder: appointment tomorrow, 3:00 PM". **No child name, therapy details or Zoom link in the subject or preview line.**
   - The body has no child health information. It may show date, time, mode (online / in clinic) and service name, plus an "Open in portal" button.
   - Whether the body also includes the Zoom link is **an owner question** (follow-ups). Until decided, build it behind a setting.
   - Verification and reset codes: the code only, valid 15 minutes, no links needed (ADR 0002).
7. **Launch 1 request/contact form (answers PRD FR-11): emailed, not stored.** The form collects only the PRD FR-09 fields and warns parents not to type medical details (wording **NEEDS CLINIC APPROVAL**). The API emails the full request to the clinic's inbox (`Reply-To` = parent) and sends the parent a **generic** confirmation that does **not** repeat what was typed, so the form can't spam a third party or leak details to a mistyped address. Nothing is written to the database; the privacy notice must say so. If sending fails, the page shows the clinic phone number and Messenger link. Rate limit and honeypot per ADR 0002.
8. **How sending works (Launch 2), no duplicates:**
   - Each message is a row in a `notifications` table (the outbox), written in the same transaction as the booking change, with a unique key such as `(appointment_id, kind, channel)`. A retried request can't create a second message.
   - **Amended 2026-12-02 (data model review):** the key is `(appointment_id, appointment_revision, kind, reminder_offset, channel, recipient)` with `NULLS NOT DISTINCT`. Each family in a Dyad or Play Group class and the therapist get their own row. A reschedule raises the revision, so new confirmations and reminders are queued while older pending rows are cancelled. A retry of the same revision is still a no-op. Account codes, link notices and screening notices have their own unique keys (`db/data-model.md` 3.7).
   - **Amended 2026-12-05 (ADR 0014):** rows are written by internal database triggers (booking, seat, link, screening), by `lfh_auth` (code and change-of-email emails) and by `lfh_worker` (job notices: class cut-off, failed deliveries), always in the same transaction as the change. The API login `lfh_app` never inserts them.
   - If the owner chooses Option A (Zoom link in the email body), the worker gets the link at send time from a database function only the worker login can call. The link is never stored in the outbox row.
   - A worker in the API process picks due rows with `FOR UPDATE SKIP LOCKED` and sends.
   - **If Brevo is down or slow:** retry with exponential backoff and jitter (for example 1, 5, 15, 60 minutes, then every hour up to 24 hours). Permanent errors (invalid address, rejected) are not retried; they are marked failed and shown on the staff dashboard so a coordinator can phone the family.
   - Reminders are queued early enough (for example 24 h before) that a few hours of retries still arrive in time.
   - Metrics: sent, failed, retries, oldest unsent row. Alert if a reminder is more than 30 minutes late.
   - Push (ADR 0006) uses the same outbox. **Email is always sent; push is extra.**

## Consequences
**Good:** ₱0 for Launch 1 and at most a few hundred pesos a month later. Data hosted in the EU under GDPR terms. Least-privilege credential. One channel for every family, plus optional push: fewer moving parts and no per-message cost.

**Bad:** Parents without reliable email access (or who don't check it) rely on push or on the clinic calling. Email lands in Promotions/Spam sometimes, so correct DNS setup matters. Brevo keeps copies of sent emails in its transactional logs (retention period not published), and full tracking-off may need a support request. Only one provider: a long Brevo outage delays mail (outbox keeps it safe until Brevo is back).

## Cost (₱ per month, checked 2026-12-02)
| Item | Launch 1 | Launch 2 | Note |
|---|---|---|---|
| Brevo Free | ₱0 | ₱0 | 300 emails/day; "Powered by Brevo" footer (third-party source) |
| Brevo Starter (recommended for Launch 2; **amended 2026-12-11, ADR 0037: Free was chosen**) | – | about ₱567 | From US$9/month; lowest volume tier is reported as 5,000 or 20,000 emails/month depending on source (**unverified**); either covers ~1,500 |

## Follow-ups / open questions
- **Owner: Zoom link in the email body?** The brief (Teleconsult section) says the link goes to the parent in the confirmation and reminder.
  - Option A (brief as written): the body includes the Zoom link plus "Open in portal". Most convenient: one tap from the email.
  - Option B: the body has only an "Open in portal" button; the Join-session button lives in the portal (active ~15 min before start).
  - Trade-off: emails get forwarded, and family mailboxes are often shared, so a link in the body can reach people other than the linked parent. Brevo may also wrap the link in a tracking URL and keeps a copy in its logs. The therapist's Zoom **waiting room + passcode** reduce the risk, because the therapist admits each person.
  - **Recommendation: Option B** (portal only), because the portal already gives one-tap access for signed-in parents and it keeps the link where access is checked and logged. Owner decides; the build supports both behind a setting. **Decided 2026-12-12 by ADR 0046 Decision 2: Option A, the link in the email body (`SKILL.md` §7.9).**
- ~~**Owner:** Brevo Free (with footer) or Starter (about ₱567/month) for Launch 2?~~ Decided 2026-12-11 (ADR 0037): Free.
- **Owner (follow-up, not a decision):** a second email provider as standby is **not** recommended now; outbox retries cover short outages. Revisit if Brevo has an outage longer than a day or if deliverability is poor.
- **Clinic / counsel (NEEDS COUNSEL REVIEW):** Brevo's DPA (Appendix 3 of its Terms of Use), its sub-processors (including any US ones), how long Brevo keeps email logs and content, and the cross-border note in ADR 0004.
- **Clinic (NEEDS CLINIC APPROVAL):** email wording, form warning text, reminder timing.
- ~~**Clinic:** who owns the Brevo account (recommend clinic-owned, owner as admin, 2FA on).~~ Decided 2026-12-11 (ADR 0037): the clinic (project owner), with two-step sign-in on (Chief AI). How the project owner helps with setup is still open (`SKILL.md` §16.2).
- Architect/DevOps: ask Brevo support to disable click and open tracking; check whether Brevo can restrict the SMTP key or API by IP address.
- DevOps: DNS records (Brevo code, DKIM, SPF, DMARC). Developer: outbox, worker, bounce webhook.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-02 | First draft: Amazon SES email + Semaphore SMS (Proposed) | System Architect |
| 2026-12-02 | Owner removed SMS, chose Brevo. Retitled "Email provider (no SMS)", status Accepted | Owner / System Architect |
| 2026-12-02 | Zoom link in email body moved to an owner question (brief unchanged) | Chief AI / System Architect |
| 2026-12-02 | Section 8: outbox unique key adds appointment revision, reminder offset and recipient; link for Option A fetched at send time, never stored. Accepted from data model review (`db/data-model-review.md`) | System Architect |
| 2026-12-11 | Status note: the Launch 2 plan (Free) and the account owner (the clinic) decided by ADR 0037 | Owner / Chief AI |
| 2026-12-28 | Found in Brevo's terms, section 10.4: customers agree not to use the service for sensitive data. Not weighed when Brevo was chosen; decided the same day by ADR 0064: Amazon SES instead. Also there: an account unused for six months may be deleted (3.4), an account can't be passed on without Brevo's written consent (17.5), previews of sent emails can be turned off in the settings (Appendix 3) | Chief AI |

## Sources (checked 2026-12-02)
- Brevo SMTP relay (host, ports, SMTP key vs API key, designed for transactional): https://developers.brevo.com/docs/smtp-integration
- Brevo transactional API (endpoint, `api-key`, webhooks for bounces): https://developers.brevo.com/docs/send-a-transactional-email
- Brevo plans (Free 300/day; Starter from US$9): https://help.brevo.com/hc/en-us/articles/208589409 and https://www.brevo.com/pricing/
- Starter volume tiers and "Powered by Brevo" footer (third-party, Aug 2026 table, unverified): https://dev.to/techsifted/brevo-pricing-2026-every-plan-explained-with-the-hidden-costs-4oe3
- Brevo data storage location (EU: France, Germany; Google Cloud Belgium): https://help.brevo.com/hc/en-us/articles/360001005510 and https://www.brevo.com/blog/conversations-with-experts-data-security-part-one/
- Brevo GDPR compliance: https://help.brevo.com/hc/en-us/articles/360001258744 ; DPA location (Appendix 3 of Terms of Use, version 1 Oct 2025): https://help.brevo.com/hc/en-us/articles/15403782599570 and https://www.brevo.com/legal/termsofuse/
- Domain authentication (Brevo code, DKIM, DMARC; mandatory since 1 Feb 2024): https://help.brevo.com/hc/en-us/articles/12163873383186 and https://help.brevo.com/hc/en-us/articles/17286219877778
- Tracking: anonymous tracking and pixel consent: https://help.brevo.com/hc/en-us/articles/37114679474706 and https://developers.brevo.com/changelog/2026/7/20.md ; full disable "upon request": https://community.brevo.com/t/no-way-to-disable-by-option-tracking-in-transactional-e-mail/201 ; link wrapping and stored content: https://community.brevo.com/t/feature-request-transactional-email-api-option-to-disable-url-tracking-and-email-content-storage-for-sensitive-emails-e-g-password-resets/6677
