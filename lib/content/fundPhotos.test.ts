import { describe, expect, it } from 'vitest';
import { pickFundPhotos } from './fundPhotos';

const card = { src: '/images/projects/card.jpg', alt: 'Card photo', source: 'test' };
const photo = (name: string, extra: object = {}) => ({
  src: `/images/projects/${name}.jpg`,
  alt: `${name} alt`,
  caption: `${name} caption`,
  source: 'test',
  ...extra,
});
const wide = new Set(['/images/projects/card.jpg', '/images/projects/wide.jpg', '/images/projects/wide2.jpg']);
const isLandscape = (src: string) => wide.has(src);

describe('pickFundPhotos (specs/07 §6)', () => {
  it('uses a different landscape photo for the banner and shows the card photo in the gallery instead', () => {
    const { banner, gallery } = pickFundPhotos(
      { image: card, gallery: [photo('card'), photo('tall'), photo('wide'), photo('wide2')] },
      isLandscape,
    );
    expect(banner?.src).toBe('/images/projects/wide.jpg');
    expect(gallery.map((g) => g.src)).toEqual(['/images/projects/card.jpg', '/images/projects/tall.jpg', '/images/projects/wide2.jpg']);
  });

  it('never repeats the banner in the gallery and shows at most three photos', () => {
    const { banner, gallery } = pickFundPhotos(
      { image: card, gallery: [photo('wide'), photo('a'), photo('b'), photo('c'), photo('d')] },
      isLandscape,
    );
    expect(gallery.some((g) => g.src === banner?.src)).toBe(false);
    expect(gallery).toHaveLength(3);
  });

  it('skips portrait and hidden photos for the banner and falls back to the card photo', () => {
    const { banner, gallery } = pickFundPhotos(
      { image: { ...card, focus: '50% 20%' }, gallery: [photo('tall'), photo('wide', { published: false })] },
      isLandscape,
    );
    expect(banner).toEqual({ src: card.src, alt: card.alt, focus: '50% 20%' });
    expect(gallery.map((g) => g.src)).toEqual(['/images/projects/tall.jpg']);
  });

  it('never takes a photo that belongs beside a section for the banner (T-130)', () => {
    const { banner, gallery } = pickFundPhotos({ image: card, gallery: [photo('wide', { section: 'Thank you' })] }, isLandscape);
    expect(banner?.src).toBe(card.src);
    expect(gallery.map((g) => g.src)).toEqual(['/images/projects/wide.jpg']);
  });

  it('has no banner photo when the fund has no photos', () => {
    expect(pickFundPhotos({}, isLandscape)).toEqual({ banner: null, gallery: [] });
  });
});
