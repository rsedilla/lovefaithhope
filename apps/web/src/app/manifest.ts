import type { MetadataRoute } from 'next';
import { BACKGROUND_COLOR, THEME_COLOR } from '@/content/brand';
import { CLINIC } from '@/content/clinic';

export const dynamic = 'force-static';

// Web app manifest (SKILL.md §9.1–9.2, PRD FR-12). start_url stays "/" until §16.6 is decided.
// INTERIM ICONS, STAGING ONLY (SKILL.md §16.33, open): the icons are crops of the current
// logo PNG. Production is blocked on the clinic's approved logo; this is an item in the
// production gate in infra/README.md. Replace with `npm run icons` once the logo arrives.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    scope: '/',
    start_url: '/',
    name: CLINIC.name,
    short_name: CLINIC.shortName,
    description: 'Speech therapy and parent coaching in Binondo, Manila and online by Zoom.',
    display: 'standalone',
    theme_color: THEME_COLOR,
    background_color: BACKGROUND_COLOR,
    lang: 'en-PH',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
