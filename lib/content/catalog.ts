// Fund catalogue (server only): the Treasurer-owned data in content/funds.json merged with the editor-owned
// summary, photo and gallery in content/funds/<slug>.md (specs/06 §4). Browser code imports './fund' instead.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import data from '@/content/funds.json';
import { CHARITY, DONATION_CATEGORY_SLUGS } from '@/lib/site';
import { checkFundReferences } from '@/lib/tenant/config';
import type { Fund } from './fund';

export { EDITOR_FUND_FIELDS, fundPath, type Fund } from './fund';

type FundContent = Pick<Fund, 'summary' | 'image' | 'gallery'>;

function fundContent(slug: string): FundContent {
  const file = path.join(process.cwd(), 'content', 'funds', `${slug}.md`);
  const { data: fm } = matter(readFileSync(file, 'utf8'));
  return {
    summary: typeof fm.summary === 'string' && fm.summary.trim() ? fm.summary.trim() : null,
    ...(fm.image ? { image: fm.image } : {}),
    ...(Array.isArray(fm.gallery) && fm.gallery.length ? { gallery: fm.gallery } : {}),
  };
}

export const FUNDS: readonly Fund[] = (data.funds as Omit<Fund, keyof FundContent>[]).map((f) => ({
  ...f,
  ...fundContent(f.slug),
}));

export function getFund(slug: string): Fund | undefined {
  return FUNDS.find((f) => f.slug === slug);
}

// The charity configuration names funds by slug; a slug with no fund stops the build instead of silently
// dropping a link (content/charity.json, docs/TENANT-CONFIG.md §3).
const fundReferenceIssues = checkFundReferences(CHARITY, FUNDS.map((f) => f.slug));
if (fundReferenceIssues.length) {
  throw new Error(`Invalid charity configuration (content/charity.json):\n${fundReferenceIssues.map((i) => `  ${i.path}: ${i.message}`).join('\n')}`);
}

/** Funds listed as ways to give, in the configured order (each one exists: checked above). */
export const DONATION_FUNDS: readonly Fund[] = DONATION_CATEGORY_SLUGS.map((slug) => getFund(slug) as Fund);

/** Funds shown as "Our projects" (the old site's Projects category: every fund except Zakat and Sadaqah). */
export const PROJECT_FUNDS: readonly Fund[] = FUNDS.filter(
  (f) => !(DONATION_CATEGORY_SLUGS as readonly string[]).includes(f.slug),
);
