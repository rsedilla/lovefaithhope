# ADR 0065: Amazon sends notices of undelivered email to two inboxes the clinic owner owns; no mailbox is bought

- **Status:** Accepted (2026-12-28), with Amendment 1 (2026-12-29, project owner: Amazon is not asked): the project owner for Decisions 1 and 2; the Chief AI for Decisions 3 to 9, which the project owner may overrule. The clinic owner was asked on 2026-12-29 and has not answered yet (`SKILL.md` §16.99, `clinic-questions.md` item 113). Not set up, and not tried on a real account.
- **Amends:** ADR 0064 Decision 3 (only the email service is used in the clinic's Amazon account: now also its notice service, for this one use) and its follow-up about the sender address.
- **Changes:** `SKILL.md` §2.22, §16.36, §16.98 and §16.99, and the new §8.26; the PRD ("Done when: Launch 1"); `infra/README.md`; `email-service-setup.md`; the clinic's questions; the privacy notice draft.
- **Date:** 2026-12-28
- **Deciders:** Project owner. Chief AI (Decisions 3 to 9).

## Context
- The website emails each assessment request to the clinic and keeps no copy (`SKILL.md` §8.16). Amazon accepts an email first and reports a failure afterwards, so the site shows "sent" even if the clinic's copy never arrives.
- By default Amazon sends its notices to the website's sender address. The domain `lfhspeechtherapy.com` has no mailbox. The list of undelivered emails (§8.15) is a Launch 2 page and is not built.
- A notice sent only to the clinic inbox fails too when that inbox is the one with the problem.

## Options considered
| Option | Cost | Good | Bad |
|---|---|---|---|
| **A. Amazon's notice service (SNS) sends to two inboxes the clinic owner owns (chosen)** | ₱0 up to 1,000 notices a month in Singapore, then US$2 per 100,000 | No new mailbox to check; the email's text is not in the notice; it is in the clinic's own account | The notice looks technical; an unsubscribe link in each one; the sender address can't receive mail |
| B. A Hostinger mailbox for the sender address | Starter: ₱912 for 48 months, then ₱49 a month, before VAT | A normal mailbox | Bought in the project owner's account for now; one more mailbox to check; Hostinger's data agreement lets a customer upload sensitive data but leaves the safeguards to the customer, and lists other companies that may handle the data |
| C. Another mail company (for example Zoho Mail) | Not confirmed on its own pages | | One more company that handles families' data |

## Decision
1. **No mailbox is bought** for the sender address.
2. **Amazon sends each notice to two inboxes the clinic owner owns:** the clinic inbox and a second one. The project owner's address is not one of them.
3. **How:** one Amazon SNS topic in Singapore (`ap-southeast-1`), in the clinic's Amazon account, set for bounces and complaints on the domain `lfhspeechtherapy.com`. The topic is used for nothing else and has no other subscriber.
4. **The original email headers are included.** The clinic's copy of a request has the family's email address as its `Reply-To`, so when that copy is lost, the notice still shows whom to write to.
5. **Unsubscribing needs the clinic's Amazon sign-in.** Every notice has an unsubscribe link, and a mail scanner can open it by itself. Each address is confirmed in the Amazon console, not with the link in the email, which switches this protection on.
6. **Once both notice types go to the topic, Amazon's "email feedback forwarding" is turned off,** because the sender address can't receive mail.
7. **The domain's no-mail MX record is removed and no other MX is added to the main domain.** Mail systems may reject email from a domain with a no-mail record (RFC 7505, 4.2). The main domain's SPF can stay `-all`, because Amazon sends with the `bounce.` subdomain's own SPF (`email-service-setup.md`).
8. **When the clinic inbox itself is blocked, it must be unblocked.** Amazon puts an address on a block list when it refused an email for good, or when its owner marked an email as spam, and stops sending to it until someone removes it. So after such a notice about the clinic inbox: fix the cause, remove the address from Amazon's list, and send a test.
9. **The test bounce is repeated every 3 months, and after any change to the topic or its access.** The project owner does it while they have a sign-in to the Amazon account, then the clinic owner, with the guide.

## Consequences
- **Good:** a failed copy of a request reaches a person, by two ways, for free, and the family can still be answered.
- **Good:** the family's name, phone number, answers and message are not in the notice.
- **Bad / accepted:** the notice is a block of technical text. The clinic owner gets a one-page guide.
- **Bad / accepted:** it is not a guarantee. Amazon retries a notice email for about 6 hours, then gives up. An email that arrives in the spam folder makes no notice at all.
- **Bad / accepted:** the notices can stop later without a word. If the topic is deleted or Amazon SES loses its permission to use it, Amazon goes back to sending notices to the sender address, which has no mailbox. The repeated test (Decision 9) is how we would find out.
- **Bad / accepted:** someone who writes a new email to the sender address gets no answer. A reply goes to the clinic inbox (`Reply-To`, §8.14).
- **Staging** uses the same domain, so its failed test emails also bring notices to these inboxes. They hold made-up data, and the sender name says staging.
- **Privacy:** a notice shows an email address and a subject that says it was about the clinic. The company behind the second inbox joins the privacy notice if it is a different one (§16.98). A notice also holds our server's internet address and the Amazon account's number.
- **Risk, accepted by the project owner (Amendment 1): Amazon's terms for its email service** (15.4) let it suspend the service, or block emails, if "the source or ReturnPath email address" given for bounces or complaints "is not successfully receiving email". Our sender address can't receive email. We think this design is allowed: Amazon's own guide offers the notice service instead of notices by email, and the bounce subdomain's mail goes to Amazon. That is our reading, not Amazon's answer, and a suspension would stop every email. We don't ask Amazon (Amendment 1). If it objects, option B is the fallback.
- **Amazon's terms for this service** (11.6) forbid sending "sensitive financial or identifying information (such as social security numbers)". We read an email address as not of that kind; this is our reading, not Amazon's answer. No such number is ever in an email header of ours.
- **Launch 2:** the list of §8.15 stays planned. This does not replace it.

## Cost
₱0 a month at our volume.

## Follow-ups / open questions
- **Clinic owner (§16.99, item 113):** agrees, names the second inbox and its company, and decides how long notices are kept.
- ~~**Project owner, with the Chief AI, before asking for production access:** ask Amazon whether a sender address with no mailbox is all right when notices go through its notice service (15.4).~~ Not done (Amendment 1).
- **Chief AI, before Launch 1:** the one-page guide "how to read a notice". It includes the unblocking steps, the 3-month test, what `OnAccountSuppressionList` means (the email was never sent, so write to the family), and "never mark a website email as spam". It uses a made-up notice: a real one, or a picture of it, is never put in this public repository. *Drafted 2026-12-29: `undelivered-email-guide.md`; compare it with the first real test notice.* Amazon is not asked how long it keeps notices (Amendment 1).
- **Company names (§16.36):** the terms (11.2 and 15.1) say parts of both services in Singapore are sold and provided by AMCS SG PRIVATE LIMITED, a company related to Amazon Web Services. To confirm from the agreement.
- **At set-up:** the test bounce reaches **both** inboxes and shows the headers; the unsubscribe link is refused; the topic has only the two subscribers. When the project owner's sign-in is removed, check the subscribers again.
- **Not checked:** what a real notice looks like, and whether the clinic owner finds it usable. If not, option B is the fallback.

## Amendment 1 (2026-12-29, project owner): Amazon is not asked
1. **We send Amazon no question or message about the sender address with no mailbox**, and we don't bring it up in the request for production access. The project owner decided this after the risk above was explained (their words: "no email or words to amazon final").
2. **We don't ask Amazon how long it keeps emails, sending records and notices.** The privacy notice says plainly that we found no period in Amazon's terms or pages.
3. **What stays (Chief AI's reading):** the request for production access itself, because without it Amazon sends only to verified addresses. Everything in it is true, and if Amazon asks about the sender address, it gets a true answer.

**Accepted risk:** our reading of 15.4 stays unconfirmed, also after Amazon approves production access. A suspension would stop every email, sign-in codes and booking emails included. If Amazon objects, the project owner decides again, with option B as the fallback.

## Sources (read 2026-12-28)
- Notices: https://docs.aws.amazon.com/ses/latest/dg/monitor-sending-activity-using-notifications-email.html · set-up and headers: https://docs.aws.amazon.com/ses/latest/dg/configure-sns-notifications.html · contents: https://docs.aws.amazon.com/ses/latest/dg/notification-contents.html
- Unsubscribe protection: https://repost.aws/knowledge-center/prevent-unsubscribe-all-sns-topic · retries: https://docs.aws.amazon.com/sns/latest/dg/sns-message-delivery-retries.html
- Block list: https://docs.aws.amazon.com/ses/latest/dg/sending-email-suppression-list.html
- Price: https://aws.amazon.com/sns/pricing/ and Amazon's price file for Singapore · terms, sections 11 and 15: https://aws.amazon.com/service-terms/
- No-mail MX record: https://www.rfc-editor.org/rfc/rfc7505
- Hostinger: https://www.hostinger.com/ph/business-email · https://www.hostinger.com/legal/dpa

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-28 | First version | Chief AI, on the project owner's decision |
| 2026-12-28 | Guardian run 1: Amazon's terms 15.4, spam complaints also block, notices can stop later, the guide, company names | Chief AI |
| 2026-12-28 | Guardian run 2: who repeats the test (Decision 9), families after a block, Amazon's answer in §16.99 | Chief AI |
| 2026-12-29 | Amendment 1: Amazon is not asked about the sender address or how long it keeps data | Chief AI, on the project owner's decision |
