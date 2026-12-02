import { FUNDS, fundPath } from '@/lib/content/catalog';

/**
 * "Recent work" on the home page: published gallery photos (with their consent and captions) chosen by the
 * owner on 2026-12-02, each linking to its fund. Photos stay defined once, in content/funds.json.
 */
export const RECENT_WORK_PHOTOS = [
  '/images/projects/ramadan-distribution-layyah-2025-1.jpg',
  '/images/projects/ambulance-azad-kashmir-front.jpg',
  '/images/projects/orphans-fund-family-support-layyah-1.jpg',
] as const;

export function recentWork() {
  return RECENT_WORK_PHOTOS.map((src) => {
    const fund = FUNDS.find((f) => f.gallery?.some((g) => g.src === src && g.published !== false));
    const photo = fund?.gallery?.find((g) => g.src === src);
    if (!fund || !photo) throw new Error(`Recent work photo is not a published gallery photo: ${src}`);
    return { ...photo, fundName: fund.name, href: fundPath(fund.slug) };
  });
}
