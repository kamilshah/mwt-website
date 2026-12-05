// CMS snapshot builder (specs/06 §9, T-061): the whole site is checked before anything is published.
import { describe, expect, it } from 'vitest';
import { appealPage, riversideSettings } from './fixtures.test-data.ts';
import { MAX_SNAPSHOT_BYTES, buildSnapshot, findPage, toPath } from './index.ts';

const at = new Date('2027-01-02T03:04:05Z');
const existingPaths = ['/', '/about/', '/contact/', '/privacy/', '/projects/', '/volunteer/', '/projects/wetlands/'];
const build = (patch: Record<string, unknown> = {}) => buildSnapshot({ version: 1, publishedAt: at, settings: riversideSettings, pages: [appealPage], existingPaths, ...patch });
const paths = (patch: Record<string, unknown> = {}) => {
  const r = build(patch);
  return r.ok ? [] : r.issues.map((i) => i.path);
};

describe('buildSnapshot', () => {
  it('builds a versioned snapshot of valid content', () => {
    const r = build();
    expect(r.ok && r.value).toEqual({ format: 1, version: 1, publishedAt: '2027-01-02T03:04:05.000Z', settings: riversideSettings, pages: [appealPage] });
  });

  it('reports every problem across settings and pages, with paths', () => {
    expect(paths({ version: 0, publishedAt: new Date('nope'), settings: { ...riversideSettings, name: '' }, pages: [{ ...appealPage, title: '' }] })).toEqual([
      'version', 'publishedAt', 'settings.name', 'pages[0].title',
    ]);
    expect(paths({ settings: null })).toEqual(['settings.value']);
  });

  it('refuses duplicate slugs and slugs the site already serves', () => {
    expect(paths({ pages: [appealPage, { ...appealPage, slug: 'projects/rivers' }] })).toEqual(['pages[1].slug']);
    expect(paths({ existingPaths: [...existingPaths, '/projects/rivers/'] })).toEqual(['pages[0].slug']);
  });

  it('refuses site links to pages that do not exist, in settings and in blocks', () => {
    expect(paths({ existingPaths: existingPaths.filter((p) => p !== '/volunteer/' && p !== '/about/') })).toEqual([
      'settings.navigation[0].href', 'pages[0].blocks[0].action.href',
    ]);
    const linked = { ...appealPage, slug: 'projects/lakes', blocks: [{ type: 'callToAction', heading: 'See rivers', action: { label: 'Rivers', href: '/projects/rivers/#top' } }] };
    expect(paths({ pages: [appealPage, linked] })).toEqual([]);
  });

  it('refuses a snapshot over the size limit', () => {
    const big = Array.from({ length: 40 }, (_, i) => ({ ...appealPage, slug: `projects/p${i}`, blocks: [{ type: 'faq', items: Array.from({ length: 30 }, () => ({ question: 'Is this long?', answer: 'x'.repeat(2000) })) }] }));
    const r = build({ pages: [appealPage, ...big] });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.issues[0]?.message).toContain(String(MAX_SNAPSHOT_BYTES));
  });
});

describe('findPage and toPath', () => {
  it('finds a page with or without a trailing slash, ignoring query and fragment', () => {
    const r = build();
    if (!r.ok) throw new Error('fixture should build');
    expect(findPage(r.value, '/projects/rivers')?.title).toBe(appealPage.title);
    expect(findPage(r.value, '/projects/rivers/?ref=x#top')?.title).toBe(appealPage.title);
    expect(findPage(r.value, '/projects/')).toBeUndefined();
    expect([toPath(''), toPath('/'), toPath('a/b'), toPath('/a/b/')]).toEqual(['/', '/', '/a/b', '/a/b']);
  });
});
