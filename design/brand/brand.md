# Love Faith Hope: brand (from the clinic's logo)

Source: `logo-original.png` (389×315 PNG from the owner, 2026-12-02). Colors measured from the logo's pixels.

## The logo
A sage-teal **house** with a **family** inside (two adults and a child holding a heart), two **speech bubbles** above (blush pink and peach). Wordmark: **Love** (sage teal) **Faith** (peach) **Hope** (mist blue), tagline "Speech Therapy e-Clinic" in navy.

Meaning to reuse in the design: home + family + talking, which matches "Training Parents, Empowering Families" and home-based parent coaching.

## Colors
| Name | Hex (from logo) | Use | Text contrast |
|---|---|---|---|
| **Sage teal** | `#647E7D` | Brand color: house, "Love", icons, large headings | White on it 4.35:1: **OK for large text only** (≥24px, or ≥19px bold) |
| **Deep sage** (derived) | `#4A6463` | **Buttons and links** with white text | White on it **6.37:1** ✅ |
| **Peach** | `#E9BA84` | "Faith", highlights, accent shapes, Online/badges backgrounds | Navy text on it 4.73:1 ✅ · never as text on white (1.78:1) |
| **Dark peach** (derived) | `#9A5F22` | Peach-colored text if needed | 5.21:1 on white ✅ |
| **Blush** | `#F0DBD8` | Speech-bubble pink: soft section backgrounds, cards | Navy on it 6.33:1 ✅ |
| **Mist blue** | `#C7D8DA` | "Hope", soft backgrounds, dividers, neutral chips and icon tiles | Navy on it 5.7:1 ✅ · never as text on white |
| **Navy** | `#315166` | Body text and headings | 8.40:1 on white ✅ |
| White / cream | `#FFFFFF` / `#FBF7F2` | Page background | – |

## Rules
- Primary button: **Deep sage `#4A6463`** with white text (not the lighter logo teal, which fails contrast for normal-size text).
- Body text in **Navy `#315166`**.
- Peach, blush and mist are for backgrounds, shapes and badges, not for text on white.
- Speech-bubble shape from the logo can be reused as a design element (e.g. in the hero and section headers).
- Font: the wordmark is a rounded geometric sans. **Headings: Nunito 800/900** (owner chose Option B of the EMC-style designs, 2026-12-09; see `design/emc-style/spec-option-b.md` §1.2). **Body: Lexend** 400/500/600 (body size: `SKILL.md` §13.4). Both are self-hosted (WOFF2, Latin + Latin Extended). Quicksand is replaced by Nunito 800/900 for headings; `apps/web` and `design/launch-1` switch when Option B is built.

## Still needed
- **Logo as SVG or a high-resolution PNG with a transparent background**: the current file is small (389×315) and will look blurry on big screens and as the PWA app icon (needs 512×512).
- A version of the house icon on its own (for the app icon and favicon).
