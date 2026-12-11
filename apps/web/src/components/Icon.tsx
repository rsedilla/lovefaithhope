// Decorative icons drawn with CSS masks (globals.css .ic-*). Always aria-hidden: the text
// next to an icon carries the meaning (SKILL.md §1.7, §13.6).

export type IconName =
  | 'pin' | 'chat' | 'phone' | 'video' | 'home' | 'family' | 'lang' | 'board' | 'peso'
  | 'menu' | 'x' | 'chev' | 'mail' | 'check' | 'info' | 'alert' | 'wifioff' | 'share'
  | 'plus' | 'clock' | 'book'
  | 'lock' | 'shield' | 'out' | 'cal' | 'users' | 'hist' | 'sun' | 'wallet' | 'link' | 'chatq' | 'today'
  | 'heart' | 'image' | 'chevl' | 'chevr' | 'signin' | 'user' | 'tick'
  | 'key' | 'mobile' | 'copy' | 'download' | 'print';

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return <i className={`ic ic-${name}${className ? ` ${className}` : ''}`} aria-hidden="true" />;
}
