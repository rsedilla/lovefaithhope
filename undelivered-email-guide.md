# How to read a "not delivered" notice

For: clinic owner · 2026-12-29 · **Draft: not set up yet, and we have not seen a real notice.** Names on Amazon's screens may differ a little. Rules: `SKILL.md` §8.26, ADR 0065.

**What it is:** Amazon sends the website's emails. When one can't be delivered, or is marked as spam, Amazon emails a notice to your two inboxes. **A notice about your clinic inbox may mean a lost request, so deal with it the same day if you can.**

## 1. Find three things
The notice is a block of technical text. You need only three lines. On a computer, press Ctrl+F and search for the words on the left.

| Search for | It tells you |
|---|---|
| `emailAddress` | **Which address** had the problem |
| `bounceType` or `Complaint` | **What happened** (part 3) |
| `Reply-To` | **Whom to write to**, when the address is your clinic inbox |

Part of a **made-up** notice:

```text
"notificationType":"Bounce",
"bounceType":"Permanent",
"bounceSubType":"General",
"emailAddress":"clinic-inbox@example.com"      <- the clinic inbox had the problem
...
"name":"Subject",  "value":"New assessment request from the website"
"name":"Reply-To", "value":"family@example.com"      <- the family to write to
```

## 2. What to do
| The address is | What it means | Do this |
|---|---|---|
| **Your clinic inbox** | A family's request may be lost. The website has no copy | Look for the request in your inbox and spam folder. Not there? Write a **new email** to the `Reply-To` address and ask for the request again. Then read part 3 |
| **A family's address** | Only their confirmation email failed. They may have typed the address wrong | Find their request in your clinic inbox and phone them |
| **Ends in `simulator.amazonses.com`** | It is our own test | Nothing |

If the sender in the notice (`From`) says staging, it is also a test, with made-up data.

## 3. Is your clinic inbox blocked?
Only for notices about **your clinic inbox**:

| The notice says | It means | Do this |
|---|---|---|
| `Transient` or `Undetermined` | Amazon could not deliver this email. The inbox may be full, for example | Fix the cause. The inbox is not blocked |
| `Permanent` | Your inbox refused the email for good. **Amazon now blocks it** | Unblock it, below |
| `Complaint` | An email in it was marked as spam. **Amazon now blocks it** | Unblock it, below |
| also `OnAccountSuppressionList` or `Suppressed` | The email was **never sent**, because the inbox was already blocked | Unblock it, below, and write to **every** family in these notices |

**To unblock it.** Every new request is lost until you do this:
1. Fix the cause. If an email was marked as spam, mark it as "not spam".
2. Type https://console.aws.amazon.com/ses/ in your browser yourself, sign in, and choose the region **Singapore**.
3. Under **Configuration**, open **Suppression list**. Tick your clinic inbox's address and choose **Remove**.
4. Send a request on the website with made-up data. If it doesn't arrive, call the project owner: Amazon may hold the address for up to 14 days on a second list that nobody can open.

## 4. The test, every 3 months
The project owner does this while they help with the Amazon account. After that, it is yours. Also do it after any change to the notices in Amazon.
1. Sign in as in part 3. Under **Configuration**, open **Identities** and choose `lfhspeechtherapy.com`.
2. Choose **Send test email**. Use the website's own sender address, and the scenario **Bounce**.
3. A notice must reach **both** inboxes. If one is missing, look in its spam folder, then call the project owner.

## 5. Always
- **Never mark a website email or a notice as spam,** and don't click "unsubscribe" in a notice.
- **Never sign in from a link in an email.** A false notice can look real. Type the address yourself.
- **Don't forward a notice or post a picture of it.** It shows a family's email address and details of our server.
- **Delete a notice once you have dealt with it,** at the latest in your monthly check and never after 90 days (our suggestion, until you decide: item 113).
- **No notice doesn't prove that all is well.** A request in your spam folder makes no notice. Look in that folder often, above all if your inbox is Gmail: Gmail doesn't tell Amazon when an email is marked as spam.
- If your clinic inbox refuses a **notice**, Amazon stops sending notices to it for 7 days. Watch your second inbox.

**Not sure?** Call the project owner, and keep the notice until you have talked.

---
*For the project owner. Read on 2026-12-29: [example notices](https://docs.aws.amazon.com/ses/latest/dg/notification-examples.html), [what each word means](https://docs.aws.amazon.com/ses/latest/dg/notification-contents.html), [block list](https://docs.aws.amazon.com/ses/latest/dg/sending-email-suppression-list.html), [second list](https://docs.aws.amazon.com/ses/latest/dg/sending-email-global-suppression-list.html), [test email](https://docs.aws.amazon.com/ses/latest/dg/send-an-email-from-console.html), [notices by email](https://docs.aws.amazon.com/sns/latest/dg/sns-email-notifications.html). At set-up, compare this guide with the first real test notice and correct it. Never put a real notice in this public repository.*
