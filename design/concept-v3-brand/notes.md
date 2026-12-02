# Concept v3: home page in the logo's colors (DRAFT)

Date: 2026-12-02. Base: concept v2 (Filipino style), copied; v2 not edited. Colors follow `design/brand/brand.md`.

## Files
- `mockup.html`: self-contained home page, works at 390px and 1366px. Only external request: Google Fonts (Quicksand + Lexend).
- `screens/01-home-phone.png` (390 full page, sticky bar at the end), `screens/02-home-desktop.png` (1366×900), `screens/03-hero-phone.png` (390×844).

## Logo: important limitation
- **The PNG could not be embedded as base64.** This agent had no shell, and Playwright blocks file://, so there was no way to read the PNG's bytes.
- Instead, every logo spot has two layers:
  1. `<img src="../brand/logo-original.png">`: the **official PNG**. It shows when `mockup.html` is opened from its folder in the repo. The header crops it to the house + bubbles with CSS (`.logo-mark`, scale var `--s`).
  2. An **inline SVG redraw** (house, family, heart, two bubbles; wordmark set in Quicksand in the logo colors). This shows only when the PNG can't load, for example in the data: URL screenshots. **The screenshots show this redraw, not the official artwork.**
- To make it fully self-contained: base64-encode `logo-original.png` and put it in both `<img src>` attributes (one shell command, e.g. `base64 -w0`). The CSS crop already matches the PNG's 389×315 pixel grid.
- Header (compact): icon 50×56px (phone) / 61×68px (desktop) + live-text wordmark "Love Faith Hope" (20/23px) + "Speech Therapy e-Clinic" (13px navy). The full stacked logo isn't used in the header: at header height its wordmark would be about 7px tall. Footer: full stacked logo at 190px wide.
- Accessible name: the logo wrapper has `role="img"` + `aria-label="Love Faith Hope Speech Therapy e-Clinic"`. In the real build, put this on the `<img alt>`.
- **Needed from the clinic:** an SVG or a high-res PNG (≥1024px, transparent background) of the full logo, plus the house icon on its own. The current 389×315 PNG is blurry on retina headers when enlarged, and too small for the PWA icon (512×512 + maskable).

## Final tokens (contrast = WCAG ratio, computed)
| Token | Hex | Use | Contrast |
|---|---|---|---|
| Navy | `#315166` | Body text, H1, H3, text on tags | 8.40 on white · 7.88 on cream · 7.04 on mist-50 · 7.50 on blush-50 · 6.33 on blush · 5.70 on mist · 4.73 on peach |
| Muted | `#4F6573` | Secondary text | 6.10 on white · 5.11 on mist-50 · 5.45 on blush-50 · 4.60 on blush (never on full mist: 4.14) |
| Deep sage | `#4A6463` | Primary buttons (white text), links, H2, closing block | white on it 6.37 · on mist-50 5.34 · on blush-50 5.69 · on blush 4.80 · **never as small text on mist (4.33)** |
| Deep sage hover | `#3A504F` | Button hover | white on it ≈8.4 |
| Sage teal | `#647E7D` | House, "Love", icons, age bars, grandma's top, mat edge | 4.35 on white: icons and large text only |
| Peach | `#E9BA84` | Step circles, closing button, "Malaking pulang bola!" bubble, "Faith", banig | navy on it 4.73 · on deep sage (focus ring/button edge) 3.59 |
| Peach tint | `#FCEFE0` | Flags, note tags, banig base | dark peach `#9A5F22` text on it 4.59 |
| Dark peach | `#9A5F22` | Flag / note-tag text | 5.21 on white |
| Blush | `#F0DBD8` | "In clinic" tag, family note, "Bola!" bubble, divider base | navy 6.33 |
| Blush tint | `#FAF0EE` | Trust chips, "Visit us" section | navy 7.50 |
| Mist blue | `#C7D8DA` | "Online" tag, house frame in hero, step connectors, "Hope" | navy 5.70 |
| Mist tint | `#EAF1F2` | Banner, hero art, "Who is this for?" section, map | navy 7.04 |
| Closing body text | `#E6EEEE` on deep sage | | 5.41 |
| Cream / white | `#FBF7F2` / `#FFFFFF` | Page | |
| Line | `#DDE4E3` | Borders | non-text |

