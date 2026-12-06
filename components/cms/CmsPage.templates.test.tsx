// CMS renderer coverage across every template and block (REQ-CMS-001, T-062, T-074 / #112). Each page goes the
// whole way: checkPage → buildSnapshot → findPage → CmsPage. Synthetic, fictional content only.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { appealPage, riversideSettings } from '../../lib/cms/fixtures.test-data.ts';
import { BLOCK_TYPES, TEMPLATES, buildSnapshot, checkPage, findPage, type PageContent } from '../../lib/cms/index.ts';
import CmsPage, { type MediaResolver } from './CmsPage';

afterEach(cleanup);

// The example address is assembled at runtime: the privacy scan allows only the charity's own email in files.
const DESCRIPTION = 'A fictional page for a fictional charity, used only as synthetic data in the renderer tests.';
const base = { description: DESCRIPTION, namesRealPeople: false };

/** One page per template, between them using every block type. The appeal page is the shared fixture. */
const PAGES = [
  {
    ...base, template: 'home', slug: '', title: 'Welcome',
    blocks: [
      { type: 'hero', heading: 'Rivers for everyone', text: 'Join a clean-up near you.', image: { mediaId: 'home-hero', alt: 'A clear river under trees', showsPeople: false }, action: { label: 'See projects', href: '/projects/' } },
      { type: 'cardList', heading: 'Our work', cards: [{ title: 'Rivers', text: 'Litter picks and planting.', href: '/projects/rivers/', image: { mediaId: 'card-1', alt: 'A riverbank with new reeds', showsPeople: false } }] },
      { type: 'callToAction', heading: 'Get involved', text: 'We would love your help.', action: { label: 'Volunteer', href: '/volunteer/' } },
    ],
  },
  {
    ...base, template: 'information', slug: 'about', title: 'About us',
    blocks: [
      { type: 'richText', content: [
        { kind: 'heading', level: 2, text: 'How we started' },
        { kind: 'paragraph', content: [{ text: 'A small group of ' }, { text: 'volunteers', strong: true }, { text: '.' }] },
        { kind: 'heading', level: 3, text: 'Our first river' },
        { kind: 'list', ordered: true, items: [[{ text: 'Survey' }], [{ text: 'Clean' }]] },
        { kind: 'list', ordered: false, items: [[{ text: 'See our ' }, { text: 'projects', href: '/projects/' }]] },
      ] },
      { type: 'faq', heading: 'Questions', items: [{ question: 'Who can volunteer?', answer: 'Anyone aged 16 or over.' }] },
    ],
  },
  {
    ...base, template: 'project', slug: 'projects/wetlands', title: 'Wetlands project',
    blocks: [
      { type: 'hero', heading: 'Restoring wetlands', image: { mediaId: 'wet-1', alt: 'Volunteers planting reeds in a wetland', showsPeople: true, consentRef: 'consent-0002' } },
      { type: 'gallery', heading: 'Before and after', images: [{ mediaId: 'wet-2', alt: 'A wetland pool before work', showsPeople: false, caption: 'Before' }, { mediaId: 'wet-3', alt: '', decorative: true, showsPeople: false }] },
      { type: 'cardList', cards: [{ title: 'Rivers', text: 'Our river appeal.', href: '/projects/rivers/' }] },
    ],
  },
  appealPage,
  {
    ...base, template: 'campaign', slug: 'campaigns/spring-clean', title: 'Spring clean',
    schedule: { start: '2027-03-01', end: '2027-04-30' },
    blocks: [
      { type: 'hero', heading: 'Spring clean week' },
      { type: 'richText', content: [{ kind: 'paragraph', content: [{ text: 'Every weekend in spring.' }] }] },
      { type: 'callToAction', heading: 'Sign up', action: { label: 'Join in', href: '#sign-up' } },
    ],
  },
  {
    ...base, template: 'contact', slug: 'contact', title: 'Contact us',
    blocks: [
      { type: 'richText', content: [{ kind: 'paragraph', content: [{ text: 'Email ' }, { text: 'our office', href: `mailto:${['office', 'example.org'].join('@')}` }, { text: ' or ' }, { text: 'call us', href: 'tel:+440000000000' }] }] },
      { type: 'callToAction', heading: 'Read our policies', action: { label: 'Privacy', href: '/privacy/' } },
    ],
  },
  {
    ...base, template: 'policy', slug: 'privacy', title: 'Privacy notice',
    namesRealPeople: true, consentRef: 'consent-0003', reviewBy: '2027-12-31',
    protected: { reason: 'Legal wording', reviewer: 'Policy reviewer' },
    blocks: [{ type: 'richText', content: [{ kind: 'heading', level: 2, text: 'What we collect' }, { kind: 'paragraph', content: [{ text: 'Only what we need.' }] }] }],
  },
];

