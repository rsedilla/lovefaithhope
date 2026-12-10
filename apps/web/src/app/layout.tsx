import type { Metadata, Viewport } from 'next';
import { Lexend, Nunito } from 'next/font/google';
import type { ReactNode } from 'react';
import { ActionBar } from '@/components/Chrome';
import { Footer } from '@/components/Footer';
import { Header } from '@/components/Header';
import { SiteFrame } from '@/components/SiteFrame';
import { RouteFocus, SwRegister } from '@/components/SwRegister';
import { THEME_COLOR } from '@/content/brand';
import { CLINIC, SITE_URL } from '@/content/clinic';
import './globals.css';

// Fonts are downloaded at build time and served from this site as WOFF2: no request to Google at run time
// (design/emc-style/spec-option-b.md §1.2, design/brand/brand.md). Latin + Latin Extended (for ñ).
// Body: Lexend 400/500/600. Headings: Nunito 900 and 800 (F1), as two calls so only the 900 weight (the big
// headings on the first screen) is preloaded; each call's files share one preload setting.
const lexend = Lexend({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '500', '600'],
  variable: '--font-lexend',
  display: 'swap',
  preload: false,
});
const nunito900 = Nunito({ subsets: ['latin', 'latin-ext'], weight: '900', variable: '--font-nunito-900', display: 'swap' });
const nunito800 = Nunito({
  subsets: ['latin', 'latin-ext'],
  weight: '800',
  variable: '--font-nunito-800',
  display: 'swap',
  preload: false,
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: CLINIC.shortName,
  title: `${CLINIC.name} | Binondo & Online`,
  formatDetection: { telephone: false, email: false, address: false },
  icons: {
    icon: [{ url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180' }],
  },
  appleWebApp: { capable: true, title: CLINIC.shortName, statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: THEME_COLOR,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${lexend.variable} ${nunito900.variable} ${nunito800.variable}`}>
      <body>
        <a className="skip" href="#main">
          Skip to main content
        </a>
        <SiteFrame
          top={<Header />}
          bottom={
            <>
              <Footer />
              <ActionBar />
            </>
          }
        >
          {children}
        </SiteFrame>
        <SwRegister />
        <RouteFocus />
      </body>
    </html>
  );
}
