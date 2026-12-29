# How to read a "not delivered" notice

For: clinic owner · 2026-12-29 · **Draft: not set up yet, and we have not seen a real notice.** Names on Amazon's screens may differ a little. Rules: `SKILL.md` §8.26, ADR 0065.

**This guide applies only if you say yes to item 113** in `clinic-questions-launch-1.md`.

**What it is:** Amazon sends the website's emails. When one can't be delivered, or is marked as spam, Amazon emails a notice to your two inboxes. **A notice about your clinic inbox may mean a lost request, so deal with it the same day if you can.**

## 1. Find these lines
The notice is a block of technical text. You need only a few lines. On a computer, press Ctrl+F and search for the words on the left.

| Search for | It tells you |
|---|---|
| `"From"` | **Is it only a test?** If the sender says staging, the data is made up and there is no family to write to. Tests should never go to your clinic inbox: if that is the address, call the project owner the same day, and read part 3, because it may be blocked |
| `emailAddress` | **Which address** had the problem |
| `bounceType`, `Complaint` and `SubType` | **What happened** (part 3) |
| `Reply-To` | **Whom to write to**, when the address is your clinic inbox |

Part of a **made-up** notice:

```text
"notificationType":"Bounce",
"bounceType":"Permanent",
"bounceSubType":"General",
"emailAddress":"clinic-inbox@example.com"      <- the clinic inbox had the problem
...
"name":"From",     "value":"website@example.com"
"name":"Subject",  "value":"New assessment request from the website"
"name":"Reply-To", "value":"family@example.com"      <- the family to write to
```

## 2. What to do
| The address is | What it means | Do this |
|---|---|---|
| **Ends in `simulator.amazonses.com`** | It is our own test | Nothing |
| **Your clinic inbox** | A family's request may be lost. The website has no copy | Look for the request in your inbox and spam folder. Not there? Write a **new email** to the `Reply-To` address and ask for the request again. Then read part 3 |
| **A family's address,** with `bounceType` | Only their confirmation email failed. They may have typed the address wrong | Find their request in your clinic inbox and phone them |
| **A family's address,** with `Complaint` | The confirmation arrived, and somebody marked it as spam. Perhaps they never sent a request | Phone them only if their request is in your clinic inbox |

## 3. Is your clinic inbox blocked?
Only for notices about **your clinic inbox**:

| The notice says | It means | Do this |
|---|---|---|
| `Transient` or `Undetermined` | The email may not have arrived. The inbox may be full, for example. With `AutoReply`, it only means an automatic answer was on | Fix the cause. The inbox is not blocked |
| `Permanent` | Your inbox refused the email for good. **Amazon now blocks it** | Unblock it, below |
| `Complaint` | An email in it was marked as spam. **Amazon now blocks it** | Unblock it, below |
| also `OnAccountSuppressionList` | The email was **never sent**, because the inbox was already blocked | Unblock it, below, and write to **every** family in these notices |
| also `Suppressed` | The email was **never sent**, for a reason you can't fix yourself | Write to **every** family in these notices, and call the project owner the same day |

**To unblock it.** Every new request is lost until you do this:
1. Fix the cause. If an email was marked as spam, mark it as "not spam".
2. Type https://console.aws.amazon.com/ses/ in your browser yourself, sign in, and choose the region **Singapore**.
3. Under **Configuration**, open **Suppression list**. Tick your clinic inbox's address and choose **Remove**. If it is not in the list, call the project owner the same day.
4. Send a request on the website with made-up details, but type **your second inbox's address** as the email: a made-up address could belong to a real person. Check that the request reaches your clinic inbox, then delete it. If it doesn't arrive, call the project owner the same day.

## 4. The test, every 3 months
The project owner does this while they help with the Amazon account. After that, it is yours. Also do it after any change to the notices in Amazon.
1. Sign in as in part 3. Under **Configuration**, open **Identities** and choose `lfhspeechtherapy.com`.
2. Choose **Send test email**. As the sender, use ________ (filled in at set-up). Choose the scenario **Bounce**, and type any made-up subject and text.
3. A notice must reach **both** inboxes. If one is missing, look in its spam folder, then call the project owner.

## 5. Always
- **Never mark a website email or a notice as spam,** and don't click "unsubscribe" in a notice.
- **Never sign in from a link in an email.** A false notice can look real. Type the address yourself.
- **Don't forward a notice or post a picture of it.** It shows a family's email address and details of our server.
- **Delete a notice once you have dealt with it,** at the latest in your monthly check, and never keep it longer than 90 days (our suggestion, until you decide: item 113).
- **No notice doesn't prove that all is well.** A request in your spam folder makes no notice. Look in that folder often, above all if your inbox is Gmail: Gmail doesn't tell Amazon when an email is marked as spam.
- If your clinic inbox refuses a **notice**, Amazon stops sending notices to it for 7 days. Watch your second inbox.

**Not sure?** Call the project owner, and keep the notice until you have talked.

---
*For the project owner. Read on 2026-12-29: [example notices](https://docs.aws.amazon.com/ses/latest/dg/notification-examples.html), [what each word means](https://docs.aws.amazon.com/ses/latest/dg/notification-contents.html), [block list](https://docs.aws.amazon.com/ses/latest/dg/sending-email-suppression-list.html), [Amazon's own block list](https://docs.aws.amazon.com/ses/latest/dg/sending-email-global-suppression-list.html), [test email](https://docs.aws.amazon.com/ses/latest/dg/send-an-email-from-console.html), [notices by email](https://docs.aws.amazon.com/sns/latest/dg/sns-email-notifications.html). Because of `Suppressed`: Amazon also keeps a list for all its customers, which nobody can open; our account's own list replaces it while that list is on (`email-service-setup.md`, Part 2 step 3). At set-up, fill in the sender address and compare this guide with the first real test notice and correct it. Never put a real notice in this public repository. Update this guide before Launch 2, when other emails can fail too.*
