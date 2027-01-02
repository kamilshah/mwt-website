import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import CookieChoice from '@/components/layout/CookieChoice';
import FaultReporter from '@/components/layout/FaultReporter';
import SiteFooter from '@/components/layout/SiteFooter';
import SiteHeader from '@/components/layout/SiteHeader';
import TestSiteBanner from '@/components/layout/TestSiteBanner';
import JsonLd, { organizationJsonLd } from '@/components/seo/JsonLd';
import { DEFAULT_DESCRIPTION, LOGO_ALT, LOGO_HEIGHT, LOGO_PATH, LOGO_WIDTH, OG_LOCALE, SITE_NAME, SITE_URL, TITLE_TEMPLATE } from '@/lib/site';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: SITE_NAME,
    template: TITLE_TEMPLATE,
  },
  description: DEFAULT_DESCRIPTION,
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    siteName: SITE_NAME,
    locale: OG_LOCALE,
    url: SITE_URL,
    images: [{ url: LOGO_PATH, width: LOGO_WIDTH, height: LOGO_HEIGHT, alt: LOGO_ALT }],
  },
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-GB">
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <CookieChoice />
        <JsonLd data={organizationJsonLd()} />
        <TestSiteBanner />
        <FaultReporter />
        <SiteHeader />
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