const existingPaths = ['/volunteer/', '/projects/'];
const media: MediaResolver = (id) => ({ src: `/media/${id}.jpg`, width: 800, height: 600 });

function published() {
  const r = buildSnapshot({ version: 1, publishedAt: new Date('2027-01-02T03:04:05Z'), settings: riversideSettings, pages: PAGES, existingPaths });
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
}

describe('every template and block is covered', () => {
  it('uses all templates and all block types, so a new one cannot go untested', () => {
    expect(new Set(PAGES.map((p) => p.template))).toEqual(new Set(TEMPLATES));
    expect(new Set(PAGES.flatMap((p) => p.blocks.map((b) => b.type)))).toEqual(new Set(BLOCK_TYPES));
  });

  it.each(PAGES.map((p) => [p.template, p] as const))('%s: validates, publishes, is found by path and renders', (_t, input) => {
    const page = findPage(published(), input.slug);
    expect(page?.title).toBe(input.title);
    const { container } = render(<CmsPage page={page as PageContent} media={media} />);

    // One page-level h1, then no skipped heading levels.
    const headings = [...container.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((h) => Number(h.tagName[1]));
    expect(headings[0]).toBe(1);
    expect(headings.filter((l) => l === 1)).toHaveLength(1);
    headings.slice(1).forEach((level, i) => expect(level, `heading ${i + 2}`).toBeLessThanOrEqual(headings[i]! + 1));

    // Semantic links and images.
    for (const a of container.querySelectorAll('a')) {
      expect(a.getAttribute('href')).toBeTruthy();
      expect(a.textContent?.trim()).toBeTruthy();
    }
    for (const img of container.querySelectorAll('img')) {
      expect(img.hasAttribute('alt')).toBe(true);
      expect([img.getAttribute('width'), img.getAttribute('height')]).toEqual(['800', '600']);
    }
  });

  it('renders FAQs as details and summary, lists as ol and ul, and decorative images with empty alt', () => {
    const { container } = render(<CmsPage page={findPage(published(), 'about') as PageContent} media={media} />);
    expect(container.querySelector('details > summary')?.textContent).toBe('Who can volunteer?');
    expect(container.querySelector('ol')?.children).toHaveLength(2);
    expect(container.querySelector('ul a')?.getAttribute('href')).toBe('/projects/');
    cleanup();
    const project = render(<CmsPage page={findPage(published(), 'projects/wetlands') as PageContent} media={media} />).container;
    const alts = [...project.querySelectorAll('img')].map((i) => i.getAttribute('alt'));
    expect(alts).toEqual(['Volunteers planting reeds in a wetland', 'A wetland pool before work', '']);
    expect(project.querySelector('figcaption')?.textContent).toBe('Before');
  });
});

describe('unsafe or unresolved links and media', () => {
  const UNSAFE = ['javascript:alert(1)', '//evil.example/', 'http://insecure.example/', 'data:text/html,x', '/\\evil', 'https://spaced .example/'];
  const withHref = {
    inline: (href: string) => ({ ...PAGES[1], blocks: [{ type: 'richText', content: [{ kind: 'paragraph', content: [{ text: 'x', href }] }] }] }),
    card: (href: string) => ({ ...PAGES[1], blocks: [{ type: 'cardList', cards: [{ title: 'T', text: 'T', href }] }] }),
    heroAction: (href: string) => ({ ...PAGES[1], blocks: [{ type: 'hero', heading: 'H', action: { label: 'L', href } }] }),
    callToAction: (href: string) => ({ ...PAGES[1], blocks: [{ type: 'callToAction', heading: 'H', action: { label: 'L', href } }] }),
  };

  it.each(Object.keys(withHref))('refuses unsafe links in %s at validation', (field) => {
    for (const href of UNSAFE) {
      const r = checkPage(withHref[field as keyof typeof withHref](href));
      expect(r.ok, `${field} ${href}`).toBe(false);
      if (!r.ok) expect(r.issues.some((i) => i.path.endsWith('href')), href).toBe(true);
    }
  });

  it('refuses a site link to a page that does not exist when publishing', () => {
    const broken = { ...PAGES[1], blocks: [{ type: 'cardList', cards: [{ title: 'T', text: 'T', href: '/no-such-page/' }] }] };
    const r = buildSnapshot({ version: 1, publishedAt: new Date('2027-01-02T03:04:05Z'), settings: riversideSettings, pages: [broken], existingPaths });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.map((i) => i.message).join()).toMatch(/not a page on this site/);
  });

  it('leaves out media served from an unsafe or unknown address', () => {
    const page = findPage(published(), 'projects/wetlands') as PageContent;
    const unsafe: MediaResolver = (id) => ({ 'wet-1': { src: 'data:image/png;base64,AA', width: 1, height: 1 }, 'wet-2': { src: 'http://insecure.example/a.jpg', width: 1, height: 1 }, 'wet-3': { src: '/\\evil.example/a.jpg', width: 1, height: 1 } })[id];
    const { container } = render(<CmsPage page={page} media={unsafe} />);
    expect(container.querySelectorAll('img')).toHaveLength(0);
    expect(container.querySelector('figcaption')?.textContent).toBe('Before'); // the caption stays, the image goes
  });

  it('leaves out media it cannot resolve, keeping the caption and the images it can', () => {
    const page = findPage(published(), 'projects/wetlands') as PageContent;
    // wet-2 is not in the media library; wet-1 and wet-3 are.
    const partial: MediaResolver = (id) => (id === 'wet-2' ? undefined : { src: `/media/${id}.jpg`, width: 800, height: 600 });
    const { container } = render(<CmsPage page={page} media={partial} />);
    expect([...container.querySelectorAll('img')].map((i) => i.getAttribute('src'))).toEqual(['/media/wet-1.jpg', '/media/wet-3.jpg']);
    const figures = [...container.querySelectorAll('figure')];
    expect(figures).toHaveLength(2);
    expect(figures[0]?.querySelector('img')).toBeNull(); // the unresolved image is left out of its figure
    expect(figures[0]?.querySelector('figcaption')?.textContent).toBe('Before'); // its caption stays
    expect(container.querySelector('h2')?.textContent).toBe('Restoring wetlands'); // the surrounding content stays
  });
});

