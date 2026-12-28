# Setting up the website's email service (Amazon SES)

For: clinic owner and project owner · 2026-12-28 · **Draft: not sent yet, and not tried on a real account.** Names on Amazon's screens may differ a little. Rules: `SKILL.md` §2.22, ADR 0064.

**Never send a password, card number or key by chat or email.**

## Part 1. Clinic owner: open the account (once)
Before you start: points 1 and 5 of `clinic-questions-launch-1.md` are answered. Have ready: your email address, your phone, a bank card, and the clinic's TIN if you want to give it.

1. Go to https://aws.amazon.com and choose **Create account**. Use your own email address and a new, long password. Only you keep them.
2. Read Amazon's agreement before you accept it. Its data agreement is part of it.
3. Give the clinic's name and address, and your card. If Amazon asks about a support plan, choose the free one.
4. Turn on **two-step sign-in** for this main sign-in, with an authenticator app.
5. Make a **budget alert** of US$1 a month, sent to your email.
6. TIN: with the clinic's business TIN in **Tax Settings**, Amazon doesn't add the 12% VAT and the clinic pays it to the BIR itself. Without it, Amazon adds it to the bill. Ask whoever does the clinic's taxes.
7. Make a **separate sign-in for the project owner**, also with two-step sign-in, that can use only the email service. The project owner guides you through this step. Never share your own sign-in.

## Part 2. Project owner: set up the email service, with your own sign-in
1. Choose the region **Asia Pacific (Singapore)**, `ap-southeast-1`. The settings and keys belong to one region.
2. In Amazon SES, add the domain `lfhspeechtherapy.com` and copy the records it gives (DKIM) into the domain's settings. **Replace** the parked email records there now (no-mail MX, SPF `-all`, DMARC `reject`), with the Chief AI, one record at a time.
3. Make a configuration set with **TLS required**, and make it the domain's default. Turn off open and click tracking, and Virtual Deliverability Manager's engagement tracking. Don't delete this set while the domain uses it, or sending fails.
4. Make **two sending keys** (SMTP credentials), one for staging and one for production. Each may only send. Type each one straight into its `.env` on the server.
5. While the account is still limited, verify every address staging will email (the test address, and staging's `CLINIC_INBOX` if it is on the list). Never add the **sender** addresses (`staging@…` or the live one) on their own: a separately added sender does not use the domain's settings, so "TLS required" could be lost. Then switch staging to `smtp` (`infra/README.md`, "Notes") and send test emails with made-up data. Check that the links are not rewritten and that no tracking picture is in the email.
6. Ask Amazon for **production access**: transactional email, the website's address, only people who asked for it, and how undelivered emails are handled. The first answer comes within 96 hours; they may ask more.

## Before any real family's email is sent
- [ ] The clinic owner accepted the agreement (`SKILL.md` §16.36).
- [ ] Amazon approved production access.
- [ ] Tracking confirmed off with a real test email (§16.39).
- [ ] The privacy notice names Amazon and is approved (§16.98).
