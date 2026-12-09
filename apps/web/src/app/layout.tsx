import type { Metadata, Viewport } from 'next';
import { Lexend, Quicksand } from 'next/font/google';
import type { ReactNode } from 'react';
import { ActionBar, Banner, HelpStrip } from '@/components/Chrome';
import { Footer } from '@/components/Footer';
import { Header } from '@/components/Header';
import { SiteFrame } from '@/components/SiteFrame';
import { RouteFocus, SwRegister } from '@/components/SwRegister';
import { THEME_COLOR } from '@/content/brand';
import { CLINIC, SITE_URL } from '@/content/clinic';
import './globals.css';

// Fonts are downloaded at build time and served from this site: no request to Google at run time.
const lexend = Lexend({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-lexend', display: 'swap' });
const quicksand = Quicksand({ subsets: ['latin'], weight: ['600', '700'], variable: '--font-quicksand', display: 'swap' });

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
    <html lang="en" className={`${lexend.variable} ${quicksand.variable}`}>
      <body>
        <a className="skip" href="#main">
          Skip to main content
        </a>
        <SiteFrame
          top={
            <>
              <Header />
              <Banner />
            </>
          }
          bottom={
            <>
              <HelpStrip />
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
