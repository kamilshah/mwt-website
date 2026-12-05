// Ported from the charity platform's Website Module (W-1) so this site's CMS stays compatible with it (T-061).
// Published snapshot (CMS, specs/06 §9; the platform's ADR-018): one immutable, versioned JSON document holding a
// site's settings and every published page. Publishing writes a new snapshot and moves a pointer; the public site
// only reads snapshots. buildSnapshot checks the whole site at once, so a published site is always consistent.
import { join, type Issue, type Result } from './check.ts';
import { checkPage, type PageContent } from './page.ts';
import { checkSiteSettings, type SiteSettings } from './settings.ts';

export const SNAPSHOT_FORMAT = 1;
/** Upper bound for one snapshot, so the public site can read it per request [proposal; measure before raising]. */
export const MAX_SNAPSHOT_BYTES = 1_000_000;

export type SiteSnapshot = {
  readonly format: typeof SNAPSHOT_FORMAT;
  readonly version: number;
  readonly publishedAt: string;
  readonly settings: SiteSettings;
  readonly pages: readonly PageContent[];
};

export type SnapshotInput = {
  /** One more than the current published version (1 for the first). */
  readonly version: number;
  readonly publishedAt: Date;
  readonly settings: unknown;
  readonly pages: readonly unknown[];
  /** Paths the site already serves outside the CMS (for example static pages). CMS slugs may not take them. */
  readonly existingPaths?: readonly string[];
};

/** "/a/b/" and "/a/b" are the same page; "" and "/" are the home page. */
export const toPath = (slugOrPath: string): string => `/${slugOrPath.replace(/^\/+|\/+$/g, '')}`.replace(/^\/$/, '/');

/** Builds a snapshot from candidate content, or returns every problem across the settings and all pages. */
export function buildSnapshot(input: SnapshotInput): Result<SiteSnapshot> {
  const issues: Issue[] = [];
  if (!Number.isInteger(input.version) || input.version < 1) issues.push({ path: 'version', message: 'must be a whole number from 1' });
  if (Number.isNaN(input.publishedAt.getTime())) issues.push({ path: 'publishedAt', message: 'must be a real date and time' });

  const settings = checkSiteSettings(input.settings);
  if (!settings.ok) issues.push(...settings.issues.map((i) => ({ path: join('settings', i.path || 'value'), message: i.message })));

  const pages: PageContent[] = [];
  input.pages.forEach((candidate, i) => {
    const page = checkPage(candidate);
    if (page.ok) pages.push(page.value);
    else issues.push(...page.issues.map((issue) => ({ path: join(join('pages', i), issue.path || 'value'), message: issue.message })));
  });

  const existing = new Set((input.existingPaths ?? []).map(toPath));
  const seen = new Map<string, number>();
  pages.forEach((page, i) => {
    const path = toPath(page.slug);
    if (seen.has(path)) issues.push({ path: join(join('pages', i), 'slug'), message: `duplicates page ${seen.get(path)} (${path})` });
    else seen.set(path, i);
    if (existing.has(path)) issues.push({ path: join(join('pages', i), 'slug'), message: `${path} is already served by the site outside the CMS` });
  });

  // Every site link must reach a CMS page or an existing path; fragments, queries and external links are left alone.
  const reachable = new Set([...seen.keys(), ...existing]);
  const internal = (href: string) => (href.startsWith('/') ? toPath(href.split(/[?#]/)[0] ?? '') : undefined);
  const checkLinks = (value: unknown, path: string): void => {
    if (Array.isArray(value)) return value.forEach((v, i) => checkLinks(v, join(path, i)));
    if (!value || typeof value !== 'object') return;
    for (const [key, v] of Object.entries(value)) {
      const target = key === 'href' && typeof v === 'string' ? internal(v) : undefined;
      if (target && !reachable.has(target)) issues.push({ path: join(path, key), message: `links to ${target}, which is not a page on this site` });
      else checkLinks(v, join(path, key));
    }
  };
  if (settings.ok) checkLinks(settings.value, 'settings');
  pages.forEach((page, i) => checkLinks(page.blocks, join(join('pages', i), 'blocks')));

  if (issues.length || !settings.ok) return { ok: false, issues };
  const snapshot: SiteSnapshot = { format: SNAPSHOT_FORMAT, version: input.version, publishedAt: input.publishedAt.toISOString(), settings: settings.value, pages };
  const bytes = new TextEncoder().encode(JSON.stringify(snapshot)).length;
  if (bytes > MAX_SNAPSHOT_BYTES) return { ok: false, issues: [{ path: '', message: `snapshot is ${bytes} bytes; the limit is ${MAX_SNAPSHOT_BYTES}` }] };
  return { ok: true, value: snapshot };
}

/** The published page at a request path, if any. */
export function findPage(snapshot: SiteSnapshot, requestPath: string): PageContent | undefined {
  const path = toPath(requestPath.split(/[?#]/)[0] ?? '');
  return snapshot.pages.find((page) => toPath(page.slug) === path);
}
