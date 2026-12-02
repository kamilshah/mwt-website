import { FUNDS, fundPath } from '@/lib/content/catalog';

/**
 * "Recent work" on the home page: published gallery photos (with their consent and captions), each linking to
 * its fund. Photos stay defined once, in content/funds.json. For variety (owner, 2026-12-02) these are never a
 * fund's card photo, so the home page does not repeat what Donate and Our projects already show.
 */
export const RECENT_WORK_PHOTOS = [
  '/images/projects/ramadan-distribution-layyah-2025-2.jpg',
  '/images/projects/ambulance-azad-kashmir-inside.jpg',
  '/images/projects/orphans-fund-family-support-layyah-2.jpg',
] as const;

/**
 * The recent-work tiles. `exclude` lists photos already shown elsewhere on the page (the banner and the
 * featured project cards): no picture appears twice on a page, so a chosen photo that is already shown is
 * replaced by another published photo of the same fund, or left out if that fund has none.
 */
export function recentWork(exclude: readonly string[] = []) {
  const used = new Set(exclude);
  const items = [];
  for (const src of RECENT_WORK_PHOTOS) {
    const fund = FUNDS.find((f) => f.gallery?.some((g) => g.src === src && g.published !== false));
    if (!fund) throw new Error(`Recent work photo is not a published gallery photo: ${src}`);
    const published = (fund.gallery ?? []).filter((g) => g.published !== false);
    const photo = [published.find((g) => g.src === src)!, ...published].find((g) => !used.has(g.src));
    if (!photo) continue;
    used.add(photo.src);
    items.push({ ...photo, fundName: fund.name, href: fundPath(fund.slug) });
  }
  return items;
}
