import data from '@/content/site-photos.json';

export type SitePhoto = { src: string; alt: string; source: string; focus?: string; showsPeople?: boolean; consentRef?: string };

/** Banner photos for the home and About pages (content/site-photos.json). */
export const SITE_PHOTOS: { homeHero: SitePhoto; about: SitePhoto } = data;
