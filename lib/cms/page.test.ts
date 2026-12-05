// W-1 acceptance: page content for any charity, with consent and schedule safeguards (specs/06 §9, T-061).
import { readdirSync, readFileSync } from 'node:fs';
import { join as joinPath } from 'node:path';
import { describe, expect, it } from 'vitest';
import { appealPage } from './fixtures.test-data.ts';
import { checkPage } from './index.ts';

const paths = (input: unknown) => {
  const r = checkPage(input);
  return r.ok ? [] : r.issues.map((i) => i.path);
};
const page = (patch: Record<string, unknown>) => ({ ...appealPage, ...patch });
const withBlock = (block: unknown) => page({ blocks: [block] });

describe('checkPage', () => {
  it('accepts a page using every block type', () => {
    expect(checkPage(appealPage)).toEqual({ ok: true, value: appealPage });
  });

  it('refuses non-objects, missing fields and unknown fields such as a charity id', () => {
    expect(paths('page')).toEqual(['']);
    expect(paths({})).toEqual(['template', 'slug', 'title', 'description', 'blocks', 'namesRealPeople']);
    expect(paths(page({ charityId: 'other' }))).toEqual(['charityId']);
  });

  it('checks slugs: home is empty, others are lower-case segments, platform routes are reserved', () => {
    const home = page({ template: 'home', slug: '', schedule: undefined });
    expect(paths(home)).toEqual([]);
    expect(paths({ ...home, slug: 'home' })).toEqual(['slug']);
    expect(paths(page({ template: 'information', slug: '', schedule: undefined }))).toEqual(['slug']);
    for (const slug of ['About', 'a//b', 'a/b/c/d', 'trailing-', 'api/x', 'admin', '../x', 7]) expect(paths(page({ slug }))).toEqual(['slug']);
  });

  it('requires a schedule for campaigns and appeals only, with real dates in order', () => {
    expect(paths(page({ template: 'campaign' }))).toEqual(['schedule.end']);
    expect(paths(page({ template: 'campaign', schedule: undefined }))).toEqual(['schedule']);
    expect(paths(page({ template: 'appeal', schedule: undefined }))).toEqual(['schedule']);
    expect(paths(page({ template: 'project' }))).toEqual(['schedule']);
    expect(paths(page({ schedule: { start: '2027-02-30' } }))).toEqual(['schedule.start']);
    expect(paths(page({ schedule: { start: '2027-03-01', end: '2027-02-01' } }))).toEqual(['schedule.end']);
    expect(paths(page({ template: 'campaign', schedule: { start: '2027-03-01', end: '2027-04-01' } }))).toEqual([]);
    expect(paths(page({ reviewBy: 'soon' }))).toEqual(['reviewBy']);
  });

  it('requires consent references when people are shown or named', () => {
    expect(paths(page({ namesRealPeople: true }))).toEqual(['consentRef']);
    expect(paths(page({ namesRealPeople: true, consentRef: 'consent-0002' }))).toEqual([]);
    expect(paths(withBlock({ type: 'hero', heading: 'Hi', image: { mediaId: 'm1', alt: 'Two volunteers smiling', showsPeople: true } }))).toEqual(['blocks[0].image.consentRef']);
    expect(paths(page({ consentRef: 'Jane Doe' }))).toEqual(['consentRef']);
  });

  it('requires alt text unless an image is decorative', () => {
    const gallery = (img: object) => withBlock({ type: 'gallery', images: [img] });
    expect(paths(gallery({ mediaId: 'm1', alt: 'img', showsPeople: false }))).toEqual(['blocks[0].images[0].alt']);
    expect(paths(gallery({ mediaId: 'm1', alt: 'A tree', decorative: true, showsPeople: false }))).toEqual(['blocks[0].images[0].alt']);
    expect(paths(gallery({ mediaId: 'm1', alt: 'A tall oak tree', showsPeople: 'no' }))).toEqual(['blocks[0].images[0].showsPeople']);
  });

  it('refuses unknown blocks, HTML, unsafe links and bad rich text', () => {
    expect(paths(withBlock({ type: 'html', html: '<script>' }))).toEqual(['blocks[0].type']);
    expect(paths(withBlock({ type: 'hero', heading: '<img src=x onerror=alert(1)>', action: { label: 'Go', href: 'data:text/html,x' } }))).toEqual(['blocks[0].heading', 'blocks[0].action.href']);
    expect(paths(withBlock({ type: 'richText', content: [{ kind: 'heading', level: 1, text: 'Title' }, { kind: 'quote', text: 'x' }] }))).toEqual(['blocks[0].content[0].level', 'blocks[0].content[1].kind']);
    expect(paths(withBlock({ type: 'richText', content: [{ kind: 'paragraph', content: [{ text: 'x', href: 'http://plain.example' }] }] }))).toEqual(['blocks[0].content[0].content[0].href']);
    expect(paths(withBlock({ type: 'richText', content: [{ kind: 'list', ordered: 'yes', items: [[]] }] }))).toEqual(['blocks[0].content[0].ordered', 'blocks[0].content[0].items[0]']);
    expect(paths(withBlock({ type: 'cardList', cards: [{ title: 'T', text: '', href: '/x/' }] }))).toEqual(['blocks[0].cards[0].text']);
    expect(paths(withBlock({ type: 'faq', heading: '', items: [{ question: 'Q?', answer: 'A' }] }))).toEqual(['blocks[0].heading', 'blocks[0].items[0].question']);
    expect(paths(withBlock({ type: 'callToAction', heading: 'Act', text: '', action: { label: 'Go', href: '#top' } }))).toEqual(['blocks[0].text']);
    expect(paths(page({ blocks: [] }))).toEqual(['blocks']);
  });
});

describe('protected content', () => {
  it('accepts a reason and a reviewer role, and checks both', () => {
    expect(paths(page({ protected: { reason: 'Religious guidance', reviewer: 'Scholarly reviewer' } }))).toEqual([]);
    expect(paths(page({ protected: { reason: 'x', reviewer: 'Scholarly reviewer' } }))).toEqual(['protected.reason']);
    expect(paths(page({ protected: true }))).toEqual(['protected']);
  });
});

describe('no charity-specific code', () => {
  it('the module source names no charity and no charity-specific fund', () => {
    const dir = joinPath(process.cwd(), 'lib/cms'); // tests run from the repository root (jsdom has no file URL)
    const source = readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.includes('.test'));
    expect(source.length).toBeGreaterThan(2);
    for (const file of source) {
      const text = readFileSync(joinPath(dir, file), 'utf8');
      expect(text, file).not.toMatch(/\bMWT\b/);
      expect(text, file).not.toMatch(/mercy|welfare trust|zakat|sadaqah|lillah|fidya|kaffarah/i);
    }
  });
});
