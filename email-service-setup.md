# Setting up the website's email service (Amazon SES)

For: clinic owner and project owner · 2026-12-28 · **Draft: not sent yet, and not tried on a real account.** Names on Amazon's screens may differ a little. Rules: `SKILL.md` §2.22 and §8.26, ADR 0064, ADR 0065.

**Never send a password, card number or key by chat or email.**

## Part 1. Clinic owner: open the account (once)
Before you start: points 1 and 5 of `clinic-questions-launch-1.md` are answered. Have ready: your email address, your phone, a bank card, and the clinic's TIN if you want to give it.

1. Go to https://aws.amazon.com and choose **Create account**. Use your own email address and a new, long password. Only you keep them.
2. Read Amazon's agreement before you accept it. Its data agreement is part of it.
3. Give the clinic's name and address, and your card. If Amazon asks about a support plan, choose the free one.
4. Turn on **two-step sign-in** for this main sign-in, with an authenticator app.
5. Make a **budget alert** of US$1 a month, sent to your email.
6. TIN: with the clinic's business TIN in **Tax Settings**, Amazon doesn't add the 12% VAT and the clinic pays it to the BIR itself. Without it, Amazon adds it to the bill. Ask whoever does the clinic's taxes.
7. Make a **separate sign-in for the project owner**, also with two-step sign-in, that can use only the email service and the notice service (Amazon SNS). The project owner guides you through this step. Never share your own sign-in.
8. Later, when the project owner has done Part 2 steps 1 to 3: make a **sending key** (SMTP credentials) with your own sign-in, together with the project owner. There are two, made at different times: **staging's now, and production's only when its `.env` exists on the server** (`go-live-checklist.md` step E7). Only your sign-in may do this, because it needs rights over the whole account. Each key may only send email. Amazon shows a key once: it is pasted straight into its `.env` on the server (Part 3), and any downloaded copy is deleted.

## Part 2. Project owner: set up the email service, with your own sign-in
1. Choose the region **Asia Pacific (Singapore)**, `ap-southeast-1`. The settings and keys belong to one region.
2. In Amazon SES, add the domain `lfhspeechtherapy.com` and copy the records it gives (DKIM) into the domain's settings. **Replace** the parked email records there now (no-mail MX, SPF `-all`, DMARC `reject`), with the Chief AI, one record at a time:
   - DKIM: the records Amazon gives.
   - DMARC: start with `p=none`, tighten later (ADR 0005 Decision 4).
   - SPF: turn on Amazon's "custom MAIL FROM domain" with a subdomain used for nothing else, for example `bounce.lfhspeechtherapy.com`, so SPF is on the clinic's own domain (`SKILL.md` §8.14). Copy the two records Amazon shows for that subdomain (an MX to `feedback-smtp.ap-southeast-1.amazonses.com` and an SPF text `v=spf1 include:amazonses.com ~all`). For "Behavior on MX failure" choose the default MAIL FROM domain, so a DNS mistake doesn't stop emails.
   - The main domain's own SPF record can stay `-all`: Amazon sends with the subdomain's SPF, and nothing else sends from the main domain.
   - MX: the no-mail record must go, because some mail companies reject email from a domain that has it. Add no other MX to the main domain: it has no mailbox (ADR 0065).
