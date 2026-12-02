// Fund data as the site sees it: Treasurer-owned content/funds.json merged with the editor-owned
// summary, photo and gallery in content/funds/<slug>.md (lib/content/catalog.ts does the same for the site).
import { readFileSync } from 'node:fs';
import data from '../../content/funds.json' with { type: 'json' };

// gray-matter is a dependency. The "Unit Tests" workflow runs without installing dependencies and sets
// NO_DEPS_TESTS=1, so only there the front-matter tests skip (the T-041 pattern in images.test.mjs).
// Anywhere else a missing package fails the tests instead of hiding them.
let loaded;
try {
  loaded = (await import('gray-matter')).default;
} catch {
  loaded = undefined;
}
export const matter = loaded;
export const needsMatter = {
  skip: !matter && process.env.NO_DEPS_TESTS === '1' ? 'dependencies are not installed in this job (NO_DEPS_TESTS=1)' : false,
};

export const fundFile = (slug) => `content/funds/${slug}.md`;

export function fundFrontMatter(slug) {
  return matter(readFileSync(fundFile(slug), 'utf8')).data;
}

export const FUNDS = !matter ? [] : data.funds.map((f) => {
  const fm = fundFrontMatter(f.slug);
  return {
    ...f,
    summary: typeof fm.summary === 'string' && fm.summary.trim() ? fm.summary.trim() : null,
    ...(fm.image ? { image: fm.image } : {}),
    ...(Array.isArray(fm.gallery) && fm.gallery.length ? { gallery: fm.gallery } : {}),
  };
});
