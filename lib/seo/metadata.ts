import type { Metadata } from 'next';
import { LOGO_ALT, LOGO_HEIGHT, LOGO_PATH, LOGO_WIDTH, OG_LOCALE, SITE_NAME, SITE_URL, TITLE_TEMPLATE } from '@/lib/site';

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
      locale: OG_LOCALE,
      url,
      title: TITLE_TEMPLATE.replace('%s', () => title),
      description,
      images: [{ url: LOGO_PATH, width: LOGO_WIDTH, height: LOGO_HEIGHT, alt: LOGO_ALT }],
    },
  };
}

/** Search results cut descriptions at about 160 characters: the longest of the options that fits, else the last trimmed at a word. */
export const MAX_DESCRIPTION = 160;
export function fitDescription(options: string[], max = MAX_DESCRIPTION): string {
  const fits = options.filter((o) => o.length <= max);
  if (fits.length) return fits.reduce((a, b) => (b.length > a.length ? b : a));
  const last = options[options.length - 1];
  const cut = last.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:]$/, '')}…`;
}
