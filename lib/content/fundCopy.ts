// Longer fund descriptions in content/funds/<slug>.md (server only). Wording migrated verbatim from the
// previous website; each file records its source. Funds without a file show only their summary.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';

const DIR = path.join(process.cwd(), 'content', 'funds');

export function getFundCopy(slug: string): string | null {
  const file = path.join(DIR, `${slug}.md`);
  if (!/^[a-z0-9-]+$/.test(slug) || !existsSync(file)) return null;
  const { content } = matter(readFileSync(file, 'utf8'));
  return content.trim() || null;
}
