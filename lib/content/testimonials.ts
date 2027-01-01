import data from '@/content/testimonials.json';
import type { SitePhoto } from '@/lib/content/sitePhotos';

export type Testimonial = { quote: string; caption: string; photo?: SitePhoto };

/** Home page testimonials (content/testimonials.json): quotes without names, each with a photo where there is consent. */
export const TESTIMONIALS: Testimonial[] = data.testimonials;
