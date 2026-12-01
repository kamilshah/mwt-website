export const CANONICAL_ORIGIN = 'https://mercywelfaretrust.com';

/** Turns a canonical URL from the sitemap into a path on the local preview server. */
export function toLocalPath(url) {
  return url.replace(CANONICAL_ORIGIN, '') || '/';
}

/** Reads the sitemap from the running site and returns its <loc> URLs. */
export async function sitemapUrls(request) {
  const res = await request.get('/sitemap.xml');
  const xml = await res.text();
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
}
