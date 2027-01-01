# ADR 0027: Parent sign-up is invite-only

- **Status:** Accepted (project owner, 2026-12-09)
- **Changes:** `SKILL.md` §3.19, §3.20, §16.48 (first part decided); PRD J4. Settles the first half of §16.48. The second half ("see free times without signing in", PRD J4–J5) stays open.
- **Date:** 2026-12-09
- **Deciders:** Project owner.

## Context
§16.48 asked the owner to choose between open parent sign-up (anyone makes an account, then asks to be linked to a child, §3.20–3.22) and invite-only sign-up (the clinic gives each family a code).

Launch 2 Increment 1 (`feat/launch-2-auth`) built the invite screens. But the API only checked the code's format at sign-up, because the `lfh_auth` login can't read `link_invite` (§4.10) and `consume_invite()` needs an active parent. So in practice anyone could make an empty account with any 10 characters (Guardian run 1, finding 2). That model was neither of the two §16.48 offered.

Launch 2 has one staff account, the clinic owner (ADR 0018). She sees each family first, at the paid Initial Assessment (ADR 0010).

## Options considered
| Option | For | Against |
|---|---|---|
| **A. Invite-only.** The API checks the code is real before making the account | Every account belongs to a family the clinic already knows. No spam or stranger accounts holding children's details. No duplicate records for one person to sort out. Fits how the clinic works | A family who loses the code must call or message the clinic |
| B. Open sign-up, code optional | A family can start online before meeting the clinic | Unknown accounts to review with no coordinator. More personal data from people who never become clients (DPA data minimisation) |
| C. Keep the format-only check | No change | Is open sign-up in practice while looking invite-only |

## Decision
1. **Parent sign-up needs a valid clinic invite code.** There is no open sign-up in Launch 2.
2. **At sign-up**, the API checks the code before making the account. It uses a new SECURITY DEFINER function granted to `lfh_auth` only. The function:
   - **Answers only yes or no.** It returns true only for a live invite (not used, not expired, not voided) whose recorded email, if the clinic recorded one, matches.
   - **Never uses the invite up.** It returns nothing else about it.
   - **Follows §4.15–4.16:** owned by `lfh_owner`, revoked from `PUBLIC`, with a fixed `search_path`.
3. **A wrong code gives one answer, `invite_invalid`,** whatever the reason (wrong, used, expired, voided, or another email). It never says whether the email has an account (§3.15).
   - Wrong codes at sign-up can't be counted against one invite, because no invite matched.
   - The per-IP limit (20 tries per 15 minutes, ADR 0015) and the 50-bit code space guard against guessing.
4. **After the email is verified and the parent signs in**, the code is used up through `consume_invite()` on `lfh_app`, as today. That links the child (§3.21). If the invite became invalid in between, or the parent signed up with a code other than the one the clinic tied to their email (the check matches by code first so it can't reveal invited emails; redemption compares with the email's own invite), the parent sees the "not linked yet" screen with the clinic's phone and Messenger.
5. **Linking more children:** a linked parent may still add a child and request a link (§3.22) for brothers and sisters.

## Consequences
- An account can no longer exist without a family the clinic knows, except briefly between sign-up and redeeming the code.
- §3.19 now names four definer functions instead of three.
- One migration (0008) adds the function and its grant. It needs a Guardian review and the `review-migration` check (CLAUDE.md).
- The sign-up screen's wording no longer depends on §16.48.

## Cost
None.

## Follow-ups / open questions
- §16.48 second half: whether families can see free times before signing up (PRD J4–J5). Owner, later.
- How the clinic gives out invite codes (email from the office, printed at the assessment). Clinic; the screens flag the wording `NEEDS CLINIC APPROVAL`.

## Sources
- `SKILL.md` §3.15, §3.19–3.22, §4.10, §4.15–4.16, §16.48
- ADR 0002 (Linking), ADR 0010, ADR 0015, ADR 0018
- Guardian run 1 on `feat/launch-2-auth`, finding 2 (2026-12-08)
- `design/parent-account/research-comparison.md`

## Change history
| Date | Change |
|---|---|
| 2026-12-09 | Accepted by the project owner in chat |
| 2026-12-09 | Decision 4 clarified: also covers a code other than the one tied to the email (Guardian run 3 note; no change to the decision) |
| 2026-12-31 | Status note: Decision 2 is amended by ADR 0071 (a code needs an email on the contact's record; built 2027-01-01, migration 0042) |
