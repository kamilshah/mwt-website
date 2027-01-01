import data from '@/content/testimonials.json';
import type { SitePhoto } from '@/lib/content/sitePhotos';

export type Testimonial = { quote?: string; caption: string; photo?: SitePhoto };

/** Home page testimonials (content/testimonials.json): quotes and photos of people supported, without names. A photo sits beside a quote only when it shows the person who said it. */
export const TESTIMONIALS: Testimonial[] = data.testimonials;