Online vs In clinic: mist-blue vs blush background, **plus** a different icon (camera / house) and the word, so it never relies on color. Both use navy text (5.70 / 6.33).

Logotype exception: in the wordmark, "Faith" (peach, 1.78:1) and "Hope" (mist, about 1.5:1) are below 4.5:1. WCAG 1.4.3 exempts logotypes, and I kept the clinic's real colors. The navy tagline and the accessible name carry the meaning. If the owner wants "Hope" easier to read at small sizes, that's a brand decision for them, not something to change quietly.

## Fonts
- **Quicksand 600/700**: headings, wordmark, step numbers, speech bubbles. It's rounded and geometric, close to the logo's wordmark (to be confirmed against the real font if the designer of the logo knows it).
- **Lexend 400/500/600**: body and UI, same as v2. That's 2 Google Fonts, `display=swap`, system-ui fallback.

## What changed vs v2
1. Logo: placeholder speech-bubble mark → official logo (PNG with an SVG redraw fallback, see above), in header and footer.
2. Palette: Manila Bay blue / mango / narra / leaf / straw → deep sage, sage teal, peach, blush, mist, navy. Theme color `#4A6463`.
3. Banig weave in brand tones: hero mat = peach-tint base with sage + peach diagonals, mist cross-threads, sage edge. Dividers = blush base, sage zigzag, peach/mist check rows. Closing band = same weave as the mat.
4. Logo shapes reused: hero bubbles are filled blobs like the logo ("Bola!" blush, "Malaking pulang bola!" peach, no dark outline). A soft mist **house shape** frames the family. Figures: lola in sage teal, child in peach, parent in navy. Skin tones are unchanged (warm browns), grandma's grey hair darkened for contrast, and the ball stays red because the line says "pulang bola".
5. Headings in Quicksand; H2s in deep sage, H1 in navy.
6. Section tints: "Who is this for?" mist tint, "Visit us" blush tint, trust chips blush tint.
7. Draft footer: "logo: official; colors from logo", plus a note that the preview shows a redrawn stand-in.
- Kept: all content, Taglish lines, age bars, picker, 4 steps, family note, location block, sticky Book + Messenger bar, NEEDS CLINIC APPROVAL tags, tap targets ≥44px, body ≥16px, focus rings (peach ring on the dark closing block), skip link.

## Self-review (ui-design-review): fixed
1. **Must:** the phone header wordmark wrapped to 2 lines ("Hope" dropped down) at 375px usable width. Fixed with nowrap, 20px wordmark, 8px gap and a slightly smaller icon.
2. **Must:** grandma's grey hair almost vanished against the mist house shape. Darkened it to a mid silver.
3. **Should:** the header icon was too small to read the family inside (47px). Now 50×56px on phone, 61×68px on desktop.
4. **Should:** the full-page phone capture showed the sticky bar in the middle of the page (a capture artifact). Recaptured with a tall viewport, so the bar now sits at the end.
- Still open (nice to have): on desktop the trust facts wrap NEEDS CLINIC APPROVAL onto 2 lines (same as v2). This goes away once real data replaces the placeholders. At the very bottom of the phone page the sticky bar covers the last draft line; real pages need about 80px bottom padding on phones.

## Hand-offs
- Base64 logo embed (or the SVG from the clinic) → full-stack-developer / Chief AI.
- Copy unchanged from v2: final copy → content-seo-writer; service wording → speech-therapist-advisor.

## Update (Chief AI)
The official logo PNG is now embedded as base64 in both <img> spots, and the 3 screenshots were re-taken from a local server, so they show the **real logo**, not the redraw.

