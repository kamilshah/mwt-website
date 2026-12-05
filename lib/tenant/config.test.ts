// Charity configuration (T-070): MWT's configuration, a second fictional charity, and every kind of bad value.
import { describe, expect, it } from 'vitest';
import mwt from '../../content/charity.json';
import { checkCharityConfig, loadCharityConfig } from './config.ts';

const paths = (input: unknown) => {
  const r = checkCharityConfig(input);
  return r.ok ? [] : r.issues.map((i) => i.path);
};
const withPatch = (patch: Record<string, unknown>) => ({ ...mwt, ...patch });

/** A second, differently shaped charity: no tagline, no bank details, a Scottish registration, Welsh-language site. */
const second = {
  name: 'Example Valley Trust',
  locale: 'cy-GB',
  registrations: [{ label: 'Scottish Charity', number: 'SC000000' }],
  website: { url: 'https://valley.example.org', displayDomain: 'valley.example.org', titleTemplate: 'Valley: %s', defaultDescription: 'A fictional charity used only to show the configuration works for more than one charity.' },
  contact: { email: ['hello', 'valley.example.org'].join('@') },
  logo: { path: '/images/valley-logo.svg', width: 200, height: 80, alt: 'Example Valley Trust logo' },
  funds: { donationCategorySlugs: [] },
};

describe('checkCharityConfig', () => {
  it("accepts MWT's configuration and a differently shaped second charity", () => {
    expect(checkCharityConfig(mwt).ok).toBe(true);
    expect(checkCharityConfig(second)).toEqual({ ok: true, value: second });
  });

  it('reports every missing required field and refuses non-objects', () => {
    expect(paths(null)).toEqual(['']);
    expect(paths({})).toEqual(['name', 'locale', 'registrations', 'website', 'contact', 'logo', 'funds']);
    expect(paths({ ...second, website: {} })).toEqual(['website.url', 'website.displayDomain', 'website.titleTemplate', 'website.defaultDescription']);
  });

  it('refuses unknown fields, including a charity or tenant ID', () => {
    expect(paths(withPatch({ charityId: 'other' }))).toEqual(['charityId']);
    expect(paths({ ...second, logo: { ...second.logo, colour: '#000000' } })).toEqual(['logo.colour']);
  });

  it('refuses invalid identity, website and contact values', () => {
    expect(paths({ ...second, name: '<b>Trust</b>', locale: 'Welsh', registrations: [{ label: 'X', number: '12;drop' }] })).toEqual([
      'name', 'locale', 'registrations[0].label', 'registrations[0].number',
    ]);
    for (const url of ['http://valley.example.org', 'https://valley.example.org/', 'https://valley.example.org/home', 'javascript:alert(1)']) {
      expect(paths({ ...second, website: { ...second.website, url } })).toEqual(['website.url']);
    }
    expect(paths({ ...second, website: { ...second.website, titleTemplate: 'Valley', defaultDescription: 'Too short' } })).toEqual([
      'website.titleTemplate', 'website.defaultDescription',
    ]);
    expect(paths({ ...second, contact: { email: 'not-an-email' } })).toEqual(['contact.email']);
  });

  it('refuses a logo outside /images/, without a size, or without alt text', () => {
    expect(paths({ ...second, logo: { path: 'https://elsewhere.example/logo.png', width: 0, height: 1.5, alt: '' } })).toEqual([
      'logo.path', 'logo.width', 'logo.height', 'logo.alt',
    ]);
  });

  it('refuses malformed bank details', () => {
    expect(paths(withPatch({ bankTransfer: { ...mwt.bankTransfer, sortCode: '090128', accountNumber: '1234' } }))).toEqual([
      'bankTransfer.sortCode', 'bankTransfer.accountNumber',
    ]);
  });

  it('refuses bad or repeated fund slugs', () => {
    expect(paths({ ...second, funds: { donationCategorySlugs: ['Zakat Fund'] } })).toEqual(['funds.donationCategorySlugs[0]']);
    expect(paths({ ...second, funds: { donationCategorySlugs: ['a', 'a'] } })).toEqual(['funds.donationCategorySlugs']);
  });
});

describe('loadCharityConfig', () => {
  it('returns a valid configuration and throws with every problem listed for an invalid one', () => {
    expect(loadCharityConfig(second).name).toBe('Example Valley Trust');
    expect(() => loadCharityConfig({ ...second, name: '', contact: {} })).toThrow(/name: must be 2 to 80 characters\n {2}contact.email: is required/);
  });
});
