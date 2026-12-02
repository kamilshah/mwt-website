import { readdirSync, readFileSync } from 'node:fs';
import { render } from '@testing-library/react';
import Illustration, { ILLUSTRATION_NAMES } from '@/components/illustrations/Illustration';
import PageBanner from '@/components/illustrations/PageBanner';
import { FUND_ILLUSTRATIONS, GUIDE_ILLUSTRATIONS, PAGE_ILLUSTRATIONS } from '@/lib/illustrations';

// T-048: illustrations use the design tokens only, are decorative, and every page and fund has one.
const funds = JSON.parse(readFileSync('content/funds.json', 'utf8')).funds as { slug: string; image?: unknown }[];

describe('illustrations', () => {
  it('use only design-token colours (no hard-coded colours)', () => {
    const source = readFileSync('components/illustrations/Illustration.tsx', 'utf8');
    expect(source).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(source).not.toMatch(/\brgba?\(|\bhsla?\(/);
    expect(source.match(/var\(--color-[a-z-]+\)/g)?.length).toBeGreaterThan(5);
  });

  it('are hidden from screen readers, because the heading beside them names the topic', () => {
    for (const name of ILLUSTRATION_NAMES) {
      const { container } = render(<Illustration name={name} />);
      const svg = container.querySelector('svg');
      expect(svg).toHaveAttribute('aria-hidden', 'true');
      expect(svg).toHaveAttribute('focusable', 'false');
      expect(svg?.querySelectorAll('path, rect, circle, ellipse').length).toBeGreaterThan(3);
    }
  });

  it('keep the page heading as the h1 in a banner', () => {
    const { getByRole } = render(<PageBanner title="Donate" illustration="donationBox" />);
    expect(getByRole('heading', { level: 1, name: 'Donate' })).toBeInTheDocument();
  });

  it('cover every fund and every editor-managed page, using scenes that exist', () => {
    for (const f of funds) expect(FUND_ILLUSTRATIONS[f.slug], f.slug).toBeDefined();
    const pages = readdirSync('content/pages').filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, ''));
    for (const slug of pages) expect(GUIDE_ILLUSTRATIONS[slug], slug).toBeDefined();
    for (const name of [...Object.values(FUND_ILLUSTRATIONS), ...Object.values(GUIDE_ILLUSTRATIONS), ...Object.values(PAGE_ILLUSTRATIONS)])
      expect(ILLUSTRATION_NAMES).toContain(name);
  });
});
