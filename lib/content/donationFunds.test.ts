// T-070: the configured "ways to give" resolve to real funds, in order, so the footer can't silently drop a link.
import { describe, expect, it } from 'vitest';
import charity from '@/content/charity.json';
import { DONATION_FUNDS, PROJECT_FUNDS } from '@/lib/content/catalog';

describe('DONATION_FUNDS', () => {
  it('has one fund per configured slug, in the configured order', () => {
    expect(DONATION_FUNDS.map((f) => f.slug)).toEqual(charity.funds.donationCategorySlugs);
    expect(DONATION_FUNDS.every((f) => f.name.length > 0)).toBe(true);
  });

  it('keeps those funds out of the project list', () => {
    const projects = new Set(PROJECT_FUNDS.map((f) => f.slug));
    expect(DONATION_FUNDS.some((f) => projects.has(f.slug))).toBe(false);
  });
});
