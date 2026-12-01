import type { MetadataRoute } from 'next';
import { publicRoutes } from '@/lib/seo/routes';
import { SITE_URL } from '@/lib/site';

export const dynamic = 'force-static';

// lastModified is omitted until a reliable source is agreed (specs/08 §3: [TBD]).
export default function sitemap(): MetadataRoute.Sitemap {
  return publicRoutes().map((path) => ({ url: `${SITE_URL}${path}` }));
}
