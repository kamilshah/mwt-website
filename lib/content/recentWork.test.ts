import { RECENT_WORK_PHOTOS, recentWork } from './recentWork';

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
});
