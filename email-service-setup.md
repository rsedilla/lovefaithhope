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
8. Later, when the project owner has done Part 2 steps 1 to 3: make **two sending keys** (SMTP credentials) with your own sign-in, one for staging and one for production, together with the project owner. Only your sign-in may do this, because it needs rights over the whole account. Each key may only send email. Amazon shows a key once: it is typed straight into its `.env` on the server, and any downloaded copy is deleted.

## Part 2. Project owner: set up the email service, with your own sign-in
1. Choose the region **Asia Pacific (Singapore)**, `ap-southeast-1`. The settings and keys belong to one region.
2. In Amazon SES, add the domain `lfhspeechtherapy.com` and copy the records it gives (DKIM) into the domain's settings. **Replace** the parked email records there now (no-mail MX, SPF `-all`, DMARC `reject`), with the Chief AI, one record at a time:
   - DKIM: the records Amazon gives.
   - DMARC: start with `p=none`, tighten later (`SKILL.md` §8.14).
   - SPF: Amazon's default setting passes SPF with its own domain, and DMARC then relies on DKIM. For SPF on our own domain, Amazon needs a "custom MAIL FROM" subdomain with its own MX and SPF records. `NOT CHECKED`: the exact values; the Chief AI reads Amazon's page with you on the day.
   - MX: the no-mail record must go, because the sender address must be able to receive mail (step 4). The new value comes from the company that runs that mailbox.
3. Make a configuration set with **TLS required**, and make it the domain's default. Turn off open and click tracking, and Virtual Deliverability Manager's engagement tracking. Don't delete this set while the domain uses it, or sending fails.
4. **Undelivered emails:** Amazon sends its notices to the sender address. Make sure a person can receive and read mail there (`SKILL.md` §16.99, still to settle), and leave Amazon's "email feedback forwarding" on. Then do Part 1 step 8 with the clinic owner.
5. While the account is still limited, verify every address staging will email (the test address, and staging's `CLINIC_INBOX` if it is on the list). Never add the **sender** addresses (`staging@…` or the live one) on their own: a separately added sender does not use the domain's settings, so "TLS required" could be lost. Then, **only if the clinic owner said yes to test emails (point 5)**, switch staging to `smtp` (`infra/README.md`, "Notes") and send test emails with made-up data. Check that the links are not rewritten and that no tracking picture is in the email.
6. Ask Amazon for **production access**: transactional email, the website's address, only people who asked for it, and how undelivered emails are handled. Describe only what really exists on that day. The first answer comes within 96 hours; they may ask more.

## Before any real family's email is sent
- [ ] The clinic owner accepted the agreement (`SKILL.md` §16.36).
- [ ] Amazon approved production access.
- [ ] Tracking confirmed off with a real test email (§16.39).
- [ ] A test email to an address that doesn't exist brought a notice to a person who reads it (§16.99).
- [ ] The privacy notice names Amazon and is approved (§16.98).
