# ADR 0064: Email goes through Amazon SES in Singapore, not Brevo

- **Status:** Accepted (2026-12-28): the project owner for Decision 1; the Chief AI for Decisions 2 to 7, which the project owner may overrule. The clinic owner was asked on 2026-12-29 to open the account and accept Amazon's agreement, and has not answered yet (`SKILL.md` §16.36, `clinic-questions.md` item 110).
- **Amended by:** ADR 0065 (2026-12-28): Amazon's notice service is used too, for undelivered email (Decision 3).
- **Supersedes:** ADR 0005 for the choice of Brevo and its plan, and ADR 0037 for the plan. **Amends:** ADR 0043 (staging sends through the clinic's Amazon account instead). What stays from them: no SMS, SMTP through `nodemailer` behind the `Mailer` interface, the content rules, the outbox, tracking off, the clinic owning the account, two-step sign-in, a separate staging key and staging's recipient list. An older record that says "Brevo" is read as "the email service".
- **Changes:** `SKILL.md` §2.13, §2.22, §3.5, §4.7, §4.23, §8.13 to §8.15, §16.2, §16.36, §16.39, §16.56, §16.77, §16.95 and §16.97, and the new §16.99; the PRD; the Brief; `infra/README.md`; the build plan; the clinic's questions; the privacy notice draft.
- **Date:** 2026-12-28
- **Deciders:** Project owner. Chief AI (Decisions 2 to 7).

## Context
- Brevo's terms (section 10.4) say customers agree not to use it for sensitive data in the sense of the GDPR's Articles 9 and 10, which cover health data. Our emails show that a family asks for or attends speech therapy. ADR 0005 did not weigh this.
- The project owner first asked whether Brevo could stay. The choices put to them were: ask Brevo in writing, send less in the emails, another service, or opening without the form. They chose to switch, and, after a comparison, Amazon SES.

## Options considered
Read on 2026-12-28 from each company's own pages. "None found" means none in the pages read, not a promise by the company.

| Service | Rule on health data | About 1,500 emails a month | Other points |
|---|---|---|---|
| **Amazon SES (chosen)** | None found in the SES section of the service terms, the acceptable use policy or the data agreement. On Amazon's list of services eligible for US health data (HIPAA) | US$0.24 (₱15), about ₱17 with 12% VAT | Sends from Singapore; a key can be limited to sending |
| Resend | None found; its data agreement marks sensitive data "Not applicable" | Free up to 100 a day; then US$20 | Data stored in the US |
| Zoho ZeptoMail | None found; its privacy policy was not read | First 10,000 emails free; later price not shown | |
| SMTP2GO | None found | US$10 | |
| Postmark | None found; its terms let it use message content to improve the service | US$15 | Data in the US |
| Mailgun, Mailjet | **Refused** without written consent and a separate agreement | | Ruled out |
| Brevo, with less in the emails | Still uncertain: every email comes from a speech therapy clinic | Free | The site would have to store requests, and a new family with no account could not see its session or Zoom link |

## Decision
1. **The website's emails go through Amazon SES, in the Singapore region** (`ap-southeast-1`), over SMTP. Brevo is not used and no Brevo account is made.
2. **The Amazon account belongs to the clinic** (as ADR 0037 decided for Brevo). The clinic owner opens it with their own email address and card, turns on two-step sign-in, and accepts Amazon's agreement. The project owner helps through a separate sign-in of their own, never the clinic owner's, and it is removed when it is no longer needed (`clinic-questions.md` item 111).
3. **Only the email service is used** in that account, with a budget alert at US$1 a month to the clinic owner.
4. **The website's key can only send email.** Staging and production each have their own. The clinic owner's sign-in makes them, in a guided session, because making one needs rights over the whole account that the project owner's sign-in must not have.
5. **Tracking stays off** (§8.13): no open or click tracking anywhere in the account, and Virtual Deliverability Manager's engagement tracking off. It is a switch in the account, so nobody has to ask the company. It is checked with a real test email before any real link is sent (§16.39).
6. **Email is not sent unprotected:** SES is set to refuse a delivery it cannot encrypt (its "TLS required" policy); its default would send it unencrypted.
7. **Until Amazon lifts its starting limit** the account can send only to addresses it has verified, at most 200 a day. That is enough for staging. Production waits for Amazon's approval.

## Consequences
- **Good:** the health-data ban is gone, families keep useful emails, the code change is small (host, port and key are settings), and tracking is under our control.
- **Bad / accepted:** the set-up is more technical than Brevo's. A card is needed. Amazon can refuse or delay the approval. Its terms (15.3) let it, or companies working for it, store and scan emails to block spam and harmful mail, and no period is given; the privacy notice must say so.
- With "TLS required", an email to a mail server that has no encryption is not delivered. Amazon accepts the email first and reports the failure afterwards, so the site records it as sent. Until the list of undelivered emails (§8.15) is built, only Amazon's notice email tells anyone (§16.99).
- The delivery-failure notices (§8.15, not built) come from Amazon in another form than Brevo's.

## Cost
US$0.16 per 1,000 emails, no monthly minimum: about ₱15 a month at 1,500 emails (₱63 per US$), about ₱17 with the 12% VAT Amazon adds when the account has no business TIN. With a TIN, Amazon does not add it and the clinic pays the 12% to the BIR itself.

## Follow-ups / open questions
- **Clinic owner:** agrees to open the account and accept Amazon's agreement (§16.36, item 110). No real family's email is sent before that.
- **Chief AI:** the set-up steps are in `email-service-setup.md`; not tried on a real account yet. ~~Ask Amazon how long emails and sending records are kept, for the privacy notice.~~ Not asked: the notice says plainly that we found no period (ADR 0065 Amendment 1, project owner, 2026-12-29).
- **Before Launch 1 (§16.99; decided by ADR 0065):** Amazon sends its notices of undelivered email to the website's sender address, and the domain has no mailbox yet. Someone must be able to receive and read them: if the clinic's copy of a request is not delivered, nothing else shows it, and that copy is the only one (§16.95). The notices hold a family's email address, so the mailbox company counts as one that handles family data.
- **Full-Stack Developer:** the settings examples and the comment in `smtp-mailer.ts` (this change). When the undelivered-email webhook is built: Amazon's notices, the data model's mentions of Brevo, and whether its `email_issue` values fit Amazon's notice types (`db/data-model.md`).
- **Not checked:** which Amazon company the clinic's contract is with; the current VAT treatment beyond Amazon's page (dated July 2025); Amazon's other way to send over SMTP ("Mail Manager"), which its key page now recommends.

## Sources (read 2026-12-28)
- Service terms, section 15: https://aws.amazon.com/service-terms/ · acceptable use: https://aws.amazon.com/aup/ · data agreement: https://d1.awsstatic.com/legal/aws-dpa/aws-dpa.pdf (searched for its health and sensitive-data words)
- HIPAA list: https://aws.amazon.com/compliance/hipaa-eligible-services-reference/
- Price: https://aws.amazon.com/ses/pricing/ · VAT: https://aws.amazon.com/tax-help/philippines/
- Regions: https://docs.aws.amazon.com/general/latest/gr/ses.html · approval and starting limit: https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html · key: https://docs.aws.amazon.com/ses/latest/dg/smtp-credentials.html · encryption: https://docs.aws.amazon.com/ses/latest/dg/security-protocols.html · undelivered-email notices: https://docs.aws.amazon.com/ses/latest/dg/monitor-sending-activity-using-notifications-email.html · test bounce: https://docs.aws.amazon.com/ses/latest/dg/send-an-email-from-console.html · custom MAIL FROM: https://docs.aws.amazon.com/ses/latest/dg/mail-from.html · SPF and DMARC: https://docs.aws.amazon.com/ses/latest/dg/send-email-authentication-spf.html, https://docs.aws.amazon.com/ses/latest/dg/send-email-authentication-dmarc.html · tracking: https://docs.aws.amazon.com/ses/latest/dg/vdm-settings.html
- Brevo: https://www.brevo.com/legal/termsofuse/ · Resend: https://resend.com/security, https://resend.com/legal/dpa · Postmark: https://postmarkapp.com/terms-of-service · Mailgun and Mailjet: https://www.mailgun.com/legal/terms/ (4.1) · SMTP2GO: https://www.smtp2go.com/terms/ · Zoho: https://www.zoho.com/zeptomail/terms.html

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-28 | First version | Chief AI, on the project owner's decision |
| 2026-12-28 | Guardian run 4: who makes the keys (Decision 4), undelivered emails (§16.99), §16.77 in the list of changes | Chief AI |
| 2026-12-28 | Guardian run 5: the notices hold personal data; sources for the test bounce and custom MAIL FROM | Chief AI |
| 2026-12-28 | Amended by ADR 0065 (notices of undelivered email) | Chief AI |
