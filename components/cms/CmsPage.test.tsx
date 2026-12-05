// CMS page rendering (REQ-CMS-001, T-062), with the fictional charity from lib/cms's fixtures.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { appealPage } from '../../lib/cms/fixtures.test-data.ts';
import { checkPage, type PageContent } from '../../lib/cms/index.ts';
import CmsPage, { type MediaResolver } from './CmsPage';

const page = (() => {
  const r = checkPage(appealPage);
  if (!r.ok) throw new Error('fixture must be valid');
  return r.value;
})();
const media: MediaResolver = (id) => (id === 'missing' ? undefined : { src: `/media/${id}.jpg`, width: 800, height: 600 });
const withBlocks = (blocks: unknown[]): PageContent => {
  const r = checkPage({ ...appealPage, blocks });
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value;
};

describe('CmsPage', () => {
  it('has one h1, the page title, and a sensible heading order', () => {
    render(<CmsPage page={page} media={media} />);
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual([page.title]);
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Clear water, together', 'What the appeal pays for', 'Other projects', 'Ready to help?',
    ]);
    expect(screen.getByRole('heading', { level: 3, name: 'Wetlands' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Other projects' })).toBeTruthy();
  });

  it('renders rich text, links, cards, FAQs and calls to action from the page data', () => {
    render(<CmsPage page={page} media={media} />);
    expect(screen.getByText('safety training').tagName).toBe('STRONG');
    expect(screen.getByRole('link', { name: 'privacy notice' }).getAttribute('href')).toBe('/privacy/');
    expect(screen.getByRole('link', { name: 'Wetlands' }).getAttribute('href')).toBe('/projects/wetlands/');
    expect(screen.getByRole('link', { name: 'Volunteer' }).getAttribute('href')).toBe('/volunteer/');
    expect(screen.getByText('Can I join on the day?').tagName).toBe('SUMMARY');
    expect(within(screen.getByRole('region', { name: 'Ready to help?' })).getByRole('link', { name: 'Get in touch' }).getAttribute('href')).toBe('/contact/');
  });

  it('adds no words of its own: all visible text comes from the page', () => {
    const { container } = render(<CmsPage page={page} media={media} />);
    const source = JSON.stringify(page);
    const texts = [...container.querySelectorAll('*')].flatMap((el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent?.trim() ?? ''));
    for (const text of texts.filter(Boolean)) expect(source, text).toContain(text);
  });

  it('renders images with size, alt text and loading hints; decorative images have empty alt', () => {
    const { container } = render(<CmsPage page={page} media={media} />);
    const [hero, divider] = [...container.querySelectorAll('img')];
    expect(hero?.getAttribute('alt')).toBe('Volunteers lifting litter from a shallow river');
    expect([hero?.getAttribute('loading'), hero?.getAttribute('width'), hero?.getAttribute('height')]).toEqual(['eager', '800', '600']);
    expect(divider?.getAttribute('alt')).toBe('');
    expect(divider?.getAttribute('loading')).toBe('lazy');
    expect(screen.getByText('A river bend at dusk').tagName).toBe('FIGCAPTION');
  });

  it('leaves out images it cannot resolve, or whose address is unsafe', () => {
    const blocks = [{ type: 'gallery', images: ['missing', 'evil', 'proto'].map((mediaId) => ({ mediaId, alt: 'A tall oak tree', showsPeople: false })) }];
    const unsafe: MediaResolver = (id) => (id === 'evil' ? { src: 'javascript:alert(1)', width: 1, height: 1 } : id === 'proto' ? { src: '//evil.example/x.jpg', width: 1, height: 1 } : undefined);
    const { container } = render(<CmsPage page={withBlocks(blocks)} media={unsafe} />);
    expect(container.querySelectorAll('img')).toHaveLength(0);
  });

  it('uses h2 card titles when a card list has no heading, and numbered lists when ordered', () => {
    render(
      <CmsPage
        page={withBlocks([
          { type: 'cardList', cards: [{ title: 'Lakes', text: 'Lake care.', href: '/lakes/' }] },
          { type: 'richText', content: [{ kind: 'list', ordered: true, items: [[{ text: 'First' }]] }, { kind: 'heading', level: 3, text: 'Detail' }] },
        ])}
        media={media}
      />,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Lakes' })).toBeTruthy();
    expect(screen.getByText('First').closest('ol')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'Detail' })).toBeTruthy();
  });

  it('renders on the server with react-dom/server, with no scripts, preloading only the hero image', () => {
    const html = renderToStaticMarkup(<CmsPage page={page} media={media} />);
    expect(html).toContain('<article class="container content-page"><h1>');
    expect(html.match(/<link rel="preload"[^>]*>/g)).toEqual(['<link rel="preload" as="image" href="/media/river-1.jpg"/>']);
    expect(html).not.toMatch(/<script/i);
  });

  it('is framework-neutral: no next/* imports, client code, hooks or alias imports', () => {
    const source = readFileSync(join(process.cwd(), 'components/cms/CmsPage.tsx'), 'utf8');
    expect(source).not.toMatch(/from ['"]next\//);
    expect(source).not.toMatch(/^\s*['"]use client['"]/m);
    expect(source).not.toMatch(/\buse[A-Z]\w*\(/);
    expect(source).not.toMatch(/from ['"]@\//);
  });
});
