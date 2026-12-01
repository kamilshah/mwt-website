// Loads editor-managed pages from content/pages/*.md at build time (server only).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { type PageImage, validatePage } from '@/lib/content/validatePage';

export type ContentPage = {
  slug: string;
  title: string;
  description: string;
  hero: PageImage | null;
  body: string;
};

const PAGES_DIR = path.join(process.cwd(), 'content', 'pages');
const PUBLIC_DIR = path.join(process.cwd(), 'public');

const imageExists = (src: string) => existsSync(path.join(PUBLIC_DIR, src));

function readPage(file: string): ContentPage & { published: boolean } {
  const slug = path.basename(file, '.md');
  const { data, content } = matter(readFileSync(path.join(PAGES_DIR, file), 'utf8'));
  const errors = validatePage(slug, data, content, imageExists);
  if (errors.length) throw new Error(`content/pages/${file} is not valid:\n- ${errors.join('\n- ')}`);
  return {
    slug,
    title: String(data.title).trim(),
    description: String(data.description).trim(),
    hero: (data.hero as PageImage | undefined) ?? null,
    body: content.trim(),
    published: data.published !== false,
  };
}

/** Published pages only (published: false keeps a draft out of the site and sitemap). */
export function listPages(): ContentPage[] {
  if (!existsSync(PAGES_DIR)) return [];
  return readdirSync(PAGES_DIR)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map(readPage)
    .filter((p) => p.published)
    .map(({ slug, title, description, hero, body }) => ({ slug, title, description, hero, body }));
}

export function getPage(slug: string): ContentPage | undefined {
  return listPages().find((p) => p.slug === slug);
}

export function contentPagePath(slug: string): string {
  return `/${slug}/`;
}
