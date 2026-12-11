# ADR 0036: The authenticator QR code is drawn in the browser with `qrcode.react`

- **Status:** Accepted (Chief AI, 2026-12-11, as ADR 0035 "Not decided" assigned it). A new library, so it needs this record (`SKILL.md` §1.10, §15.3).
- **Changes:** `SKILL.md` §3.13. Settles design question Q18 of `design/first-staff-sign-in/` and the QR item of ADR 0035 "Not decided".
- **Date:** 2026-12-11
- **Deciders:** Chief AI.

## Context
- The first staff sign-in (ADR 0035, Option A) shows a QR code for the case where the authenticator app is on another device. The typed setup key stays the first way and the text alternative.
- The QR code holds the account's authenticator secret. It must never be sent to an outside service, and the design spec already says it is drawn in the browser.
- The web app has four runtime libraries (`next`, `openapi-fetch`, `react`, `react-dom`) and none draws a QR code.

## Options considered
| Option | Good | Bad |
|---|---|---|
| **A. `qrcode.react` (chosen)** | A small React component that draws an inline SVG. No dependencies of its own. ISC licence; its QR encoder is Project Nayuki's, MIT. Supports React 19. Widely used. | One more library to keep up to date. Its last release was in December 2024. |
| B. A hand-written encoder | No new library | The QR format has many details (versions, masks, error correction). A mistake gives a code some phones cannot read, and we would own and test all of it. Against §1.10 (boring, proven tools). |
| C. No QR code; the setup key only | Nothing to add | On a second device she types a long key by hand. Worse for the two-device case the design covers. |
| D. Draw it on the server | Nothing new in the browser | The API would need a library too, and the secret's image would travel in a response. No gain. |

## Decision
1. The web app adds **`qrcode.react`**, pinned to an exact version like every other library, and uses its SVG component only.
2. **It is used for one thing:** the authenticator setup QR code on the staff sign-in screens. Any other use needs a new decision.
3. **The QR code is drawn in the browser.** The secret and the `otpauth` address are never sent to an outside service, never put in the page address (path or query string, §2.4), and never kept in browser storage (§9.9). This record does not decide the "open in my authenticator app" link, which is itself an `otpauth://` address: that stays open (ADR 0035 "Not decided"; design question Q7). *Later: ADR 0044 Decision 4 (owner, 2026-12-11) leaves the link out for now.*
4. The setup key shown as text stays on the screen as the text alternative, and the SVG carries a title for screen readers (§13).
5. The library is added in the pull request that builds the screen, not before.

## Checked
On 2026-12-11, from the npm registry and the library's documentation: version 4.2.0; licence ISC; no dependencies; peer dependency `react` 16.8 to 19; an SVG component with a `title` property; about 115 KB unpacked. The version to pin is checked again when the library is added.

## Not decided
- Whether the Content Security Policy needs any change. None is expected: the policy's `style-src 'self'` has no `'unsafe-inline'`, so the component is used without a `style` property and only in the browser, after sign-in, never in pre-built HTML. The existing end-to-end check for policy violations confirms it at build time.
- ~~The "open in my authenticator app" link (design question Q7).~~ Decided by ADR 0044 Decision 4: left out for now.

## Consequences
- **Good:** a proven encoder, with the secret staying in the browser.
- **Bad:** a fifth runtime library in the web app. If it stops being maintained, option B or C is the fallback, and the setup key still works without it.
- The build tests that the page makes no outside request while the QR code is shown.

## Cost
₱0. No change to the monthly estimate.

## Change history
| Date | Change | By |
|---|---|---|
| 2026-12-11 | First version | Chief AI |
| 2026-12-11 | Guardian run 1: "a URL" narrowed to the page address so the open link question (Q7) is not decided by accident; the policy reason corrected | Chief AI |
| 2026-12-11 | Status notes: Q7 decided by ADR 0044 Decision 4 (no link for now) | Chief AI |
