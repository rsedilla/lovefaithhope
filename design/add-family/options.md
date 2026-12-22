# Add a family (staff): options

Options round, 2026-12-21. Nothing here is approved or built. Mockup: `mockup.html` (pick an option and state at the top). Research: `research-comparison.md`. All names and details are made up.

**The job:** the clinic owner, on her phone just after a call or chat, records a new family and books their first session. The family needs no account (ADR 0046, PRD FR-30).

**Recommendation: Option A, one page.** Chosen by the project owner on 2026-12-21, with the recommended answers to the other four questions (ADR 0054). Build from `spec.md`; this file is the record of the options.

---

## 1. The three options

Taps are counted from "No family matches that name" to the booking's Service step, for a child whose contact has an email. Typing isn't counted as taps.

| | A: one page | B: inside booking | C: look first, then steps |
|---|---|---|---|
| New pages | 1 | 0 (two parts of the booking page) | 4 |
| Taps | **3** | 4 | 6 |
| Boxes to fill | 7 (phone is an optional 8th) | 7 | 7 |
| Starts from | Booking **and** Clients | Booking only | Booking and Clients |
| Finds duplicates | On Save, before anything is saved | On Save, before anything is saved | First thing (email or phone), then again on Save |
| Second child or parent | Same page, half filled | Needs its own page anyway | Same steps, some skipped |

### Option A: one page, "Add a family" (recommended)
She taps **Add a family** on the Clients page, or in "Book for a family" when nobody matches. One page has two groups, Contact and Client. **Save and book a session** checks for matches, saves, and opens the booking page with the family and client already chosen. **Save only** opens the client's page.
- **Good:** fewest taps. She can fill it in any order as the parent talks. One page serves both starting places, a second child and a second parent. The booking page already opens for a chosen client, so little of it changes.
- **Bad:** a long page on a phone (about 2,300 px, under 3 screens). She learns about a duplicate only after typing. The booking search and the "nobody matches" message reduce that.

### Option B: new family inside the booking page
In step 1 she taps **Add a new family** and the contact boxes open there. **Continue** opens the client boxes in step 2. Saving opens step 3, Service.
- **Good:** she never leaves the booking.
- **Bad:** she can't add a family without starting a booking. The booking page is already the busiest staff page, and gets unsaved steps inside it. A second child or parent still needs another page, so the same form is built twice.

### Option C: look first, then four short steps
Step 1 asks for the family's email or phone and says if they're on record. Then contact, client, and a check page before saving.
- **Good:** best at stopping duplicates before typing. The check page reads well over the phone.
- **Bad:** twice the taps. On a call, parents don't give details in order. If the email is new, or was never recorded, step 1 finds nothing and the check on Save is still needed.

### Why A
Most new families really are new, so the everyday path should be the short one. A keeps C's two best ideas without the steps: the comparison before saving, and reading the email back.

---

## 2. The boxes, and why each one is there (same in all options)

| Box | Needed? | Why |
|---|---|---|
| Who the contact is (mother, father, grandparent, legal guardian, other relative, someone else, or the adult client themselves) | Required | Every contact must have a relationship to the client. It also decides whether a contact name is asked |
| Contact's full name | Required, unless the adult client is the contact | Who the booking is made with |
| Email | Required, **or** tick "This family has no email" | The confirmation, reminders and Zoom link go there |
| Phone | Optional. Required when there's no email | A family must be reachable one way or the other; the database refuses a family with neither |
| Client's first name and family name | Required | Who the session is for. Also used to find duplicates |
| Client's birth date | Required | The booking rules check the client's age on the day. Also used to find duplicates |

