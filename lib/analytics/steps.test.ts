import { afterEach, describe, expect, it, vi } from 'vitest';
import { choose, connectSteps, recordStep } from './store';

// T-126: with analytics switched on, as on the live site. Google's code loads separately, so a step can come first.
vi.mock('@/content/analytics.json', () => ({ default: { enabled: true, measurementId: 'G-SYNTHETIC1' } }));
vi.mock('@/lib/site', () => ({ SITE_DOMAIN: window.location.hostname }));

afterEach(() => {
  connectSteps(null);
  window.localStorage.clear();
});

describe('a donation step before Google’s code has loaded', () => {
  it('waits if the visitor has accepted, and is sent once', () => {
    choose('accepted');
    recordStep('donation_paid');
    const got: string[] = [];
    connectSteps((s) => got.push(s));
    expect(got).toEqual(['donation_paid']);
    connectSteps((s) => got.push(s));
    expect(got).toEqual(['donation_paid']);
  });

  it('is never kept before a choice or after rejecting, even if the visitor accepts later', () => {
    recordStep('basket_add');
    choose('declined');
    recordStep('checkout_review');
    choose('accepted');
    const got: string[] = [];
    connectSteps((s) => got.push(s));
    expect(got).toEqual([]);
  });
});
