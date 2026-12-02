# Concept v2: Filipino-style home page (DRAFT)

Date: 2026-12-02. Status: concept to react to. Built from concept v1 (copied, v1 untouched). Colors, logo, fees and therapist details are still placeholders.

## Files
- `mockup.html`: one self-contained file, home page only, works at 390px and 1366px. Only external request: Google Fonts (Lexend).
- `screens/01-home-phone.png`: 390 wide, full page (sticky Book + Messenger bar at the end).
- `screens/02-home-desktop.png`: 1366×900 viewport.
- `screens/03-hero-phone.png`: 390×844, the first screen only.

Technical note: Playwright here blocks file://, so the page is loaded as a `data:` URL. That's why the file uses `rgb()` colors instead of hex, no `#` anchors or id selectors, and CSS-mask icons instead of `<use href="#...">`. In-page links use `data-to` + JS scroll. The developer can switch back to hex and normal anchors in the real build.

## Palette (placeholder, not the clinic's brand yet)
| Token | Hex | Filipino reference | Use | Contrast |
|---|---|---|---|---|
| Ink | `#1C2430` | | Body text, headings | 15.6:1 on white |
| Muted | `#4E5664` | | Secondary text | 7.4:1 on white, 7.0:1 on cream |
| Dagat / Manila Bay blue (primary) | `#164B73` | Manila Bay at dusk | Buttons, links, age bars, logo | 9.2:1 with white text; 8.6:1 on cream |
| Mango | `#F5B731` | Carabao mango / sun | Step numbers, closing button, banig checks | 8.7:1 with ink text on it |
| Mango tint | `#FFF4D6` | | Hero art sky, "note" tags, flags | Flag text `#6B4A00` on it is 7.4:1 |
| Narra brown | `#7A4A26` | Narra wood, abaca | "In clinic" tag, mat edge, trust icons | 7.4:1 on white, 6.2:1 on its tint `#F6E8D6` |
| Leaf green | `#24683E` | Banana / rice leaf | "Online" tag | 5.8:1 on its tint `#E4F2E4` |
| Straw (banig base) | `#E9D3A6` | Buri / pandan straw | Banig pattern only, never behind text | decorative |
| Sampaguita cream | `#FFF8EC` | Sampaguita flower | Alternate section background | |
| Line | `#E2DACA` | | Borders (warm, not grey) | non-text |
| Closing text | `#E2ECF4` on Dagat | | Closing block body | 7.7:1 |

Why: v1's indigo became a deeper sea blue, which reads as more local and calmer, and still has strong contrast. Warm brown and straw replace v1's blush/clay so the warm side comes from natural Filipino materials (narra, abaca, banig). I kept cream for backgrounds only and paired it with blue, not terracotta, so the page doesn't drift into a generic "warm cream" look. Text never sits on the banig pattern.

## Type
- **Lexend** only (400/500/600/700), with a system-ui fallback. Same as v1. I didn't add a display font: one web font keeps the page light on mobile data, and the Filipino character comes from pattern, illustration and words, not from type. Phone H1 is now 30px (was 34) so it fits on 2 lines.

## Filipino elements used (restraint: 2 traditional elements + palette + a few words)
1. **Banig weave (original, pure CSS gradients, not traced):**
   - The hero family **sits on a banig mat**: a diamond lattice (two diagonal weaves in sea blue and mango), with fine cross strips for the woven texture, a narra edge and a checked border. The mat means something here: Filipino families sit together on a banig at home.
   - **Section dividers:** two thin woven strips (chevron zigzag between rows of mango checks), one before "Who is this for?" and one before "Visit us".
   - **Closing card:** a woven band (on top on phones, a side panel on desktop).
   - Not on cards, buttons or behind text, so it stays a material, not wallpaper.
2. **Family together (pamilya):** lola (grey hair in a bun, glasses, clapping), child and parent on the mat. Warm brown skin tones of different shades, simple shapes, kind faces, no caricature. The child says **"Bola!"**, the parent expands it to **"Malaking pulang bola!"**. That's the same "parent turns one word into a phrase" idea as v1, in Filipino. The alt text gives both the Filipino and the English.
3. **Taglish, short UI text only (4 phrases + the illustration bubbles):** "Kumusta po!" (banner), "Pwede ang Taglish!" (under the Messenger link), "Tara, mag-book na." (closing). Lola, lolo and yaya appear as everyday words in the family note. Primary buttons stay English: "Book an Assessment". All have `lang="fil"` where needed for screen readers.
4. **Local touch:** a landmark hint line in the location block ("near Binondo Church and Escolta"), tagged `NEEDS CLINIC APPROVAL`.

Avoided on purpose: flags, jeepneys, fiesta bunting, baybayin, stock photos, any real brand's look.

## What changed vs v1
- Palette: indigo/blush → Manila Bay blue, mango, narra, leaf, straw, sampaguita cream.
- Hero art: 2 people → 3 generations on a banig mat; bubbles in Filipino.
- New "Bring the whole family" note under How it works (lola/lolo/yaya join coaching), tagged `NEEDS CLINIC APPROVAL` because it's a policy claim.
- Banig dividers and closing band; banner greeting; landmark hint.
- Kept unchanged: structure, nav, one primary action, trust facts under the button, service picker + age bars, 4 steps, location block, sticky Book + Messenger bar, tap targets ≥44px, body ≥16px, visible focus (mango ring on the dark closing block), skip link.

## Self-review (ui-design-review): fixed before hand-off
1. **Must:** the parent's speech bubble was clipped by the art's rounded corner on desktop. Moved and narrowed it.
2. **Must:** the phone H1 ran to 3 lines and pushed the therapist/PRC trust row behind the sticky bar. It's now 30px, 2 lines, and the PRC row is fully visible on the first screen (see `03-hero-phone.png`).
3. **Should:** the desktop "Not sure yet? Message us…" line wrapped to 3 lines. Widened it to 2 lines.
4. **Should:** the family-note grammar was awkward. Rewritten as a question: "Does a lola, lolo or yaya spend the most time with your child?"
- Still open (nice to have): on desktop the trust fact "Therapist photo and PRC license no." wraps in a narrow column (same as v1). That resolves once real names/photos replace the placeholder.

## Placeholders and hand-offs
- Fee, therapist photo/name/PRC no., clinic hours, landmark, family-coaching policy: `NEEDS CLINIC APPROVAL`.
- Map is a drawn placeholder. Logo and colors are placeholders.
- Service copy is unchanged from v1 and still needs the speech-therapist-advisor. Final copy and Taglish review go to the content-seo-writer.

## 3 questions for the clinic
1. **Language mix:** do most parents message you in Taglish, English, Filipino or Chinese/Hokkien (Binondo)? Should the hero bubbles be Filipino ("Bola!"), English, or both?
2. **Family coaching:** can lolas, lolos and yayas join parent coaching sessions? Is there a limit on how many adults can join, online or in clinic?
3. **Landmarks and brand:** which landmark do you tell families to look for (e.g. a church, mall or LRT/jeep stop)? And does this warmer blue/mango/brown direction fit your logo and Facebook colors, or is there a color you want to avoid?
