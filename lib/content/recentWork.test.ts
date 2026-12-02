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
});