3. Make a configuration set with **TLS required**, and make it the domain's default. Turn off open and click tracking, and Virtual Deliverability Manager's engagement tracking. Don't delete this set while the domain uses it, or sending fails. Check that the account's **Suppression list** is on for both bounces and complaints (Amazon's default for new accounts) and that this set doesn't override it: while it is on, removing an address from it is enough to unblock it.
4. **Undelivered emails** (`SKILL.md` §8.26; only after the clinic owner answered item 113). Amazon sends a notice to two inboxes the clinic owner owns:
   - In Amazon SNS, in the same region (Singapore), make one topic of the type **Standard**. In its access policy, allow Amazon SES to publish to it, for this account and this domain only (Amazon's sample policy: https://docs.aws.amazon.com/ses/latest/dg/configure-sns-notifications.html).
   - Subscribe the two addresses, with the protocol **Email**. Each gets a "Confirm subscription" email. **Nobody clicks the link in it.** The clinic owner copies the link's address from each email, and it is pasted in the Amazon console: Subscriptions, choose the pending one, **Confirm subscription**. Only this way does unsubscribing need the Amazon sign-in; otherwise a mail scanner could stop the notices by itself.
   - In Amazon SES, on the domain's **Notifications** tab, choose the topic for **Bounce** and for **Complaint**, and tick **Include original email headers** for both. Then turn **Email Feedback Forwarding** off.
   - Check that the topic has only these two subscribers, and check it again when the project owner's sign-in is removed.
   - Repeat the test bounce of step 5 every 3 months (the project owner while they have a sign-in, then the clinic owner with the guide), and after any change to the topic or its access: Amazon can go back to sending notices to the sender address, where nobody reads them.
   - Then do Part 1 step 8 with the clinic owner, for staging's key only.
5. While the account is still limited, verify every address staging will email (the test address, and staging's `CLINIC_INBOX` if it is on the list). Never add the **sender** addresses (`staging@…` or the live one) on their own: a separately added sender does not use the domain's settings, so "TLS required" could be lost. Then, **only if the clinic owner said yes to test emails (point 5)**, switch staging to `smtp` (`infra/README.md`, "Notes") and send test emails with made-up data. Check that the links are not rewritten and that no tracking picture is in the email. Then test an undelivered email: in Amazon SES choose **Send test email** on the domain, with the live sender address as the sender and the **Bounce** scenario. This works before Amazon's approval. The notice must reach **both** inboxes from step 4 and show the original headers. Then click the unsubscribe link in one of them: Amazon must refuse it, and both addresses must still be subscribed.
6. Ask for **production access**: transactional email, the website's address, only people who asked for it, and how undelivered emails are handled. Describe only what really exists on that day. The first answer comes within 96 hours; they may ask more. We don't bring up that the sender address has no mailbox (ADR 0065 Amendment 1). If Amazon asks, give a true answer. If it objects, stop: the fallback is a mailbox (option B).

## Part 3. Put a sending key on the server (project owner)
In the hPanel web console, one box at a time. Nothing of the key shows while you paste, and nothing stays in the shell history.

1. Choose the file, **once**. For staging:
   ```
   f=/opt/lfh/staging/.env; ls "$f"
   ```
   Or for the live site:
   ```
   f=/opt/lfh/prod/.env; ls "$f"
   ```
   It must print the file's name. If not, stop. The next boxes all use this choice; in a new console window, do this box again.
2. The key's user name:
   ```
   [ -f "$f" ] && read -rs -p 'SMTP user name: ' v && sed -i '/^SMTP_USER=/d' "$f" && printf "SMTP_USER='%s'\n" "$v" >> "$f"; unset v; echo
   ```
3. The key's password:
   ```
   [ -f "$f" ] && read -rs -p 'SMTP password: ' v && sed -i '/^SMTP_PASS=/d' "$f" && printf "SMTP_PASS='%s'\n" "$v" >> "$f"; unset v; echo
   ```
4. The sender, in the form `Name <address>`, with no apostrophe ('). For the live site: as approved by the clinic owner. For staging: the sender of `SKILL.md` §2.13. This one shows while you paste:
   ```
   [ -f "$f" ] && read -r -p 'Sender: ' v && sed -i '/^MAIL_FROM=/d' "$f" && printf "MAIL_FROM='%s'\n" "$v" >> "$f"; unset v
   ```
5. The inbox that receives the requests. On staging this is a test address, **never the clinic's inbox**:
   ```
   [ -f "$f" ] && read -r -p 'Inbox: ' v && sed -i '/^CLINIC_INBOX=/d' "$f" && printf "CLINIC_INBOX='%s'\n" "$v" >> "$f"; unset v; clear
   ```
6. Check, without showing a value. It must print `4`:
   ```
   grep -cE "^(SMTP_USER|SMTP_PASS|MAIL_FROM|CLINIC_INBOX)='.+'$" "$f"
   ```
7. Copy the user name and the password into the password manager too, before Amazon's page is closed.

**Staging needs more before it can send:** the mail server's address and port, the list of test addresses, and the switch to `smtp` last. The Chief AI gives those boxes on the day; they restart staging and its password-protected copy together (`docker compose up -d api preview-api`). Until the switch, staging keeps sending nothing.

## Before any real family's email is sent
- [ ] The clinic owner accepted the agreement (`SKILL.md` §16.36).
- [ ] Amazon approved production access.
- [ ] Tracking confirmed off with a real test email (§16.39).
- [ ] Amazon's test bounce brought a notice to both inboxes, and the unsubscribe link was refused (§8.26).
- [ ] The clinic owner agreed to the notices, and the second inbox's company and how long notices are kept are settled (§16.99, §16.98).
- [ ] The clinic owner has the one-page guide to reading a notice (`undelivered-email-guide.md`), corrected against the first real test notice.
- [ ] The privacy notice names Amazon and is approved (§16.98).

## If the clinic inbox itself is blocked
This happens in two cases. A notice about the clinic inbox's address shows `"bounceType":"Permanent"` (the inbox refused an email for good) or `"notificationType":"Complaint"` (an email in it was marked as spam). Amazon has then put that inbox on its block list and sends nothing more to it. Every new request is lost until this is done:
1. For **every** notice about the clinic inbox, look for that request in the inbox and its spam folder. If it is not there, write to the family in the notice (`Reply-To`) and ask for their request again. A notice that shows `OnAccountSuppressionList`, of either kind, means Amazon never sent the email.
2. Find out why, and fix it. If the email was marked as spam, mark it as "not spam". Never mark a website email as spam.
3. In Amazon SES, in Singapore, open the **Suppression list** and remove the clinic inbox's address.
4. Send a test request with made-up details, but with the second inbox's address as the email: a made-up address could belong to a real person, or bounce. Check that it reaches the clinic inbox, then delete it.
5. If it doesn't arrive, or a notice shows `Suppressed`, check that the account's suppression list is still on for bounces and complaints and that the configuration set doesn't override it (Part 2 step 3).
