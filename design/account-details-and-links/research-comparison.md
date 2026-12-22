# Account details and contact links: how real products do it

Research done 2026-12-22 by the UI/UX & Content Designer, before the options (`SKILL.md` §13.14, ADR 0021). It covers the two screens owed by ADR 0054 "Follow-ups":

- **Screen A (parent):** a parent with a portal account changes their own name and phone (§3.17, ADR 0054 Decision 6).
- **Screen B (clinic office):** a coordinator or admin corrects a wrong relationship between a contact and a client, or ends a wrong contact–client link (§3.22, §3.23, `link_status` `revoked`).

**Method.** Web searches, then the products' own public help pages and published guidance. Public pages only: no sign-ups, trials, log-ins, forms or downloads (§13.14). Where only a search summary could be read, the row says so. **Patterns only (§13.13):** no text, images, colours or logos are taken from these products.

**Screenshots.** The real edit screens of these products are behind log-ins; their help pages are text. `research/` holds no product screenshots for that reason.

---

## 1. Changing your own name and phone

| Product or guide | What the person can change alone | Checks and notices | Source |
|---|---|---|---|
| **Epic MyChart** (patient portal used by many US hospitals) | Phone and email in "Personal Information", from the menu. **The legal name is not self-service at most hospitals:** Cleveland Clinic says you can't change your first and last name in MyChart and must call; others send you to a support line or medical records. If you can't make a change yourself, you contact the help desk. | The help page doesn't say whether a password or notice is involved. | [MyChart: change email or phone](https://www.mychart.org/l/en-us/help/change-email-phone/) · [Cleveland Clinic: features and navigation](https://my.clevelandclinic.org/resources/mychart-features-and-navigation-troubleshooting) (search summary) · [UH: MyChart FAQ](https://www.uhhospitals.org/myuhcare/faqs/viewing-my-health-information-faq) (search summary) |
| **PowerSchool** parent portal (US schools) | A parent edits contact details in the portal, but it is **sent as an update request** that school staff approve or reject. The parent sees a status until it is approved. **Relationship data and personal data are handled separately:** approving a relationship change copies only the relationship; the person's own details are not touched. | Staff need a specific permission to approve. When two requests change the same field, the last approved wins. | [Online contact update requests](https://support.powerschool.com/help/sms/843/SchoolUser/Content/Topics/Online_contact_update_requests.htm) (search summary) · [Parent: how to edit a contact](https://support.powerschool.com/help/pcxp/45/Content/Topics/PCXP_how_to_edit_contact.htm) (search summary) |
| **GCash** (PH e-wallet families already use) | Changing the mobile number is **not a simple edit**: the new number must be fully verified, and linked services (savings, GCash Jr. for a child) each follow their own process, some taking days. | The phone number is treated as part of the account's identity. | [GCash: change mobile number](https://help.gcash.com/hc/articles/9059222758041) (search summary) · [GCash Jr. after a number change](https://help.gcash.com/hc/articles/39418343301529) (search summary) |
| **OWASP** Authentication Cheat Sheet and ASVS 3.7.1 | — | **Ask for the current password before changing sensitive account information** (its examples: password, email), to limit damage from a hijacked session or a forged request. ASVS 3.7.1 extends it to "account modifications". It does not name phone numbers; applying it to the phone is our inference. | [OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) · [OWASP ASVS 4.0.3, V3](https://github.com/OWASP/ASVS/blob/v4.0.3/4.0/en/0x12-V3-Session-management.md) |
| **GOV.UK Design System**, summary list | Key facts shown as rows, each with its own **"Change"** link. Visually hidden text makes the link say what it changes ("Change name") for screen readers. Borders tie each action to its row. | — | [Summary list](https://design-system.service.gov.uk/components/summary-list/) · [Check answers](https://design-system.service.gov.uk/patterns/check-answers) |
| **GOV.UK** telephone numbers and names patterns (already used for Add a family) | One free-text name box; accept phone numbers in any common format and don't make people remove spaces. | — | [Telephone numbers](https://design-system.service.gov.uk/patterns/telephone-numbers/) · [Names](https://design-system.service.gov.uk/patterns/names/) |

**What most of them do**
1. **Contact details are self-service; identity details are guarded.** MyChart lets people edit their phone but sends a legal-name change to the clinic. GCash treats the phone as identity and makes changing it hard.
2. **Each fact has its own "Change"** (GOV.UK, MyChart's "Personal Information" list), rather than one big edit form.
3. **Sensitive changes ask for the current password** (OWASP). Our own rule already does this for the email (§3.17).
4. **Some products put a person on the other side** (PowerSchool's approval, MyChart's help desk). That is slow, and ADR 0054 Decision 6 already says the parent changes these themselves.

**Why this matters more for us:** the clinic checks a parent's identity before linking a child by **calling the number on record** (`design/add-family/spec.md` AF-50, `SKILL.md` §16.84). A phone number a hijacked session could change without a password would weaken that check. No SMS code is possible (§1.4).

---

## 2. Correcting or ending a guardian–child link (staff)

| Product or guide | How a wrong or old link is ended | How a wrong relationship is fixed | History and notices | Source |
|---|---|---|---|---|
| **Infinite Campus** (US school information system), Relationships tool | **End-dated, not deleted.** The vendor says relationships should be end dated rather than deleted; an end date "does not delete a relationship, just ends it". | For a guardian who loses that role through custody, **end the old relationship and create a new one** where the person is not the guardian. | The ended row stays on record. State reports can still be affected mid-year. | [Relationships](https://kb.infinitecampus.com/help/relationships) (search summary; the page body didn't load for automated reading) |
| **Jane App** (clinic practice software), family profiles | The patient removes a relationship with a Remove button, which ends **all** permissions between the two profiles. The staff guide doesn't describe a staff removal. | Staff open the client's profile, find the Relationship section and **edit it in place** (pencil icon), then the permissions. | Patients are **emailed when a change grants a family member new access**. Nothing is said about a notice on removal. | [Managing family members from the client profile](https://jane.app/guide/family-profiles-managing-family-members-from-the-client-profile) · [Client relationships](https://jane.app/guide/client-relationships) (search summary) |
| **NHS App**, linked profiles (UK proxy access) | A linked profile (someone acting for another person) is **removed by the GP surgery**, not by the app user. For a child aged 11 to 16, access **ends by itself** at 16. | — | The page doesn't say who is told. | [Manage health services for others](https://www.nhs.uk/nhs-app/help/profile/manage-health-services-for-others/) |
| **PowerSchool** | — | A relationship change is its own kind of request; approving it **changes only the relationship**, not the person's details. | Staff approve with a specific permission. | [Online contact update requests](https://support.powerschool.com/help/sms/843/SchoolUser/Content/Topics/Online_contact_update_requests.htm) (search summary) |
| **NN/g**, confirmation dialogs | Use a confirmation **only for serious, hard-to-undo actions**; **restate exactly what will happen** with the real names; label buttons with the outcome ("Delete file" / "Keep file"), never Yes/No; no default "Yes"; offer undo where possible. | — | — | [Confirmation dialogs](https://www.nngroup.com/articles/confirmation-dialog/) |
| **ui-ux-pro-max** quick reference §8 (project's pinned design reference, ADR 0040) | `confirmation-dialogs`, `destructive-nav-separation`: confirm before destructive actions and keep them **apart from everyday actions**. Its `destructive-emphasis` (red) is **not used**: `SKILL.md` §13.5–13.7 wins, so dark peach or navy with an icon and words. | — | `persistent-errors`: errors stay until fixed. | `.claude/skills/ui-ux-pro-max/references/quick-reference.md` §8, §9 |

**What most of them do**
1. **End, never delete.** The ended link stays on record with when and why (Infinite Campus). Our database already works this way: `revoked` with who, when and a reason from a list, and no DELETE (§4.20, §12.13).
2. **Relationship and access are two different things.** Jane and PowerSchool fix a relationship in place without touching anything else. Infinite Campus ends and re-adds only when the *role* really changed (custody).
3. **Ending access is a staff job, done on purpose.** The NHS App leaves it to the surgery; Jane hides it from staff. A confirmation names the person, the child and what stops.
4. **Notices go out when access is granted** (Jane). None of the sources says the person who loses access is told. That is a clinic and counsel question for us (§16.28).

---

## 3. What this means for our screens

| Finding | Use in our design |
|---|---|
| Self-service contact details, one "Change" per fact (MyChart, GOV.UK) | Parent "Account" page lists Name, Phone and Email, each with its own Change (options A and B differ on how) |
| Current password for sensitive changes (OWASP; §3.17 for email) | Option B asks it for the phone, because the clinic uses that number to check who a parent is (§16.84) |
| Phone as identity (GCash) | The clinic sees when a parent changed their own phone, next to the number, before relying on it |
| End-date, keep history (Infinite Campus) | An ended link shows as **Ended**, with who, when and why, under the client's family. Never erased |
| Relationship fixed in place, separate from access (Jane, PowerSchool) | Options A and B correct the relationship in place; option C uses Infinite Campus's "end and add again" for comparison |
| Confirmation that names people and outcome (NN/g) | "End Ben Cruz's link to Lia" lists what stops, what stays and what happens to booked sessions; buttons say "End the link" and "Keep the link" |
| Notice when access is granted, silence on removal (Jane) | Whether anyone is told when a link ends is left to the clinic and counsel, marked `NEEDS CLINIC APPROVAL` |

## 4. What could not be checked

- Real in-app screens of MyChart, PowerSchool, Infinite Campus, Jane, the NHS App and GCash: behind log-ins or in apps. Rows come from public help pages.
- Infinite Campus, PowerSchool, Cleveland Clinic, UH and GCash rows are **search summaries**; their pages refused or failed automated reading.
- No Philippine clinic or school system with a public help page for these two jobs was found.
- How any product's *notice* emails are worded: not public. Our notice wording is new and marked for clinic approval.
