// Giving-guide pages (content/pages) that explain a fund, keyed by fund slug. The guide pages keep the
// old site's URLs (/zakat/, /fidiyah/ ...) while fund pages use /product/<slug>/.
import { getPage } from '@/lib/content/pages';

export const GUIDE_FOR_FUND: Readonly<Record<string, string>> = {
  zakat: 'zakat',
  sadaqah: 'sadaqah',
  fidya: 'fidiyah',
  kaffarah: 'kaffarah',
  lillah: 'lillah',
  'ahlul-bayth-fund': 'ahlul-bayth-fund',
};

/** The published guide for a fund, if there is one. */
export function guideForFund(fundSlug: string): { title: string; path: string } | undefined {
  const slug = GUIDE_FOR_FUND[fundSlug];
  const page = slug ? getPage(slug) : undefined;
  return page ? { title: page.title, path: `/${page.slug}/` } : undefined;
}

/** All published guides, in a fixed order, for navigation. */
export function publishedGuides(): { title: string; path: string }[] {
  return Object.keys(GUIDE_FOR_FUND)
    .map(guideForFund)
    .filter((g): g is { title: string; path: string } => Boolean(g));
}
