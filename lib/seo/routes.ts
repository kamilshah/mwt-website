import { FUNDS, fundPath } from '@/lib/content/catalog';
import { contentPagePath, listPages } from '@/lib/content/pages';

/** Every public, indexable route (used by the sitemap and checked by tests). */
export const STATIC_ROUTES = ['/', '/about-us/', '/donate/', '/gift-aid-form/', '/contact-us/', '/100-donation-policy/', '/privacy-policy/', '/bank-transfer/', '/our-projects/', '/our-projects/past/'];

export function publicRoutes(): string[] {
  return [...STATIC_ROUTES, ...FUNDS.map((f) => fundPath(f.slug)), ...listPages().map((p) => contentPagePath(p.slug))];
}
