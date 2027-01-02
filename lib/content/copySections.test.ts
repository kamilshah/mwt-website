import { describe, expect, it } from 'vitest';
import { FUNDS } from './catalog';
import { placePhotos } from './copySections';
import { getFundCopy } from './fundCopy';

describe('photos beside sections of a fund description (T-130)', () => {
  const copy = 'Intro\n\n## One\n\nFirst\n\n### Detail\n\nMore\n\n## Two\n\nSecond\n\n## Three\n\nThird';
  const one = { section: 'One' };
  const three = { section: 'Three' };

  it('puts each photo with its section and keeps all of the text in order', () => {
    expect(placePhotos(copy, [three, one])).toEqual([
      { text: 'Intro' },
      { heading: 'One', text: 'First\n\n### Detail\n\nMore', photo: one },
      { text: '## Two\n\nSecond' },
      { heading: 'Three', text: 'Third', photo: three },
    ]);
  });

  it('leaves the description whole when no photo names one of its sections', () => {
    expect(placePhotos(copy, [])).toEqual([{ text: copy }]);
    expect(placePhotos(copy, [{ section: 'Detail' }, { section: 'Four' }, {}])).toEqual([{ text: copy }]);
  });

  it('every photo that names a section names a real one, and no two share one', () => {
    for (const fund of FUNDS) {
      const named = (fund.gallery ?? []).filter((g) => g.section && g.published !== false);
      const placed = placePhotos(getFundCopy(fund.slug) ?? '', named).flatMap((p) => (p.photo ? [p.photo.src] : []));
      expect(placed.sort(), fund.slug).toEqual(named.map((g) => g.src).sort());
    }
  });
});
