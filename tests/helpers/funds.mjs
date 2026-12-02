// Fund data as the site sees it: Treasurer-owned content/funds.json merged with the editor-owned
// summary, photo and gallery in content/funds/<slug>.md (lib/content/catalog.ts does the same for the site).
import { readFileSync } from 'node:fs';
import matter from 'gray-matter';
import data from '../../content/funds.json' with { type: 'json' };

export const fundFile = (slug) => `content/funds/${slug}.md`;

export function fundFrontMatter(slug) {
  return matter(readFileSync(fundFile(slug), 'utf8')).data;
}

export const FUNDS = data.funds.map((f) => {
  const fm = fundFrontMatter(f.slug);
  return {
    ...f,
    summary: typeof fm.summary === 'string' && fm.summary.trim() ? fm.summary.trim() : null,
    ...(fm.image ? { image: fm.image } : {}),
    ...(Array.isArray(fm.gallery) && fm.gallery.length ? { gallery: fm.gallery } : {}),
  };
});
