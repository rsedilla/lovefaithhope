'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { cleanPath } from './nav';

// The public site's header, banners, footer and phone action bar belong to public pages only. Sign-in,
// sign-up, password reset and the signed-in areas draw their own frame (design/staff-dashboard,
// design/app-shell) and hold their own <main id="main">.
const APP_PREFIXES = ['/sign-in', '/sign-up', '/forgot-password', '/staff', '/portal'];

export function isAppPath(path: string): boolean {
  return APP_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));
}

export function SiteFrame({ top, bottom, children }: { top: ReactNode; bottom: ReactNode; children: ReactNode }) {
  const path = cleanPath(usePathname());
  if (isAppPath(path)) return <>{children}</>;
  return (
    <>
      {top}
      <main id="main" tabIndex={-1}>
        {children}
      </main>
      {bottom}
    </>
  );
}
