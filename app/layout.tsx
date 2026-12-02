import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import SiteFooter from '@/components/layout/SiteFooter';
import SiteHeader from '@/components/layout/SiteHeader';
import TestSiteBanner from '@/components/layout/TestSiteBanner';
import JsonLd, { organizationJsonLd } from '@/components/seo/JsonLd';
import { LOGO_HEIGHT, LOGO_PATH, LOGO_WIDTH, SITE_URL } from '@/lib/site';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'Mercy Welfare Trust',
    template: '%s | Mercy Welfare Trust',
  },
  description:
    'Mercy Welfare Trust, UK Registered Charity 1147907. Helping humanity through food, healthcare, education and emergency relief.',
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    siteName: 'Mercy Welfare Trust',
    locale: 'en_GB',
    url: SITE_URL,
    images: [{ url: LOGO_PATH, width: LOGO_WIDTH, height: LOGO_HEIGHT, alt: 'Mercy Welfare Trust logo' }],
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
        <JsonLd data={organizationJsonLd()} />
        <TestSiteBanner />
        <SiteHeader />
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
