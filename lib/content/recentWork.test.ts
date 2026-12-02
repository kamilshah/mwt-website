import { FUNDS } from './catalog';
import { RECENT_WORK_PHOTOS, recentWork } from './recentWork';
import { SITE_PHOTOS } from './sitePhotos';

describe('recent work (home page)', () => {
  it('shows three published, captioned gallery photos, each linking to its fund page', () => {
    const items = recentWork();
    expect(items).toHaveLength(RECENT_WORK_PHOTOS.length);
    expect(items.length).toBeLessThanOrEqual(3);
    for (const w of items) {
      expect(w.published).not.toBe(false);
      expect(w.caption.length).toBeGreaterThan(10);
      expect(w.href).toMatch(/^\/product\/[a-z0-9-]+\/$/);
      if (w.showsPeople) expect(w.consentRef).toBeTruthy();
    }
  });

  it('never repeats a photo already on the page: uses another photo of the same fund instead', () => {
    const [first] = RECENT_WORK_PHOTOS;
    const items = recentWork([first]);
    const shownPaths = items.map((w) => w.src);
    expect(shownPaths).not.toContain(first);
    expect(new Set(shownPaths).size).toBe(shownPaths.length);
    expect(items[0].href).toBe(recentWork()[0].href);
    expect(items[0].published).not.toBe(false);
  });

  it('leaves a tile out rather than repeat a photo when its fund has no other published photo', async () => {
    const { FUNDS } = await import('./catalog');
    const fundOf = (src: string) => FUNDS.find((f) => f.gallery?.some((g) => g.src === src))!;
    const allOfFirstFund = (fundOf(RECENT_WORK_PHOTOS[0]).gallery ?? []).map((g) => g.src);
    const items = recentWork(allOfFirstFund);
    expect(items).toHaveLength(RECENT_WORK_PHOTOS.length - 1);
    for (const w of items) expect(allOfFirstFund).not.toContain(w.src);
  });

  it('uses a variety of photos: home and About photos are all different and never a fund card photo', () => {
    const cardPhotos = FUNDS.flatMap((f) => (f.image ? [f.image.src] : []));
    const homeAndAbout = [SITE_PHOTOS.homeHero.src, SITE_PHOTOS.about.src, ...RECENT_WORK_PHOTOS];
    expect(new Set(homeAndAbout).size).toBe(homeAndAbout.length);
    for (const src of homeAndAbout) expect(cardPhotos).not.toContain(src);
    // Each fund has its own card photo.
    expect(new Set(cardPhotos).size).toBe(cardPhotos.length);
  });
});
