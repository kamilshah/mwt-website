import type { Metadata } from 'next';
import { LOGO_HEIGHT, LOGO_PATH, LOGO_WIDTH, SITE_NAME, SITE_URL } from '@/lib/site';

/** Absolute canonical URL for a site path (paths end with "/" to match trailingSlash). */
export function canonicalUrl(path: string): string {
  const clean = path === '/' ? '/' : `/${path.replace(/^\/+|\/+$/g, '')}/`;
  return `${SITE_URL}${clean}`;
}

/** Route metadata with an explicit canonical and Open Graph data. */
export function pageMetadata({ title, description, path }: { title: string; description: string; path: string }): Metadata {
  const url = canonicalUrl(path);
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: 'website',
      siteName: SITE_NAME,
      locale: 'en_GB',
      url,
      title: `${title} | ${SITE_NAME}`,
      description,
      images: [{ url: LOGO_PATH, width: LOGO_WIDTH, height: LOGO_HEIGHT, alt: 'Mercy Welfare Trust logo' }],
    },
  };
}
