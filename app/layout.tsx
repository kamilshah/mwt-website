import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { SITE_URL } from '@/lib/site';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'Mercy Welfare Trust',
    template: '%s | Mercy Welfare Trust',
  },
  description:
    'Mercy Welfare Trust, UK Registered Charity 1147907. Supporting charitable welfare initiatives with clarity, accountability, and care.',
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    siteName: 'Mercy Welfare Trust',
    url: SITE_URL,
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-GB">
      <body>{children}</body>
    </html>
  );
}