**Not asked:** nickname (no booking needs it, and it can't be edited later), address, concern, diagnosis, school, notes (`SKILL.md` §1.2, §16.49).

Phone numbers typed as 0917… are saved in the international form. Nothing typed is kept on the phone, so closing the page loses it (§9.9).

---

## 3. How the points in the brief are handled (shown for A)

- **After saving:** the booking page opens at Service, with "Joy and Bea are saved. No email was sent."
- **Adult client:** she picks "No one else. The client is an adult and is the contact." The contact name box goes away, so the name is typed once. An adult whose relative arranges things uses "Other relative". Adults can book only the AAC path for now (§16.45).
- **Second child:** "Add another child for Joy" on the client's page. Only the child's boxes are asked.
- **Second parent:** "Add another parent or guardian" on the client's page. Only the contact's boxes are asked.
- **Duplicates.** Nothing is saved until she chooses, and nothing is ever merged:

| What matches | What she sees | Her choices |
|---|---|---|
| Client has the same full name and birth date | "You may already have this client", typed and recorded details side by side | Book for this client · Add the new contact to that family · This is a different child |
| Contact has the same email or phone | "Joy may already be in your records" | Add the child to Joy's family · Open the client's page · This is a different person |
| That contact has a portal account | "Joy has a portal account" | **Owner decision 4** |
| Parent already asked to add this child | "Joy already asked to add Migo" | Open the request, confirm it there, then book |

- **No email:** the page says what won't be sent (confirmation, reminders and changes, Zoom link). The booking page repeats it with "Add an email". She sends the Zoom link herself, only after the booking is confirmed.
- **Typing mistake in the email:** the address is shown larger under the box to read back. Common slips such as "gmial.com" get "Did you mean gmail.com?", which never blocks her. After saving, "Edit email" on the client's page fixes it. The site can't tell that a *believable* wrong address is wrong.
- **Typing mistake in the birth date:** the page says "4 years old today. Does that sound right?"
- **Privacy notice:** `SKILL.md` doesn't say what to tell a family by phone or chat before saving. The page keeps a marked place for it just before Save, with no invented words. See question 1 for counsel.

**States in the mockup:** empty, filled, missing details, saving, not sure it saved ("It won't be saved twice"), offline (Save is off and nothing is lost while the page is open), four kinds of match, saved, saved without email, loading, and "You can't do this" for a therapist.

---

## 4. Wording

No box asks for health details and no text makes a clinical claim, so the `slp-content-check` rules found nothing to send to the SLP. Service names are the ones already in use. Tags: **C** `NEEDS CLINIC APPROVAL`, **S** `NEEDS SLP APPROVAL`, **K** `NEEDS COUNSEL REVIEW`.

| Words | Tag |
|---|---|
| Page titles, box labels, hints and buttons | C |
| "Read it back to the family" and "Did you mean gmail.com?" | C |
| No email: "You'll need to tell them everything yourself" and the list; "Tell this family about the booking yourself…" | C |
| The four match pages and their buttons | C |
| "I checked that this is Joy, and that she is Migo's mother." | C, and K (§16.84) |
| The privacy notice place | K, then C. Words to come |
| "No one else. The client is an adult and is the contact." | C, and K (§16.35) |
| Anything tagged S | None on these pages |

Errors, saving, offline and "You can't do this" reuse the wording already built on the staff pages, so they follow its approval.

---

## 5. Checks done

- Every state fits with no sideways scroll at 390 and 1366 px wide. On the phone size, every button, link and box is at least 44 px.
- Status is always an icon plus a word. No red or green (§13).
- Tried in the browser: the email warning and fix, the no-email tick, the adult choice, the age line, and Save moving on to booking with focus on the saved message.
- **How it was measured:** the browser tool can't open local files, so it ran a copy of the same code. Later small changes (four wording, one line-break) were made in the file and matched by hand in the copy. `mockup.html` itself hasn't been opened in a browser yet.
- **Not checked:** a screen reader, a real phone, or zoom to 200%.

---

## 6. Found along the way

1. **Old text on the booking page would mislead her.** `Booking.tsx` still says sending emails and approving payment proofs "comes in a later update" (lines 50, 863, 1188, 1289). Both are built. Fix it with this change, and replace line 563.
2. **Only the email can be corrected later.** No page edits a phone, name, birth date or relationship. See decision 5.
3. **"Emails not sent" isn't built.** If an email bounces or a family has none, she has no list that shows it yet.
4. **The duplicate check needs work.** `lfh.possible_matches()` works only on a client already saved, skips children known only from a waiting request, and doesn't look at contacts. This page needs a check before saving.
5. **Adding a child for a parent with an account isn't covered by `SKILL.md` §3.22.** It speaks of a child the clinic already holds, after the parent sends a request. See decision 4.
6. **Typed names still go in the web address** in the booking page's family search. STATUS already lists this fix for this change.
7. The empty Clients page says "Families appear here after their first booking." With this page, they appear as soon as they're saved.

---

## 7. Decisions for the project owner

1. **Which option?** Recommended: **A, one page**. If unanswered: A.
2. **Can she save a family with no email?** Recommended: **yes**, with a phone number and the warning. If unanswered: yes.
3. **Include "Add another child" and "Add another parent or guardian" on the client's page now?** Recommended: **yes**. They're the same page half filled, and the match pages need them. If unanswered: yes.
4. **When the parent already has a portal account, can the clinic add a new child to it directly?** Recommended: **yes, after she ticks that she checked who the parent is**. The child then appears in that account, so a mistake shows one family's bookings to another. This needs a decision record and a change to `SKILL.md` §3.22. If unanswered: **no**. The parent adds the child in My children, she confirms the request, then books.
5. **Let her correct a phone, name or birth date after saving?** Recommended: **yes, in this same change**. This page is where the mistakes will start, and a wrong birth date can block a booking. If unanswered: the very next change, and the page ships without it.

## 8. Questions for others

**Counsel (with the clinic owner)**
1. What must she tell or show a family before saving their details, when they call or chat? May she read a short notice, or send a link? Does the site need to record that she did? (§16.38)
2. For a child, must the person giving the details be the parent or legal guardian? What if a grandparent or yaya calls? (§16.28)
3. From what age can a client be their own contact, and what if a relative arranges things for an adult? (§16.35)
4. How long may the clinic keep a family who was saved but never booked? (§16.27)

**Clinic owner**
5. Is the wording in section 4 right for how you talk with families?
6. For a family with no email, how will you send the Zoom link and changes: text, Messenger or a call?
7. Before adding a child to a parent's account, how will you check who the parent is? (§16.84)

**SLP**
8. Nothing new. Which services adults may book first is already open (§16.45).