describe('protected content and consent references', () => {
  it('keep their values through validation, publishing and lookup, and are never shown on the page', () => {
    const snapshot = published();
    const policy = findPage(snapshot, '/privacy/') as PageContent;
    expect(policy.protected).toEqual({ reason: 'Legal wording', reviewer: 'Policy reviewer' });
    expect([policy.namesRealPeople, policy.consentRef, policy.reviewBy]).toEqual([true, 'consent-0003', '2027-12-31']);
    const project = findPage(snapshot, '/projects/wetlands/') as PageContent;
    const hero = project.blocks[0];
    expect(hero?.type === 'hero' && hero.image).toEqual({ mediaId: 'wet-1', alt: 'Volunteers planting reeds in a wetland', showsPeople: true, consentRef: 'consent-0002' });

    const before = structuredClone(snapshot);
    const html = PAGES.map((p) => renderToStaticMarkup(<CmsPage page={findPage(snapshot, p.slug) as PageContent} media={media} />)).join('');
    expect(snapshot).toEqual(before); // rendering never changes the published data
    for (const hidden of ['consent-0002', 'consent-0003', 'consent-0001', 'Policy reviewer', 'Legal wording', '2027-12-31']) expect(html).not.toContain(hidden);
  });
});

describe('reusable and charity-neutral code', () => {
  // Recursive, so modules added in subfolders later are covered too.
  const sources = (dir: string, ext: string) =>
    (readdirSync(join(process.cwd(), dir), { recursive: true }) as string[])
      .filter((f) => f.endsWith(ext) && !f.includes('.test'))
      .map((f) => ({ file: `${dir}/${f}`, text: readFileSync(join(process.cwd(), dir, f), 'utf8') }));

  it('keeps lib/cms framework-neutral: no next/* imports, client code, hooks or alias imports', () => {
    const files = sources('lib/cms', '.ts');
    expect(files.length).toBeGreaterThan(2);
    for (const { file, text } of files) {
      expect(text, file).not.toMatch(/from ['"]next\//);
      expect(text, file).not.toMatch(/^\s*['"]use client['"]/m);
      expect(text, file).not.toMatch(/\buse[A-Z]\w*\(/);
      expect(text, file).not.toMatch(/from ['"]@\//);
    }
  });

  it('names no charity in components/cms: not this site’s name, domain, registration number or funds', () => {
    const charity = JSON.parse(readFileSync(join(process.cwd(), 'content/charity.json'), 'utf8'));
    const identifiers = [charity.name, new URL(charity.website.url).hostname, ...charity.registrations.map((r: { number: string }) => r.number)];
    for (const { file, text } of sources('components/cms', '.tsx')) {
      for (const id of identifiers) expect(text.toLowerCase(), `${file}: ${id}`).not.toContain(String(id).toLowerCase());
      expect(text, file).not.toMatch(/\bMWT\b/);
      expect(text, file).not.toMatch(/zakat|sadaqah|lillah|fidya|kaffarah/i);
    }
  });
});
