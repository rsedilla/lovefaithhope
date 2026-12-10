import { SERVICES } from '@/content/services';
import { HAS_STORIES } from '@/content/stories';

export interface NavLink {
  readonly href: string;
  readonly label: string;
}

export const ABOUT_LINKS: readonly NavLink[] = [
  { href: '/about/story', label: 'Our story' },
  { href: '/about/vision', label: 'Vision and mission' },
  { href: '/team', label: 'Meet the team' },
  // Hidden when there are no approved stories (FR-06, design/emc-style/spec-option-b.md §3.1).
  ...(HAS_STORIES ? [{ href: '/testimonials', label: 'Testimonials' }] : []),
  { href: '/careers', label: 'Join our team' },
];

export const DESK_LINKS: readonly NavLink[] = [
  { href: '/how-it-works', label: 'How it works' },
  { href: '/fees', label: 'Fees & FAQ' },
  { href: '/learn', label: 'Learning Center' },
  { href: '/contact', label: 'Contact' },
];

export const MENU_SERVICES: readonly NavLink[] = [
  { href: '/services', label: 'All services' },
  ...SERVICES.map((s) => ({ href: `/services/${s.slug}`, label: s.name })),
];

export const MENU_HELP: readonly NavLink[] = [
  { href: '/how-it-works', label: 'How it works' },
  { href: '/fees', label: 'Fees & FAQ' },
  { href: '/learn', label: 'Learning Center' },
  { href: '/prepare-online', label: 'Preparing for an online session' },
  { href: '/contact', label: 'Visit us and contact' },
];

/** Normalise a pathname: no trailing slash, no ".html" (static hosting may add either). */
export function cleanPath(pathname: string | null): string {
  if (!pathname) return '/';
  const p = pathname.replace(/\.html$/, '').replace(/\/index$/, '').replace(/\/+$/, '');
  return p === '' ? '/' : p;
}

export function isCurrent(href: string, path: string): boolean {
  if (href === '/services') return path === '/services' || path.startsWith('/services/');
  if (href === '/learn') return path === '/learn' || path.startsWith('/learn/');
  return href === path;
}
