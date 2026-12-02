# Concept v1: first-look direction (DRAFT)

Date: 2026-12-02. Status: concept to react to, not a final design. Colors, logo, fees and therapist details are placeholders until the clinic sends its own.

## Files
- `mockup.html`: one self-contained file, all 4 phone screens. Open `mockup.html#home`, `#booking`, `#portal`, `#install` (or `?screen=home`). The strip of links in the footer switches between screens. Only external request: Google Fonts (Lexend).
- `screens/01-home-phone.png`: 390 wide, full page (sticky Book + Messenger bar shown at the end of the page).
- `screens/02-booking-phone.png`: 390 wide, full flow (taller than 844 so day/time slots show).
- `screens/03-portal-phone.png`: 390 wide, full page.
- `screens/04-install-phone.png`: 390×844.
- `screens/05-home-desktop.png`: 1366×900 viewport.

## Placeholder palette (not the clinic's brand)
| Token | Hex | Use | Contrast |
|---|---|---|---|
| Ink | `#1E2A44` | Body text, headings | 14:1 on white |
| Muted | `#4B5670` | Secondary text | 7.3:1 on white |
| Indigo (primary) | `#3D3A8C` | Buttons, links, logo | 9.6:1 with white text |
| Sunrise | `#F6C44F` | Accents, step numbers (dark text on it) | Decorative / ink text on it |
| Sun tint | `#FFF5D9` | Fee line, hero art background | Text on it uses `#6B4A00` |
| Blush / Clay | `#FBE3DA` / `#8A3B2A` | "In clinic" tag | 6.2:1 |
| Leaf tint / Leaf | `#E3F2EA` / `#2E7458` | "Online" tag | 4.8:1 |
| Mist | `#F3F5FA` | Alternate section background | |
| Line | `#D7DCEA` | Borders | |

Radius: 10 (small), 14–16 (cards/options), 28 (hero art, appointment card), pill (buttons). Tap targets: buttons 52px, options at least 56px, links at least 44px. Body text 17px.

## Type
- **Lexend** (one web font, weights 400/500/600/700), with a system-ui fallback. It was designed for easy reading, which suits a speech and literacy clinic and parents reading on small screens. For the real build, self-host one or two weights to keep the page light on mobile data.

## The idea
- Hero art shows a parent turning a child's one word ("Ball!") into a longer phrase ("A big red ball!"). The picture explains "Training Parents" without jargon. It is drawn in CSS/SVG, with no stock photos.
- Each service card has an **age scale** (0 / 5 / 10 / 15 / Adult), so a parent can see at a glance whether a service fits their child. The ages are also written in text.
- The trust facts sit right under the main button: therapist photo + PRC license (placeholder), first-visit fee (placeholder), Binondo or online.

## What is placeholder / sample
- Logo (speech bubble with heart) and every color: placeholders, to be replaced with the clinic's own.
- Fee: "₱ — (to be confirmed)", tagged `NEEDS CLINIC APPROVAL`.
- Therapist photo, name, PRC license no.: empty slot, tagged `NEEDS CLINIC APPROVAL`.
- Clinic hours, booking times (9:00 AM to 4:30 PM, "Taken" slots), dates: samples only.
- Map: a drawn placeholder, not real street geometry.
- Portal: "Ana" and "Mika" are made-up names. The countdown is a sample.
- All page copy is DRAFT. Final copy goes to the content-seo-writer, and clinical wording (service descriptions, "dyad" explanation, how-it-works steps) goes to the speech-therapist-advisor.

## Self-review: fixed before hand-off
1. The sticky phone bar wrapped "Book an Assessment" onto 2 lines and sat over content. It now stays on 1 line and sits at the bottom.
2. Phone hero art was too tall and pushed the trust facts below the fold. It is now 170px high.
3. The portal date said tomorrow while the countdown said "2 h 14 min". It now reads "Today".
4. The booking day strip gave no hint it scrolls. The 6th day now peeks in at the edge.
5. Desktop trust facts were squeezed into narrow columns. They are now 3 equal columns with the icon above the text, and the headline is smaller so it fits on 2 lines.
6. The install sheet had no way out in the mockup. Close, "Got it" and "Remind me later" now dismiss it.

## Known gaps (next iteration)
- Loading, empty and error states are not drawn yet (for example no slots on a day, booking failed, portal with no appointments, offline screen).
- Booking steps 2 (Your details) and 3 (Review + telepractice consent) are not designed. Step count today is: Home, then Session (service + mode + time), then Your details, then Review, then Request sent.
- Picker-to-service mapping (which services show for each age group) is my assumption. The SLP needs to confirm it.
- Desktop below-the-fold sections use the same styles but were not screenshotted.

## 5 open questions for the clinic
1. **Logo and colors:** can you send your logo file and the colors you use on Facebook? Is there a color you want to avoid?
2. **First visit:** what is the first visit called (assessment, screening, consultation), how long is it, and what is the fee in ₱? Is it the same online and face-to-face?
3. **Therapists:** who should appear on the site (name, photo, PRC license no., languages spoken)? Is everyone listed a PRC-licensed SLP?
4. **Hours and booking rules:** which days and times do you take bookings, how far ahead can parents book, and what is your reschedule/cancel policy?
5. **Contact preference:** should the second button on every page be **Messenger** or **Call**? And which language mix do parents use most with you (English, Filipino, Taglish, Chinese/Hokkien)?
