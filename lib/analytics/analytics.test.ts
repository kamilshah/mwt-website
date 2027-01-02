import settings from '@/content/analytics.json';
import { CHOICE_DAYS, MEASUREMENT_ID, readChoice, writeChoice } from './choice';
import { cleanAddress, cleanReferrer, donationStep, isRunning, pageView, startAnalytics, stopAnalytics } from './google';
import { analyticsId, connectSteps, isStaffPage, recordStep } from './store';

// T-126 (#182, REQ-ANALYTICS-001).
const ID = 'G-SYNTHETIC1';
const DAY = 86_400_000;
const sent = () => ((window as unknown as { dataLayer?: IArguments[] }).dataLayer ?? []).map((a) => Array.from(a));

afterEach(() => {
  stopAnalytics(ID);
  delete (window as unknown as { dataLayer?: unknown }).dataLayer;
  document.head.innerHTML = '';
  window.history.replaceState(null, '', '/');
});

describe('the settings in the repository', () => {
  it('are valid, and can only be switched on with an ID', () => {
    if (settings.measurementId !== null) expect(settings.measurementId).toMatch(MEASUREMENT_ID);
    if (settings.enabled) expect(settings.measurementId).not.toBeNull();
    // Switching on needs the approvals in specs/08 §6.1. Change this line in the pull request that records them.
    expect(settings.enabled).toBe(false);
  });
});

describe('where analytics may be offered', () => {
  it('only on the live domain, switched on, with a valid ID', () => {
    const on = { enabled: true, measurementId: ID };
    expect(analyticsId(on, 'mercywelfaretrust.com')).toBe(ID);
    for (const host of ['mwt-website-test.pages.dev', 'mwt-website.pages.dev', 'test.mercywelfaretrust.com', 'localhost', '127.0.0.1', 'mercywelfaretrust.com.example.org'])
      expect(analyticsId(on, host), host).toBeNull();
    expect(analyticsId({ ...on, enabled: false }, 'mercywelfaretrust.com')).toBeNull();
    for (const measurementId of [null, '', 'UA-1234-1', 'G-1', "G-ABCDEF1');"]) expect(analyticsId({ enabled: true, measurementId }, 'mercywelfaretrust.com')).toBeNull();
  });

  it('never covers the editors’ screens (T-128)', () => {
    for (const path of ['/staff', '/staff/']) expect(isStaffPage(path), path).toBe(true);
    for (const path of ['/', '/staffing/', '/pages/staff/']) expect(isStaffPage(path), path).toBe(false);
  });
});

describe('the saved choice', () => {
  it('lasts six months, and anything unreadable counts as no choice', () => {
    for (const choice of ['accepted', 'declined'] as const) {
      const text = writeChoice(choice, 1000);
      expect(readChoice(text, 1000 + CHOICE_DAYS * DAY)).toBe(choice);
      expect(readChoice(text, 1001 + CHOICE_DAYS * DAY)).toBeNull();
      expect(readChoice(text, 999)).toBeNull();
    }
    for (const text of [null, '', 'accepted', '{}', 'null', '{"choice":"yes","at":1}', '{"choice":"accepted"}']) expect(readChoice(text, 2)).toBeNull();
  });
});

describe('what Google may be told', () => {
  it('an address without its query, except safe campaign tags', () => {
    expect(cleanAddress('https://mercywelfaretrust.com/zakat/?name=Test&utm_source=google&utm_medium=cpc&utm_campaign=zakat_2027&gclid=abc#part')).toBe(
      'https://mercywelfaretrust.com/zakat/?utm_source=google&utm_medium=cpc&utm_campaign=zakat_2027',
    );
    const email = ['someone', 'example.org'].join('@');
    for (const value of [email, '07000 000000'.replace(' ', ''), 'x'.repeat(61), '<b>'])
      expect(cleanAddress(`https://mercywelfaretrust.com/?utm_source=${encodeURIComponent(value)}`), value).toBe('https://mercywelfaretrust.com/');
  });

  it('only the site a visitor came from', () => {
    expect(cleanReferrer('https://example.org/private?name=Test')).toBe('https://example.org/');
    expect(cleanReferrer('')).toBe('');
  });

  it('nothing at all before starting', () => {
    pageView();
    donationStep('basket_add');
    expect(sent()).toEqual([]);
    expect(document.querySelector('script')).toBeNull();
  });

  it('page views and steps after starting, with advertising off and no other parameter', () => {
    window.history.replaceState(null, '', '/donate/?email=typed');
    startAnalytics(ID);
    startAnalytics(ID);
    pageView();
    pageView();
    window.history.replaceState(null, '', '/donate/basket/');
    pageView();
    donationStep('donation_paid');
    const scripts = [...document.querySelectorAll('script')].map((s) => s.src);
    expect(scripts).toEqual([`https://www.googletagmanager.com/gtag/js?id=${ID}`]);
    const calls = sent();
    expect(calls[0]).toEqual(['consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' }]);
    expect(calls.find((c) => c[0] === 'config')?.[2]).toMatchObject({ send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false, cookie_update: false });
    const { origin } = window.location;
    expect(calls.filter((c) => c[0] === 'event')).toEqual([
      ['event', 'page_view', { page_location: `${origin}/donate/`, page_referrer: '' }],
      ['event', 'page_view', { page_location: `${origin}/donate/basket/`, page_referrer: `${origin}/donate/` }],
      ['event', 'donation_paid'],
    ]);
    expect(JSON.stringify(calls)).not.toContain('typed');
  });

  it('nothing after stopping, and its cookies are removed', () => {
    startAnalytics(ID);
    document.cookie = '_ga=1; path=/';
    document.cookie = '_ga_SYNTHETIC1=1; path=/';
    document.cookie = '_gallery=1; path=/';
    expect(stopAnalytics(ID)).toBe(true);
    expect(isRunning()).toBe(false);
    expect(document.cookie).toBe('_gallery=1');
    expect((window as unknown as Record<string, unknown>)[`ga-disable-${ID}`]).toBe(true);
    const before = sent().length;
    pageView();
    donationStep('basket_add');
    expect(sent()).toHaveLength(before);
    expect(stopAnalytics(ID)).toBe(false);
  });
});

describe('steps before Google’s code is there', () => {
  it('are dropped, not kept, for anyone who has not accepted', () => {
    const got: string[] = [];
    recordStep('basket_add');
    connectSteps((s) => got.push(s));
    expect(got).toEqual([]);
    recordStep('donation_paid');
    expect(got).toEqual(['donation_paid']);
    connectSteps(null);
    recordStep('donation_paid');
    expect(got).toEqual(['donation_paid']);
  });
});
