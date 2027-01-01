import { describe, expect, it } from 'vitest';
import { FUNDS } from './catalog';
import { splitAtSection } from './copySections';
import { getFundCopy } from './fundCopy';

describe('a photo beside a section of a fund description (T-130)', () => {
  const copy = 'Intro\n\n## One\n\nFirst\n\n### Detail\n\nMore\n\n## Two\n\nSecond';

  it('splits around the section and keeps all of the text', () => {
    expect(splitAtSection(copy, 'One')).toEqual({ before: 'Intro', heading: 'One', text: 'First\n\n### Detail\n\nMore', after: '## Two\n\nSecond' });
    expect(splitAtSection(copy, 'Two')).toMatchObject({ heading: 'Two', text: 'Second', after: '' });
  });

  it('finds nothing for a heading that is not there', () => {
    expect(splitAtSection(copy, 'Three')).toBeNull();
    expect(splitAtSection(copy, 'Detail')).toBeNull();
  });

  it('every photo that names a section names a real one', () => {
    for (const fund of FUNDS) {
      for (const g of fund.gallery ?? []) if (g.section) expect(splitAtSection(getFundCopy(fund.slug) ?? '', g.section), g.src).not.toBeNull();
    }
  });
});
